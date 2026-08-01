package stacks

import (
	"bufio"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/mail"
	"strings"
	"testing"
	"time"
)

func TestNotificationMessageUsesAllowlistedPayloadFields(t *testing.T) {
	message := buildNotificationMessage(NotificationDelivery{
		EventType: "deployment.failed", AggregateType: "deployment", AggregateID: "42",
		ProjectName: "Shop", ProjectKey: "shop", StackName: "API", StackKey: "api",
		Payload: map[string]any{
			"status": "failed", "deploymentId": 42, "message": "build failed\nretry pending",
			"password": "must-not-leak", "credentials": map[string]any{"token": "must-not-leak"},
		}, OccurredAt: "2026-08-01T10:00:00Z",
	})
	text := message.Title + "\n" + message.Text
	for _, required := range []string{"deployment.failed", "Shop", "API", "Status: failed", "Deployment: 42", "build failed retry pending"} {
		if !strings.Contains(text, required) {
			t.Fatalf("notification is missing %q: %s", required, text)
		}
	}
	if strings.Contains(text, "must-not-leak") || strings.Contains(text, "password") || strings.Contains(text, "credentials") {
		t.Fatalf("notification leaked an unapproved payload field: %s", text)
	}
}

func TestSlackAndTelegramNotificationDelivery(t *testing.T) {
	var slackBody, telegramBody string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		data, _ := io.ReadAll(r.Body)
		switch {
		case r.URL.Path == "/slack":
			slackBody = string(data)
			_, _ = w.Write([]byte("ok"))
		case strings.HasSuffix(r.URL.Path, "/sendMessage"):
			telegramBody = string(data)
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"ok":true,"result":{"message_id":77}}`))
		default:
			http.NotFound(w, r)
		}
	}))
	defer server.Close()
	service := &Service{httpClient: server.Client()}
	message := notificationMessage{Title: "Remotee test", Text: "Stack API failed"}
	status, body, _, err := service.deliverSlackNotification(t.Context(), NotificationDelivery{
		RouteConfig: map[string]any{"channel": "#ops"}, ProfileConfig: map[string]any{"username": "Remotee"},
	}, map[string]string{"webhookUrl": server.URL + "/slack"}, message)
	if err != nil || status != http.StatusOK || body != "ok" || !strings.Contains(slackBody, "#ops") || !strings.Contains(slackBody, "Stack API failed") {
		t.Fatalf("Slack delivery status=%d body=%q request=%q err=%v", status, body, slackBody, err)
	}
	status, _, messageID, err := service.deliverTelegramNotification(t.Context(), NotificationDelivery{
		RouteConfig: map[string]any{"chatId": "-100123"}, ProfileConfig: map[string]any{"apiBaseUrl": server.URL},
	}, map[string]string{"botToken": "123:secret-token"}, message)
	if err != nil || status != http.StatusOK || messageID != "77" || !strings.Contains(telegramBody, `"chat_id":"-100123"`) {
		t.Fatalf("Telegram delivery status=%d messageID=%q request=%q err=%v", status, messageID, telegramBody, err)
	}
}

func TestSMTPMessageDelivery(t *testing.T) {
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	messageData := make(chan string, 1)
	serverError := make(chan error, 1)
	go serveTestSMTP(listener, messageData, serverError)
	address := listener.Addr().(*net.TCPAddr)
	from := &mail.Address{Name: "Remotee", Address: "remotee@example.com"}
	recipients := []mail.Address{{Address: "ops@example.com"}}
	data := buildSMTPMessage(from, recipients, "Remotee · deployment.failed", "Stack API failed", "<test@remotee.local>", time.Unix(1700000000, 0).UTC())
	if err := sendSMTPMessage(t.Context(), "127.0.0.1", address.Port, "none", "", "", from.Address, recipientAddresses(recipients), data); err != nil {
		t.Fatal(err)
	}
	select {
	case err := <-serverError:
		t.Fatal(err)
	case message := <-messageData:
		for _, required := range []string{"Subject: =?utf-8?", `From: "Remotee" <remotee@example.com>`, "To: <ops@example.com>", "Stack API failed"} {
			if !strings.Contains(message, required) {
				t.Fatalf("SMTP message is missing %q: %s", required, message)
			}
		}
	case <-time.After(3 * time.Second):
		t.Fatal("SMTP server did not receive a message")
	}
}

func serveTestSMTP(listener net.Listener, messageData chan<- string, serverError chan<- error) {
	connection, err := listener.Accept()
	if err != nil {
		serverError <- err
		return
	}
	defer connection.Close()
	reader := bufio.NewReader(connection)
	writer := bufio.NewWriter(connection)
	write := func(value string) error {
		if _, err := writer.WriteString(value + "\r\n"); err != nil {
			return err
		}
		return writer.Flush()
	}
	if err := write("220 test-smtp ESMTP"); err != nil {
		serverError <- err
		return
	}
	inData := false
	var message strings.Builder
	for {
		line, err := reader.ReadString('\n')
		if err != nil {
			serverError <- err
			return
		}
		trimmed := strings.TrimRight(line, "\r\n")
		if inData {
			if trimmed == "." {
				messageData <- message.String()
				if err := write("250 queued"); err != nil {
					serverError <- err
					return
				}
				inData = false
				continue
			}
			message.WriteString(line)
			continue
		}
		command := strings.ToUpper(trimmed)
		switch {
		case strings.HasPrefix(command, "EHLO"):
			if _, err := writer.WriteString("250-test-smtp\r\n250 PIPELINING\r\n"); err != nil {
				serverError <- err
				return
			}
			if err := writer.Flush(); err != nil {
				serverError <- err
				return
			}
		case strings.HasPrefix(command, "MAIL FROM"), strings.HasPrefix(command, "RCPT TO"):
			if err := write("250 ok"); err != nil {
				serverError <- err
				return
			}
		case command == "DATA":
			if err := write("354 end with dot"); err != nil {
				serverError <- err
				return
			}
			inData = true
		case command == "QUIT":
			_ = write("221 bye")
			return
		default:
			if err := write("250 ok"); err != nil {
				serverError <- err
				return
			}
		}
	}
}

func TestNotificationTemplatesSeverityAndRetry(t *testing.T) {
	item := NotificationDelivery{
		EventType: "deployment.failed", Severity: "critical", OccurredAt: "2026-08-01T10:00:00Z",
		AggregateType: "deployment", AggregateID: "42", StackName: "API", StackKey: "api",
		Payload: map[string]any{"status": "failed", "message": "build failed", "deploymentId": 42},
		RouteConfig: map[string]any{
			"subjectTemplate": "{{event.severity}} · {{event.type}} · {{stack.name}}",
			"bodyTemplate":    "Status={{status}} message={{message}} deployment={{deployment.id}}",
		},
	}
	message, err := renderNotificationMessage(item)
	if err != nil {
		t.Fatal(err)
	}
	if message.Title != "critical · deployment.failed · API" || message.Text != "Status=failed message=build failed deployment=42" {
		t.Fatalf("rendered notification = %#v", message)
	}
	for _, value := range []string{"{{password}}", "{{payload.secret}}", "{{event.type", "hello }}"} {
		if err := validateNotificationTemplate(value, 500); err == nil {
			t.Fatalf("invalid template %q was accepted", value)
		}
	}
	if notificationSeverity("deployment.failed", map[string]any{}) != "critical" ||
		notificationSeverity("backup.drill.skipped", map[string]any{}) != "warning" ||
		notificationSeverity("deployment.succeeded", map[string]any{}) != "info" {
		t.Fatal("notification severity classification is incorrect")
	}
	if notificationSeverityAllows("critical", "warning") || !notificationSeverityAllows("warning", "critical") {
		t.Fatal("notification severity threshold is incorrect")
	}
	retryErr := &notificationRetryError{message: "rate limited", retryAfter: 45 * time.Second}
	if delay := notificationRetryDelay(retryErr, 1); delay != 45*time.Second {
		t.Fatalf("retry delay = %s", delay)
	}
	if delay := notificationRetryAfter("120", time.Now()); delay != 120*time.Second {
		t.Fatalf("Retry-After delay = %s", delay)
	}
}

func TestNotificationRouteConfiguration(t *testing.T) {
	profiles := []struct {
		profile IntegrationProfile
		config  map[string]any
	}{
		{IntegrationProfile{Kind: "slack"}, map[string]any{
			"channel": "#ops", "minimumSeverity": "warning", "cooldownSeconds": 300,
			"subjectTemplate": "{{event.type}} · {{stack.name}}", "bodyTemplate": "{{status}} {{message}}",
		}},
		{IntegrationProfile{Kind: "telegram", Config: map[string]any{"defaultChatId": "-100123"}}, map[string]any{}},
		{IntegrationProfile{Kind: "smtp"}, map[string]any{"recipients": []any{"Ops <ops@example.com>"}}},
	}
	for _, test := range profiles {
		if _, err := validateNotificationRouteConfig(test.profile, test.config); err != nil {
			t.Fatalf("provider %s rejected: %v", test.profile.Kind, err)
		}
	}
	if _, err := validateNotificationRouteConfig(IntegrationProfile{Kind: "smtp"}, map[string]any{"recipients": []any{"bad"}, "password": "leak"}); err == nil {
		t.Fatal("invalid or secret-bearing SMTP route was accepted")
	}
	if _, err := validateNotificationRouteConfig(IntegrationProfile{Kind: "slack"}, map[string]any{"minimumSeverity": "emergency"}); err == nil {
		t.Fatal("invalid severity was accepted")
	}
	if _, err := validateNotificationRouteConfig(IntegrationProfile{Kind: "slack"}, map[string]any{"cooldownSeconds": 604801}); err == nil {
		t.Fatal("invalid cooldown was accepted")
	}
}

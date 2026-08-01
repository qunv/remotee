package stacks

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net"
	"net/http"
	"net/mail"
	"net/smtp"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"
)

type notificationMessage struct {
	Title string
	Text  string
}

type notificationRetryError struct {
	message    string
	retryAfter time.Duration
}

func (e *notificationRetryError) Error() string { return e.message }

var notificationTemplatePattern = regexp.MustCompile(`\{\{([a-zA-Z][a-zA-Z0-9.]*)\}\}`)

var notificationTemplateVariables = map[string]bool{
	"event.type": true, "event.severity": true, "event.occurredAt": true,
	"project.name": true, "project.key": true, "environment.name": true, "environment.key": true,
	"stack.name": true, "stack.key": true, "server.name": true, "server.key": true,
	"subject.type": true, "subject.id": true, "status": true, "action": true,
	"reason": true, "cause": true, "message": true, "revision": true,
	"deployment.id": true, "run.id": true, "backupRun.id": true, "restoreRun.id": true,
	"schedule.id": true, "targetDatabase.name": true,
}

func (s *Service) deliverNotification(ctx context.Context, item NotificationDelivery) (int, string, string, error) {
	credentials, err := s.notificationCredentials(item)
	if err != nil {
		return 0, "", "", err
	}
	message, err := renderNotificationMessage(item)
	if err != nil {
		return 0, "", "", err
	}
	switch item.ProviderKind {
	case "slack":
		return s.deliverSlackNotification(ctx, item, credentials, message)
	case "telegram":
		return s.deliverTelegramNotification(ctx, item, credentials, message)
	case "smtp":
		return s.deliverSMTPNotification(ctx, item, credentials, message)
	default:
		return 0, "", "", fmt.Errorf("unsupported notification provider %q", item.ProviderKind)
	}
}

func (s *Service) notificationCredentials(item NotificationDelivery) (map[string]string, error) {
	if len(item.CredentialsCipher) == 0 {
		return nil, fmt.Errorf("%s integration credentials are not configured", item.ProviderKind)
	}
	data, err := s.box.Decrypt(item.CredentialsCipher)
	if err != nil {
		return nil, fmt.Errorf("decrypt %s notification credentials: %w", item.ProviderKind, err)
	}
	credentials := map[string]string{}
	if err := json.Unmarshal(data, &credentials); err != nil {
		return nil, fmt.Errorf("decode %s notification credentials: %w", item.ProviderKind, err)
	}
	return credentials, nil
}

func renderNotificationMessage(item NotificationDelivery) (notificationMessage, error) {
	message := buildNotificationMessage(item)
	values := notificationTemplateValues(item)
	if subjectTemplate := notificationConfigString(item.RouteConfig, "subjectTemplate"); subjectTemplate != "" {
		rendered, err := renderNotificationTemplate(subjectTemplate, values)
		if err != nil {
			return notificationMessage{}, err
		}
		message.Title = truncateRunes(strings.TrimSpace(rendered), 240)
	}
	if bodyTemplate := notificationConfigString(item.RouteConfig, "bodyTemplate"); bodyTemplate != "" {
		rendered, err := renderNotificationTemplate(bodyTemplate, values)
		if err != nil {
			return notificationMessage{}, err
		}
		message.Text = truncateRunes(strings.TrimSpace(rendered), 12000)
	}
	if message.Title == "" || message.Text == "" {
		return notificationMessage{}, errors.New("notification template rendered an empty subject or body")
	}
	return message, nil
}

func validateNotificationTemplate(value string, maximum int) error {
	if len(value) > maximum {
		return errors.New("notification template is too long")
	}
	for _, match := range notificationTemplatePattern.FindAllStringSubmatch(value, -1) {
		if len(match) != 2 || !notificationTemplateVariables[match[1]] {
			return fmt.Errorf("notification template variable %q is not supported", match[1])
		}
	}
	withoutKnown := notificationTemplatePattern.ReplaceAllString(value, "")
	if strings.Contains(withoutKnown, "{{") || strings.Contains(withoutKnown, "}}") {
		return errors.New("notification template contains an invalid placeholder")
	}
	return nil
}

func renderNotificationTemplate(template string, values map[string]string) (string, error) {
	if err := validateNotificationTemplate(template, 12000); err != nil {
		return "", err
	}
	output := notificationTemplatePattern.ReplaceAllStringFunc(template, func(match string) string {
		parts := notificationTemplatePattern.FindStringSubmatch(match)
		if len(parts) != 2 {
			return ""
		}
		return values[parts[1]]
	})
	return output, nil
}

func notificationTemplateValues(item NotificationDelivery) map[string]string {
	return map[string]string{
		"event.type": item.EventType, "event.severity": notificationSeverity(item.EventType, item.Payload), "event.occurredAt": item.OccurredAt,
		"project.name": item.ProjectName, "project.key": item.ProjectKey,
		"environment.name": item.EnvironmentName, "environment.key": item.EnvironmentKey,
		"stack.name": item.StackName, "stack.key": item.StackKey,
		"server.name": item.ServerName, "server.key": item.ServerKey,
		"subject.type": item.AggregateType, "subject.id": item.AggregateID,
		"status": safeNotificationValue(item.Payload["status"]), "action": safeNotificationValue(item.Payload["action"]),
		"reason": safeNotificationValue(item.Payload["reason"]), "cause": safeNotificationValue(item.Payload["cause"]),
		"message": safeNotificationValue(item.Payload["message"]), "revision": safeNotificationValue(item.Payload["revision"]),
		"deployment.id": safeNotificationValue(item.Payload["deploymentId"]), "run.id": safeNotificationValue(item.Payload["runId"]),
		"backupRun.id": safeNotificationValue(item.Payload["backupRunId"]), "restoreRun.id": safeNotificationValue(item.Payload["restoreRunId"]),
		"schedule.id": safeNotificationValue(item.Payload["scheduleId"]), "targetDatabase.name": safeNotificationValue(item.Payload["targetDatabaseName"]),
	}
}

func buildNotificationMessage(item NotificationDelivery) notificationMessage {
	identity := item.StackName
	if identity == "" {
		identity = item.ProjectName
	}
	if identity == "" {
		identity = item.AggregateType + " " + item.AggregateID
	}
	title := "Remotee · " + item.EventType
	if identity != "" {
		title += " · " + identity
	}
	lines := []string{"Event: " + item.EventType}
	if item.ProjectName != "" {
		lines = append(lines, "Project: "+item.ProjectName+" ("+item.ProjectKey+")")
	}
	if item.EnvironmentName != "" {
		lines = append(lines, "Environment: "+item.EnvironmentName+" ("+item.EnvironmentKey+")")
	}
	if item.StackName != "" {
		lines = append(lines, "Stack: "+item.StackName+" ("+item.StackKey+")")
	}
	if item.ServerName != "" {
		lines = append(lines, "Server: "+item.ServerName+" ("+item.ServerKey+")")
	}
	for _, key := range []string{
		"status", "action", "reason", "cause", "message", "revision", "sourceType",
		"deploymentId", "runId", "backupRunId", "restoreRunId", "scheduleId", "targetDatabaseName",
	} {
		if value := safeNotificationValue(item.Payload[key]); value != "" {
			lines = append(lines, notificationFieldLabel(key)+": "+value)
		}
	}
	if item.OccurredAt != "" {
		lines = append(lines, "Occurred: "+item.OccurredAt)
	}
	return notificationMessage{Title: truncateRunes(title, 240), Text: truncateRunes(strings.Join(lines, "\n"), 12000)}
}

func safeNotificationValue(value any) string {
	if value == nil {
		return ""
	}
	var output string
	switch current := value.(type) {
	case string:
		output = current
	case bool:
		output = strconv.FormatBool(current)
	case float64:
		output = strconv.FormatFloat(current, 'f', -1, 64)
	case float32:
		output = strconv.FormatFloat(float64(current), 'f', -1, 32)
	case int:
		output = strconv.Itoa(current)
	case int64:
		output = strconv.FormatInt(current, 10)
	case int32:
		output = strconv.FormatInt(int64(current), 10)
	case json.Number:
		output = current.String()
	default:
		return ""
	}
	output = strings.Map(func(character rune) rune {
		if character == '\r' || character == '\n' || character == '\t' {
			return ' '
		}
		if character < 0x20 || character == 0x7f {
			return -1
		}
		return character
	}, strings.TrimSpace(output))
	return truncateRunes(output, 1000)
}

func notificationFieldLabel(key string) string {
	labels := map[string]string{
		"status": "Status", "action": "Action", "reason": "Reason", "cause": "Cause", "message": "Message",
		"revision": "Revision", "sourceType": "Source", "deploymentId": "Deployment", "runId": "Run",
		"backupRunId": "Backup run", "restoreRunId": "Restore run", "scheduleId": "Schedule",
		"targetDatabaseName": "Target database",
	}
	if label := labels[key]; label != "" {
		return label
	}
	return key
}

func (s *Service) deliverSlackNotification(ctx context.Context, item NotificationDelivery, credentials map[string]string, message notificationMessage) (int, string, string, error) {
	webhookURL := strings.TrimSpace(credentials["webhookUrl"])
	if webhookURL == "" || validateAutomationURL(webhookURL, true) != nil {
		return 0, "", "", errors.New("Slack webhook URL is invalid")
	}
	payload := map[string]any{"text": "*" + escapeSlackText(message.Title) + "*\n" + escapeSlackText(message.Text)}
	if channel := notificationConfigString(item.RouteConfig, "channel"); channel != "" {
		payload["channel"] = channel
	}
	if username := notificationConfigString(item.ProfileConfig, "username"); username != "" {
		payload["username"] = username
	}
	if icon := notificationConfigString(item.ProfileConfig, "iconEmoji"); icon != "" {
		payload["icon_emoji"] = icon
	}
	body, err := json.Marshal(payload)
	if err != nil {
		return 0, "", "", err
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, webhookURL, bytes.NewReader(body))
	if err != nil {
		return 0, "", "", errors.New("create Slack notification request failed")
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("User-Agent", "Remotee-Notifications/1.0")
	response, err := s.httpClient.Do(request)
	if err != nil {
		return 0, "", "", errors.New("Slack notification request failed")
	}
	defer response.Body.Close()
	data, readErr := io.ReadAll(io.LimitReader(response.Body, automationHTTPBodyLimit))
	responseText := strings.TrimSpace(string(data))
	if readErr != nil {
		return response.StatusCode, responseText, "", errors.New("read Slack notification response failed")
	}
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return response.StatusCode, responseText, "", &notificationRetryError{
			message:    "Slack returned HTTP " + strconv.Itoa(response.StatusCode),
			retryAfter: notificationRetryAfter(response.Header.Get("Retry-After"), time.Now()),
		}
	}
	return response.StatusCode, responseText, "", nil
}

func escapeSlackText(value string) string {
	replacer := strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;")
	return replacer.Replace(value)
}

func (s *Service) deliverTelegramNotification(ctx context.Context, item NotificationDelivery, credentials map[string]string, message notificationMessage) (int, string, string, error) {
	botToken := strings.TrimSpace(credentials["botToken"])
	chatID := firstNonEmpty(notificationConfigString(item.RouteConfig, "chatId"), notificationConfigString(item.ProfileConfig, "defaultChatId"))
	if botToken == "" || chatID == "" {
		return 0, "", "", errors.New("Telegram bot token or chat ID is not configured")
	}
	apiBase := strings.TrimRight(notificationConfigString(item.ProfileConfig, "apiBaseUrl"), "/")
	if apiBase == "" {
		apiBase = "https://api.telegram.org"
	}
	if validateAutomationURL(apiBase, true) != nil {
		return 0, "", "", errors.New("Telegram API base URL is invalid")
	}
	endpoint := apiBase + "/bot" + url.PathEscape(botToken) + "/sendMessage"
	body, err := json.Marshal(map[string]any{
		"chat_id":                  chatID,
		"text":                     message.Title + "\n\n" + message.Text,
		"disable_web_page_preview": true,
	})
	if err != nil {
		return 0, "", "", err
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil {
		return 0, "", "", errors.New("create Telegram notification request failed")
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("User-Agent", "Remotee-Notifications/1.0")
	response, err := s.httpClient.Do(request)
	if err != nil {
		return 0, "", "", errors.New("Telegram notification request failed")
	}
	defer response.Body.Close()
	data, readErr := io.ReadAll(io.LimitReader(response.Body, automationHTTPBodyLimit))
	responseText := strings.TrimSpace(string(data))
	if readErr != nil {
		return response.StatusCode, responseText, "", errors.New("read Telegram notification response failed")
	}
	var result struct {
		OK     bool `json:"ok"`
		Result struct {
			MessageID int64 `json:"message_id"`
		} `json:"result"`
		Description string `json:"description"`
		Parameters  struct {
			RetryAfter int `json:"retry_after"`
		} `json:"parameters"`
	}
	_ = json.Unmarshal(data, &result)
	if response.StatusCode < 200 || response.StatusCode >= 300 || !result.OK {
		if result.Description != "" {
			responseText = truncateRunes(result.Description, 1000)
		} else {
			responseText = "request rejected"
		}
		retryAfter := time.Duration(result.Parameters.RetryAfter) * time.Second
		if retryAfter == 0 {
			retryAfter = notificationRetryAfter(response.Header.Get("Retry-After"), time.Now())
		}
		return response.StatusCode, responseText, "", &notificationRetryError{
			message: "Telegram returned HTTP " + strconv.Itoa(response.StatusCode), retryAfter: retryAfter,
		}
	}
	messageID := ""
	if result.Result.MessageID > 0 {
		messageID = strconv.FormatInt(result.Result.MessageID, 10)
	}
	return response.StatusCode, "ok", messageID, nil
}

func (s *Service) deliverSMTPNotification(ctx context.Context, item NotificationDelivery, credentials map[string]string, message notificationMessage) (int, string, string, error) {
	host := notificationConfigString(item.ProfileConfig, "host")
	port := notificationConfigInt(item.ProfileConfig, "port", 587)
	fromAddress := notificationConfigString(item.ProfileConfig, "fromAddress")
	fromName := notificationConfigString(item.ProfileConfig, "fromName")
	encryption := strings.ToLower(notificationConfigString(item.ProfileConfig, "encryption"))
	if encryption == "" {
		encryption = "starttls"
	}
	recipients, err := notificationEmailRecipients(item.RouteConfig["recipients"])
	if err != nil {
		return 0, "", "", err
	}
	if host == "" || port < 1 || port > 65535 || fromAddress == "" || len(recipients) == 0 {
		return 0, "", "", errors.New("SMTP profile or recipients are incomplete")
	}
	from, err := mail.ParseAddress((&mail.Address{Name: fromName, Address: fromAddress}).String())
	if err != nil || from.Address != fromAddress {
		return 0, "", "", errors.New("SMTP from address is invalid")
	}
	username := strings.TrimSpace(credentials["username"])
	password := credentials["password"]
	messageID := fmt.Sprintf("<remotee-%d-%d@%s>", item.OutboxEventID, item.ID, smtpMessageIDHost(host))
	data := buildSMTPMessage(from, recipients, message.Title, message.Text, messageID, time.Now().UTC())
	if err := sendSMTPMessage(ctx, host, port, encryption, username, password, from.Address, recipientAddresses(recipients), data); err != nil {
		return 0, "", "", sanitizeSMTPError(err)
	}
	return 250, "accepted", messageID, nil
}

func notificationEmailRecipients(value any) ([]mail.Address, error) {
	values := make([]string, 0)
	switch current := value.(type) {
	case string:
		for _, candidate := range strings.Split(current, ",") {
			if candidate = strings.TrimSpace(candidate); candidate != "" {
				values = append(values, candidate)
			}
		}
	case []string:
		values = append(values, current...)
	case []any:
		for _, candidate := range current {
			if text, ok := candidate.(string); ok && strings.TrimSpace(text) != "" {
				values = append(values, strings.TrimSpace(text))
			}
		}
	}
	if len(values) == 0 || len(values) > 20 {
		return nil, errors.New("email route must contain between 1 and 20 recipients")
	}
	output := make([]mail.Address, 0, len(values))
	seen := map[string]bool{}
	for _, value := range values {
		address, err := mail.ParseAddress(value)
		if err != nil || address.Address == "" || strings.ContainsAny(address.Address, "\r\n") {
			return nil, errors.New("email route contains an invalid recipient")
		}
		key := strings.ToLower(address.Address)
		if seen[key] {
			continue
		}
		seen[key] = true
		output = append(output, *address)
	}
	if len(output) == 0 {
		return nil, errors.New("email route contains no unique recipient")
	}
	return output, nil
}

func buildSMTPMessage(from *mail.Address, recipients []mail.Address, subject, text, messageID string, now time.Time) []byte {
	to := make([]string, 0, len(recipients))
	for _, recipient := range recipients {
		to = append(to, recipient.String())
	}
	headers := []string{
		"Date: " + now.Format(time.RFC1123Z),
		"From: " + from.String(),
		"To: " + strings.Join(to, ", "),
		"Message-ID: " + messageID,
		"Subject: " + mime.QEncoding.Encode("utf-8", strings.ReplaceAll(strings.ReplaceAll(subject, "\r", " "), "\n", " ")),
		"MIME-Version: 1.0",
		"Content-Type: text/plain; charset=UTF-8",
		"Content-Transfer-Encoding: 8bit",
	}
	body := strings.ReplaceAll(strings.ReplaceAll(text, "\r\n", "\n"), "\r", "\n")
	body = strings.ReplaceAll(body, "\n", "\r\n")
	return []byte(strings.Join(headers, "\r\n") + "\r\n\r\n" + body + "\r\n")
}

func sendSMTPMessage(ctx context.Context, host string, port int, encryption, username, password, from string, recipients []string, data []byte) error {
	addresses, err := net.DefaultResolver.LookupIPAddr(ctx, host)
	if err != nil || len(addresses) == 0 {
		return errors.New("resolve SMTP server failed")
	}
	for _, address := range addresses {
		if forbiddenAutomationIP(address.IP) {
			return errors.New("SMTP server resolves to a forbidden address")
		}
	}
	dialAddress := net.JoinHostPort(addresses[0].IP.String(), strconv.Itoa(port))
	dialer := &net.Dialer{Timeout: 10 * time.Second, KeepAlive: 30 * time.Second}
	connection, err := dialer.DialContext(ctx, "tcp", dialAddress)
	if err != nil {
		return fmt.Errorf("connect SMTP server: %w", err)
	}
	defer connection.Close()
	if deadline, ok := ctx.Deadline(); ok {
		_ = connection.SetDeadline(deadline)
	} else {
		_ = connection.SetDeadline(time.Now().Add(20 * time.Second))
	}
	tlsConfig := &tls.Config{ServerName: host, MinVersion: tls.VersionTLS12}
	if encryption == "tls" {
		tlsConnection := tls.Client(connection, tlsConfig)
		if err := tlsConnection.HandshakeContext(ctx); err != nil {
			return fmt.Errorf("negotiate SMTP TLS: %w", err)
		}
		connection = tlsConnection
	} else if encryption != "starttls" && encryption != "none" {
		return errors.New("unsupported SMTP encryption mode")
	}
	client, err := smtp.NewClient(connection, host)
	if err != nil {
		return fmt.Errorf("initialize SMTP client: %w", err)
	}
	defer client.Close()
	if encryption == "starttls" {
		if ok, _ := client.Extension("STARTTLS"); !ok {
			return errors.New("SMTP server does not support STARTTLS")
		}
		if err := client.StartTLS(tlsConfig); err != nil {
			return fmt.Errorf("start SMTP TLS: %w", err)
		}
	}
	if username != "" {
		if err := client.Auth(smtp.PlainAuth("", username, password, host)); err != nil {
			return fmt.Errorf("authenticate SMTP client: %w", err)
		}
	}
	if err := client.Mail(from); err != nil {
		return fmt.Errorf("set SMTP sender: %w", err)
	}
	for _, recipient := range recipients {
		if err := client.Rcpt(recipient); err != nil {
			return fmt.Errorf("set SMTP recipient: %w", err)
		}
	}
	writer, err := client.Data()
	if err != nil {
		return fmt.Errorf("start SMTP message: %w", err)
	}
	if _, err := writer.Write(data); err != nil {
		_ = writer.Close()
		return fmt.Errorf("write SMTP message: %w", err)
	}
	if err := writer.Close(); err != nil {
		return fmt.Errorf("finish SMTP message: %w", err)
	}
	return client.Quit()
}

func sanitizeSMTPError(err error) error {
	if err == nil {
		return nil
	}
	text := strings.ToLower(err.Error())
	switch {
	case strings.Contains(text, "connect"):
		return errors.New("SMTP connection failed")
	case strings.Contains(text, "tls"):
		return errors.New("SMTP TLS negotiation failed")
	case strings.Contains(text, "auth"):
		return errors.New("SMTP authentication failed")
	case strings.Contains(text, "recipient"):
		return errors.New("SMTP recipient was rejected")
	case strings.Contains(text, "sender"):
		return errors.New("SMTP sender was rejected")
	default:
		return errors.New("SMTP delivery failed")
	}
}

func recipientAddresses(values []mail.Address) []string {
	output := make([]string, 0, len(values))
	for _, value := range values {
		output = append(output, value.Address)
	}
	return output
}

func smtpMessageIDHost(host string) string {
	host = strings.Trim(host, "[]")
	if net.ParseIP(host) != nil || strings.ContainsAny(host, " \t\r\n@<>") {
		return "remotee.local"
	}
	return host
}

func notificationSeverity(eventType string, payload map[string]any) string {
	status := strings.ToLower(safeNotificationValue(payload["status"]))
	value := strings.ToLower(eventType + "." + status)
	switch {
	case strings.Contains(value, "failed"), strings.Contains(value, "dead"),
		strings.Contains(value, "incident.opened"), strings.Contains(value, "critical"):
		return "critical"
	case strings.Contains(value, "cancelled"), strings.Contains(value, "canceled"),
		strings.Contains(value, "skipped"), strings.Contains(value, "warning"), strings.Contains(value, "degraded"):
		return "warning"
	default:
		return "info"
	}
}

func notificationSeverityAllows(minimum, actual string) bool {
	rank := map[string]int{"info": 1, "warning": 2, "critical": 3}
	minimum = strings.ToLower(strings.TrimSpace(minimum))
	if rank[minimum] == 0 {
		minimum = "info"
	}
	return rank[actual] >= rank[minimum]
}

func notificationDedupeKey(event OutboxEvent, stackID int64) string {
	scope := event.AggregateType + ":" + event.AggregateID
	if stackID > 0 {
		scope = "stack:" + strconv.FormatInt(stackID, 10)
	}
	return truncateRunes(event.EventType+":"+scope, 512)
}

func notificationIntegerValue(value any, minimum, maximum int) (int, bool) {
	var parsed int
	switch current := value.(type) {
	case float64:
		if current != float64(int(current)) {
			return 0, false
		}
		parsed = int(current)
	case int:
		parsed = current
	case json.Number:
		var err error
		parsed, err = strconv.Atoi(current.String())
		if err != nil {
			return 0, false
		}
	case string:
		var err error
		parsed, err = strconv.Atoi(strings.TrimSpace(current))
		if err != nil {
			return 0, false
		}
	default:
		return 0, false
	}
	return parsed, parsed >= minimum && parsed <= maximum
}

func notificationConfigSeconds(config map[string]any, key string, minimum, maximum int) int {
	value, ok := notificationIntegerValue(config[key], minimum, maximum)
	if !ok {
		return minimum
	}
	return value
}

func notificationRetryAfter(value string, now time.Time) time.Duration {
	value = strings.TrimSpace(value)
	if value == "" {
		return 0
	}
	if seconds, err := strconv.Atoi(value); err == nil && seconds > 0 {
		return time.Duration(min(seconds, 3600)) * time.Second
	}
	if target, err := http.ParseTime(value); err == nil && target.After(now) {
		delay := target.Sub(now)
		if delay > time.Hour {
			return time.Hour
		}
		return delay
	}
	return 0
}

func notificationRetryDelay(err error, attempts int) time.Duration {
	delay := time.Duration(1<<min(attempts, 6)) * time.Second
	var providerError *notificationRetryError
	if errors.As(err, &providerError) && providerError.retryAfter > delay {
		delay = providerError.retryAfter
	}
	if delay > time.Hour {
		return time.Hour
	}
	return delay
}

func notificationConfigString(config map[string]any, key string) string {
	value, _ := config[key].(string)
	return strings.TrimSpace(value)
}

func notificationConfigInt(config map[string]any, key string, fallback int) int {
	switch value := config[key].(type) {
	case float64:
		if value >= 1 && value <= 65535 {
			return int(value)
		}
	case int:
		if value >= 1 && value <= 65535 {
			return value
		}
	case json.Number:
		if parsed, err := strconv.Atoi(value.String()); err == nil && parsed >= 1 && parsed <= 65535 {
			return parsed
		}
	case string:
		if parsed, err := strconv.Atoi(value); err == nil && parsed >= 1 && parsed <= 65535 {
			return parsed
		}
	}
	return fallback
}

func sortedNotificationKeys(config map[string]any) []string {
	keys := make([]string, 0, len(config))
	for key := range config {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	return keys
}

package stacks

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"
)

const automationHTTPBodyLimit = 1 << 20

func newAutomationHTTPClient() *http.Client {
	dialer := &net.Dialer{Timeout: 5 * time.Second, KeepAlive: 30 * time.Second}
	transport := &http.Transport{
		Proxy: nil,
		DialContext: func(ctx context.Context, network, address string) (net.Conn, error) {
			host, _, err := net.SplitHostPort(address)
			if err != nil {
				return nil, err
			}
			ips, err := net.DefaultResolver.LookupIPAddr(ctx, host)
			if err != nil {
				return nil, err
			}
			for _, candidate := range ips {
				if forbiddenAutomationIP(candidate.IP) {
					return nil, fmt.Errorf("automation target resolves to a forbidden address")
				}
			}
			return dialer.DialContext(ctx, network, address)
		},
		MaxIdleConns: 20, MaxIdleConnsPerHost: 5, IdleConnTimeout: 60 * time.Second,
		TLSHandshakeTimeout: 5 * time.Second, ResponseHeaderTimeout: 10 * time.Second,
	}
	client := &http.Client{Transport: transport, Timeout: 20 * time.Second}
	client.CheckRedirect = func(request *http.Request, via []*http.Request) error {
		if len(via) >= 3 {
			return fmt.Errorf("too many redirects")
		}
		return validateAutomationURL(request.URL.String(), false)
	}
	return client
}

func validateAutomationURL(value string, allowHTTPPrivate bool) error {
	parsed, err := url.Parse(strings.TrimSpace(value))
	if err != nil || parsed.Host == "" || parsed.User != nil || parsed.Fragment != "" {
		return fmt.Errorf("target must be an absolute HTTP(S) URL without credentials or fragment")
	}
	if parsed.Scheme != "https" && parsed.Scheme != "http" {
		return fmt.Errorf("target must use HTTP or HTTPS")
	}
	host := parsed.Hostname()
	if host == "" {
		return fmt.Errorf("target host is empty")
	}
	if parsed.Scheme == "http" && !allowHTTPPrivate {
		return fmt.Errorf("plain HTTP is not allowed for this target")
	}
	if ip := net.ParseIP(host); ip != nil {
		if forbiddenAutomationIP(ip) {
			return fmt.Errorf("target address is forbidden")
		}
		if parsed.Scheme == "http" && !(ip.IsPrivate() || ip.IsLoopback()) {
			return fmt.Errorf("plain HTTP is only allowed for private targets")
		}
		return nil
	}
	if parsed.Scheme == "http" {
		ips, err := net.DefaultResolver.LookupIPAddr(context.Background(), host)
		if err != nil || len(ips) == 0 {
			return fmt.Errorf("plain HTTP target must resolve to a private address")
		}
		for _, candidate := range ips {
			if forbiddenAutomationIP(candidate.IP) || !(candidate.IP.IsPrivate() || candidate.IP.IsLoopback()) {
				return fmt.Errorf("plain HTTP is only allowed for private targets")
			}
		}
	}
	return nil
}

func forbiddenAutomationIP(ip net.IP) bool {
	if ip == nil || ip.IsUnspecified() || ip.IsMulticast() || ip.IsLinkLocalMulticast() || ip.IsLinkLocalUnicast() {
		return true
	}
	// Cloud metadata and the entire IPv4 link-local range are blocked above.
	return false
}

func automationSignature(secret, body []byte) string {
	mac := hmac.New(sha256.New, secret)
	_, _ = mac.Write(body)
	return "sha256=" + hex.EncodeToString(mac.Sum(nil))
}

func verifyAutomationSignature(secret, body []byte, supplied string) bool {
	supplied = strings.TrimSpace(strings.TrimPrefix(supplied, "sha256="))
	decoded, err := hex.DecodeString(supplied)
	if err != nil {
		return false
	}
	mac := hmac.New(sha256.New, secret)
	_, _ = mac.Write(body)
	return hmac.Equal(decoded, mac.Sum(nil))
}

func webhookEnvelope(item WebhookDelivery) map[string]any {
	apiVersion := item.APIVersion
	if apiVersion == "" {
		apiVersion = "v1"
	}
	envelope := map[string]any{
		"apiVersion": apiVersion,
		"id":         fmt.Sprintf("evt_%d", item.OutboxEventID),
		"type":       item.EventType,
		"occurredAt": item.OccurredAt,
		"subject": map[string]any{
			"type": item.AggregateType, "id": item.AggregateID,
		},
		"schemaVersion": item.SchemaVersion,
		"data":          item.Payload,
	}
	if item.ProjectID > 0 {
		envelope["project"] = map[string]any{"id": item.ProjectID, "key": item.ProjectKey, "name": item.ProjectName}
	}
	if item.EnvironmentID > 0 {
		envelope["environment"] = map[string]any{"id": item.EnvironmentID, "key": item.EnvironmentKey, "name": item.EnvironmentName}
	}
	if item.StackID > 0 {
		envelope["stack"] = map[string]any{"id": item.StackID, "key": item.StackKey, "name": item.StackName}
	}
	if item.ServerID > 0 {
		envelope["server"] = map[string]any{"id": item.ServerID, "key": item.ServerKey, "name": item.ServerName}
	}
	return envelope
}

func (s *Service) deliverWebhook(ctx context.Context, item WebhookDelivery) (int, string, error) {
	secret, err := s.box.Decrypt(item.SecretCipher)
	if err != nil {
		return 0, "", fmt.Errorf("decrypt webhook secret: %w", err)
	}
	apiVersion := item.APIVersion
	if apiVersion == "" {
		apiVersion = "v1"
	}
	body, err := json.Marshal(webhookEnvelope(item))
	if err != nil {
		return 0, "", err
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, item.TargetURL, bytes.NewReader(body))
	if err != nil {
		return 0, "", err
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("User-Agent", "Remotee-Webhooks/1.0")
	request.Header.Set("X-Remotee-API-Version", apiVersion)
	request.Header.Set("X-Remotee-Webhook-Version", apiVersion)
	request.Header.Set("X-Remotee-Event", item.EventType)
	request.Header.Set("X-Remotee-Delivery", fmt.Sprintf("%d", item.ID))
	request.Header.Set("X-Remotee-Signature", automationSignature(secret, body))
	response, err := s.httpClient.Do(request)
	if err != nil {
		return 0, "", err
	}
	defer response.Body.Close()
	data, readErr := io.ReadAll(io.LimitReader(response.Body, automationHTTPBodyLimit))
	bodyText := strings.TrimSpace(string(data))
	if readErr != nil {
		return response.StatusCode, bodyText, readErr
	}
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return response.StatusCode, bodyText, fmt.Errorf("webhook returned HTTP %d", response.StatusCode)
	}
	return response.StatusCode, bodyText, nil
}

package stacks

import (
	"encoding/json"

	"github.com/qunv/remotee/internal/access"
	"strings"
	"testing"
)

func TestValidateIntegrationProfiles(t *testing.T) {
	tests := []integrationProfileInput{
		{Key: "github-prod", Name: "GitHub production", Kind: "github", Config: map[string]any{"baseUrl": "https://github.com", "appSlug": "remotee", "appId": "123"}, Credentials: map[string]string{"privateKey": "key"}},
		{Key: "gitlab-prod", Name: "GitLab production", Kind: "gitlab", Config: map[string]any{"baseUrl": "https://gitlab.com", "applicationId": "123", "redirectUri": "https://remotee.example.com/api/integrations/callback/gitlab"}, Credentials: map[string]string{"applicationSecret": "secret"}},
		{Key: "registry-prod", Name: "Registry production", Kind: "registry", Config: map[string]any{"endpoint": "https://registry.example.com"}, Credentials: map[string]string{"token": "secret"}},
		{Key: "s3-prod", Name: "S3 production", Kind: "s3", Config: map[string]any{"endpoint": "https://s3.example.com", "bucket": "backups", "region": "us-east-1"}, Credentials: map[string]string{"accessKey": "key", "secretKey": "secret"}},
		{Key: "slack-ops", Name: "Slack operations", Kind: "slack", Config: map[string]any{"username": "Remotee"}, Credentials: map[string]string{"webhookUrl": "https://hooks.slack.com/services/example"}},
		{Key: "telegram-ops", Name: "Telegram operations", Kind: "telegram", Config: map[string]any{"defaultChatId": "-1001234567890"}, Credentials: map[string]string{"botToken": "123456:token"}},
		{Key: "smtp-ops", Name: "SMTP operations", Kind: "smtp", Config: map[string]any{"host": "smtp.example.com", "port": 587, "fromAddress": "remotee@example.com", "fromName": "Remotee", "encryption": "starttls"}, Credentials: map[string]string{"username": "remotee", "password": "secret"}},
	}
	for _, input := range tests {
		if _, err := validateIntegrationProfile(input, true); err != nil {
			t.Fatalf("kind=%s rejected: %v", input.Kind, err)
		}
	}
	invalid := []integrationProfileInput{
		{Key: "Bad Key", Name: "bad", Kind: "registry", Config: map[string]any{"endpoint": "https://registry.example.com"}, Credentials: map[string]string{"token": "x"}},
		{Key: "github-bad", Name: "bad", Kind: "github", Config: map[string]any{"baseUrl": "http://8.8.8.8", "appSlug": "x", "appId": "1"}, Credentials: map[string]string{"privateKey": "x"}},
		{Key: "s3-bad", Name: "bad", Kind: "s3", Config: map[string]any{"endpoint": "https://s3.example.com", "bucket": ""}, Credentials: map[string]string{"accessKey": "x", "secretKey": "y"}},
		{Key: "shell", Name: "bad", Kind: "ssh", Config: map[string]any{}, Credentials: map[string]string{"password": "x"}},
		{Key: "leaky", Name: "bad", Kind: "registry", Config: map[string]any{"endpoint": "https://registry.example.com", "nested": map[string]any{"accessToken": "must-not-be-returned"}}, Credentials: map[string]string{"token": "x"}},
		{Key: "slack-bad", Name: "bad", Kind: "slack", Config: map[string]any{}, Credentials: map[string]string{"webhookUrl": "http://8.8.8.8/hook"}},
		{Key: "telegram-bad", Name: "bad", Kind: "telegram", Config: map[string]any{"apiBaseUrl": "file:///tmp"}, Credentials: map[string]string{"botToken": "x"}},
		{Key: "smtp-bad", Name: "bad", Kind: "smtp", Config: map[string]any{"host": "smtp.example.com", "port": 70000, "fromAddress": "bad", "encryption": "plaintext"}, Credentials: map[string]string{}},
	}
	for _, input := range invalid {
		if _, err := validateIntegrationProfile(input, true); err == nil {
			t.Fatalf("invalid profile accepted: %+v", input)
		}
	}
}

func TestMCPRequiresToolSpecificScopes(t *testing.T) {
	principal := access.Principal{APIToken: true, TokenScopes: map[string]bool{"mcp:invoke": true}}
	for _, scope := range []string{"projects:read", "stacks:read", "deployments:read", "deployments:write"} {
		if err := mcpRequireScope(principal, scope); err == nil {
			t.Fatalf("scope %q was not required", scope)
		}
		principal.TokenScopes[scope] = true
		if err := mcpRequireScope(principal, scope); err != nil {
			t.Fatalf("scope %q rejected: %v", scope, err)
		}
	}
}

func TestMCPToolAllowlistContainsNoPrimitiveExecution(t *testing.T) {
	want := map[string]bool{
		"list_projects":     true,
		"list_stacks":       true,
		"get_stack":         true,
		"list_deployments":  true,
		"get_deployment":    true,
		"deploy_stack":      true,
		"cancel_deployment": true,
	}
	tools := mcpTools()
	if len(tools) != len(want) {
		t.Fatalf("tool count=%d want=%d", len(tools), len(want))
	}
	for _, item := range tools {
		name, _ := item["name"].(string)
		if !want[name] {
			t.Fatalf("unexpected tool %q", name)
		}
		lower := strings.ToLower(name)
		for _, forbidden := range []string{"exec", "shell", "terminal", "docker", "ssh", "command", "secret"} {
			if strings.Contains(lower, forbidden) {
				t.Fatalf("dangerous primitive exposed by %q", name)
			}
		}
		delete(want, name)
	}
	if len(want) != 0 {
		t.Fatalf("missing tools: %v", want)
	}
}

func TestWebhookEnvelopeIncludesResourceIdentityWithoutSecrets(t *testing.T) {
	item := WebhookDelivery{
		APIVersion: "v1", OutboxEventID: 42, EventType: "deployment.succeeded",
		AggregateType: "deployment", AggregateID: "77", SchemaVersion: 1,
		Payload: map[string]any{"deploymentId": 77, "status": "succeeded"}, OccurredAt: "2026-08-01T10:00:00Z",
		ProjectID: 1, ProjectKey: "shop", ProjectName: "Shop",
		EnvironmentID: 2, EnvironmentKey: "production", EnvironmentName: "Production",
		StackID: 3, StackKey: "shop-api", StackName: "Shop API",
		ServerID: 4, ServerKey: "local", ServerName: "Local",
		SecretCipher: []byte("must-not-leak"),
	}
	envelope := webhookEnvelope(item)
	data, err := json.Marshal(envelope)
	if err != nil {
		t.Fatal(err)
	}
	text := string(data)
	for _, required := range []string{`"apiVersion":"v1"`, `"id":"evt_42"`, `"project":{"id":1`, `"environment":{"id":2`, `"stack":{"id":3`, `"server":{"id":4`} {
		if !strings.Contains(text, required) {
			t.Fatalf("missing %s in %s", required, text)
		}
	}
	if strings.Contains(text, "must-not-leak") || strings.Contains(text, "SecretCipher") {
		t.Fatalf("secret leaked into webhook: %s", text)
	}
	secret := []byte("webhook-secret")
	signature := automationSignature(secret, data)
	if !verifyAutomationSignature(secret, data, signature) {
		t.Fatal("webhook signature did not verify")
	}
	if verifyAutomationSignature(secret, append(data, 'x'), signature) {
		t.Fatal("modified webhook body verified")
	}
}

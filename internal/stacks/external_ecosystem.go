package stacks

import (
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/mail"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/qunv/remotee/internal/access"
	platformcrypto "github.com/qunv/remotee/internal/platform/crypto"
	"github.com/qunv/remotee/internal/platform/httpx"
)

var integrationProfileKeyPattern = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{1,79}$`)

func integrationProfileView(item IntegrationProfile) map[string]any {
	return map[string]any{
		"id":      item.ID,
		"project": map[string]any{"id": item.ProjectID, "key": item.ProjectKey, "name": item.ProjectName},
		"key":     item.Key, "name": item.Name, "kind": item.Kind,
		"config": item.Config, "configured": len(item.CredentialsCipher) > 0,
		"enabled": item.Enabled, "connectionStatus": item.ConnectionStatus, "lastError": item.LastError,
		"createdAt": item.CreatedAt, "updatedAt": item.UpdatedAt,
	}
}

func (s *Service) externalInfo(w http.ResponseWriter, r *http.Request) error {
	return httpx.OK(w, externalEnvelope(map[string]any{
		"name": "Remotee External API", "version": "v1", "status": "stable",
		"capabilities": []string{
			"projects.read", "stacks.read", "deployments.read", "deployments.write",
			"webhooks.manage", "integrations.manage", "mcp.invoke",
		},
	}))
}

func (s *Service) externalListProjects(w http.ResponseWriter, r *http.Request) error {
	principal, _ := access.PrincipalFrom(r.Context())
	items, err := s.repository.Projects(r.Context(), principal.ID, principal.Role == access.RoleAdmin)
	if err != nil {
		return databaseError("Unable to read projects.", err)
	}
	output := make([]map[string]any, 0, len(items))
	for _, item := range items {
		role := item.Role
		if principal.APIToken && principal.ResourceScoped {
			var allowed bool
			role, allowed = principal.ProjectScopes[item.ID]
			if !allowed {
				stacks, stackErr := s.repository.ProjectStacks(r.Context(), item.ID)
				if stackErr != nil {
					return databaseError("Unable to read project resources.", stackErr)
				}
				for _, stack := range stacks {
					if stackRole, ok := principal.StackScopes[stack.ID]; ok {
						role, allowed = stackRole, true
						break
					}
				}
			}
			if !allowed {
				continue
			}
		}
		output = append(output, map[string]any{
			"id": item.ID, "key": item.Key, "name": item.Name, "description": item.Description,
			"role": role, "quotas": map[string]any{
				"environments": item.MaxEnvironments, "resources": item.MaxResources, "previews": item.MaxPreviews,
			},
		})
	}
	return httpx.OK(w, externalEnvelope(map[string]any{"items": output, "count": len(output)}))
}

func (s *Service) externalProjectWithRole(r *http.Request, required access.Role) (access.Principal, Project, error) {
	principal, project, err := s.externalProject(r)
	if err != nil {
		return access.Principal{}, Project{}, err
	}
	role := project.Role
	if principal.APIToken && principal.ResourceScoped {
		var ok bool
		role, ok = principal.ProjectScopes[project.ID]
		if !ok {
			return access.Principal{}, Project{}, httpx.NotFound("Project not found.")
		}
	}
	if !role.Allows(required) {
		return access.Principal{}, Project{}, httpx.NotFound("Project not found.")
	}
	return principal, project, nil
}

func externalWebhookView(item WebhookSubscription) map[string]any {
	return map[string]any{
		"id": item.ID, "stackId": item.StackID, "name": item.Name, "targetUrl": item.TargetURL,
		"eventPatterns": item.EventPatterns, "enabled": item.Enabled,
		"createdAt": item.CreatedAt, "updatedAt": item.UpdatedAt,
	}
}

func (s *Service) externalListWebhooks(w http.ResponseWriter, r *http.Request) error {
	_, _, stack, err := s.externalStack(r, access.RoleViewer)
	if err != nil {
		return err
	}
	items, err := s.repository.WebhookSubscriptions(r.Context(), stack.ID)
	if err != nil {
		return databaseError("Unable to read webhooks.", err)
	}
	output := make([]map[string]any, 0, len(items))
	for _, item := range items {
		output = append(output, externalWebhookView(item))
	}
	return httpx.OK(w, externalEnvelope(map[string]any{"items": output, "count": len(output)}))
}

func (s *Service) externalCreateWebhook(w http.ResponseWriter, r *http.Request) error {
	principal, project, stack, err := s.externalStack(r, access.RoleOperator)
	if err != nil {
		return err
	}
	var input webhookSubscriptionInput
	if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil {
		return httpx.BadRequest("Invalid webhook request.")
	}
	input.Name = strings.TrimSpace(input.Name)
	input.TargetURL = strings.TrimSpace(input.TargetURL)
	if !automationNamePattern.MatchString(input.Name) || validateAutomationURL(input.TargetURL, true) != nil || len(input.EventPatterns) == 0 || len(input.EventPatterns) > 32 {
		return httpx.BadRequest("Webhook configuration is invalid.")
	}
	for _, pattern := range input.EventPatterns {
		if !eventPattern.MatchString(strings.TrimSpace(pattern)) {
			return httpx.BadRequest("Webhook event pattern is invalid.")
		}
	}
	secret := strings.TrimSpace(input.Secret)
	if secret == "" {
		secret, err = platformcrypto.RandomToken(32)
		if err != nil {
			return databaseError("Unable to generate webhook secret.", err)
		}
	}
	if len(secret) < 16 || len(secret) > 512 {
		return httpx.BadRequest("Webhook secret must contain between 16 and 512 characters.")
	}
	cipher, err := s.box.Encrypt([]byte(secret))
	if err != nil {
		return databaseError("Unable to encrypt webhook secret.", err)
	}
	item, err := s.repository.UpsertWebhookSubscription(r.Context(), WebhookSubscription{
		ProjectID: project.ID, StackID: stack.ID, APIVersion: "v1", Name: input.Name, TargetURL: input.TargetURL, SecretCipher: cipher,
		EventPatterns: input.EventPatterns, Enabled: boolValue(input.Enabled, true), CreatedBy: principal.ID,
	})
	if err != nil {
		return databaseError("Unable to save webhook.", err)
	}
	s.recordExternalRequest(r, principal, project.ID, stack.ID, "", "webhook.create", http.StatusCreated, "webhook", item.ID)
	s.writeAudit(r.Context(), principal.ID, "api.v1.webhook.create", strconv.FormatInt(item.ID, 10), map[string]any{
		"projectId": project.ID, "stackId": stack.ID, "webhookId": item.ID, "events": item.EventPatterns,
	})
	return httpx.JSON(w, http.StatusCreated, externalEnvelope(map[string]any{
		"webhook": externalWebhookView(item), "secret": secret, "secretShownOnce": true,
	}))
}

func (s *Service) externalDeleteWebhook(w http.ResponseWriter, r *http.Request) error {
	principal, project, stack, err := s.externalStack(r, access.RoleOperator)
	if err != nil {
		return err
	}
	id, err := strconv.ParseInt(r.PathValue("webhookId"), 10, 64)
	if err != nil || id <= 0 {
		return httpx.NotFound("Webhook not found.")
	}
	deleted, err := s.repository.DeleteWebhookSubscription(r.Context(), stack.ID, id)
	if err != nil {
		return databaseError("Unable to delete webhook.", err)
	}
	if !deleted {
		return httpx.NotFound("Webhook not found.")
	}
	s.recordExternalRequest(r, principal, project.ID, stack.ID, "", "webhook.delete", http.StatusOK, "webhook", id)
	return httpx.OK(w, externalEnvelope(map[string]any{"deleted": true, "id": id}))
}

type integrationProfileInput struct {
	Key         string            `json:"key"`
	Name        string            `json:"name"`
	Kind        string            `json:"kind"`
	Config      map[string]any    `json:"config"`
	Credentials map[string]string `json:"credentials"`
	Enabled     *bool             `json:"enabled"`
}

func integrationString(config map[string]any, key string) string {
	value, _ := config[key].(string)
	return strings.TrimSpace(value)
}

func integrationIntValue(config map[string]any, key string) (int, bool) {
	switch value := config[key].(type) {
	case float64:
		if value == float64(int(value)) && value >= 1 && value <= 65535 {
			return int(value), true
		}
	case int:
		if value >= 1 && value <= 65535 {
			return value, true
		}
	case json.Number:
		if parsed, err := strconv.Atoi(value.String()); err == nil && parsed >= 1 && parsed <= 65535 {
			return parsed, true
		}
	case string:
		if parsed, err := strconv.Atoi(strings.TrimSpace(value)); err == nil && parsed >= 1 && parsed <= 65535 {
			return parsed, true
		}
	}
	return 0, false
}

func integrationInt(config map[string]any, key string, fallback int) int {
	if value, ok := integrationIntValue(config, key); ok {
		return value
	}
	return fallback
}

func integrationConfigContainsSecret(value any) bool {
	sensitive := []string{"password", "secret", "token", "privatekey", "accesskey", "credential"}
	switch current := value.(type) {
	case map[string]any:
		for key, nested := range current {
			normalized := strings.ToLower(strings.ReplaceAll(strings.ReplaceAll(key, "_", ""), "-", ""))
			for _, marker := range sensitive {
				if strings.Contains(normalized, marker) {
					return true
				}
			}
			if integrationConfigContainsSecret(nested) {
				return true
			}
		}
	case []any:
		for _, nested := range current {
			if integrationConfigContainsSecret(nested) {
				return true
			}
		}
	}
	return false
}

func validateIntegrationProfile(input integrationProfileInput, creating bool) (integrationProfileInput, error) {
	input.Key = strings.TrimSpace(input.Key)
	input.Name = strings.TrimSpace(input.Name)
	input.Kind = strings.ToLower(strings.TrimSpace(input.Kind))
	if !integrationProfileKeyPattern.MatchString(input.Key) || input.Name == "" || len(input.Name) > 100 {
		return input, fmt.Errorf("profile key or name is invalid")
	}
	if input.Config == nil {
		input.Config = map[string]any{}
	}
	if input.Credentials == nil {
		input.Credentials = map[string]string{}
	}
	configJSON, err := json.Marshal(input.Config)
	if err != nil || len(configJSON) > 64<<10 || len(input.Credentials) > 32 || integrationConfigContainsSecret(input.Config) {
		return input, fmt.Errorf("profile configuration is invalid")
	}
	for key, value := range input.Credentials {
		if strings.TrimSpace(key) == "" || len(key) > 80 || len(value) > 64<<10 {
			return input, fmt.Errorf("profile credentials are invalid")
		}
	}
	baseURL := integrationString(input.Config, "baseUrl")
	endpoint := integrationString(input.Config, "endpoint")
	switch input.Kind {
	case "github":
		if baseURL == "" {
			input.Config["baseUrl"] = "https://github.com"
			baseURL = "https://github.com"
		}
		if validateAutomationURL(baseURL, false) != nil || integrationString(input.Config, "appSlug") == "" || integrationString(input.Config, "appId") == "" {
			return input, fmt.Errorf("GitHub App baseUrl, appSlug, and appId are required")
		}
		if creating && strings.TrimSpace(input.Credentials["privateKey"]) == "" {
			return input, fmt.Errorf("GitHub App privateKey is required")
		}
	case "gitlab":
		if baseURL == "" {
			input.Config["baseUrl"] = "https://gitlab.com"
			baseURL = "https://gitlab.com"
		}
		if validateAutomationURL(baseURL, false) != nil || integrationString(input.Config, "applicationId") == "" || validateAutomationURL(integrationString(input.Config, "redirectUri"), false) != nil {
			return input, fmt.Errorf("GitLab baseUrl, applicationId, and HTTPS redirectUri are required")
		}
		if creating && strings.TrimSpace(input.Credentials["applicationSecret"]) == "" && strings.TrimSpace(input.Credentials["accessToken"]) == "" {
			return input, fmt.Errorf("GitLab applicationSecret or accessToken is required")
		}
	case "registry":
		if endpoint == "" || validateAutomationURL(endpoint, true) != nil {
			return input, fmt.Errorf("registry endpoint is invalid")
		}
		if creating && strings.TrimSpace(input.Credentials["token"]) == "" && strings.TrimSpace(input.Credentials["password"]) == "" {
			return input, fmt.Errorf("registry token or password is required")
		}
	case "s3":
		if endpoint == "" || validateAutomationURL(endpoint, true) != nil || integrationString(input.Config, "bucket") == "" || integrationString(input.Config, "region") == "" {
			return input, fmt.Errorf("object storage endpoint, bucket, and region are required")
		}
		if creating && (strings.TrimSpace(input.Credentials["accessKey"]) == "" || strings.TrimSpace(input.Credentials["secretKey"]) == "") {
			return input, fmt.Errorf("object storage accessKey and secretKey are required")
		}
	case "slack":
		webhookURL := strings.TrimSpace(input.Credentials["webhookUrl"])
		if creating && webhookURL == "" {
			return input, fmt.Errorf("Slack webhookUrl is required")
		}
		if webhookURL != "" && validateAutomationURL(webhookURL, true) != nil {
			return input, fmt.Errorf("Slack webhookUrl is invalid")
		}
		if len(integrationString(input.Config, "username")) > 80 || len(integrationString(input.Config, "iconEmoji")) > 80 {
			return input, fmt.Errorf("Slack display configuration is invalid")
		}
	case "telegram":
		apiBase := integrationString(input.Config, "apiBaseUrl")
		if apiBase == "" {
			apiBase = "https://api.telegram.org"
			input.Config["apiBaseUrl"] = apiBase
		}
		if validateAutomationURL(apiBase, true) != nil {
			return input, fmt.Errorf("Telegram apiBaseUrl is invalid")
		}
		if creating && strings.TrimSpace(input.Credentials["botToken"]) == "" {
			return input, fmt.Errorf("Telegram botToken is required")
		}
		if len(integrationString(input.Config, "defaultChatId")) > 128 {
			return input, fmt.Errorf("Telegram defaultChatId is invalid")
		}
	case "smtp":
		host := integrationString(input.Config, "host")
		port, validPort := integrationIntValue(input.Config, "port")
		if _, configured := input.Config["port"]; !configured {
			port, validPort = 587, true
		}
		fromAddress := integrationString(input.Config, "fromAddress")
		fromName := integrationString(input.Config, "fromName")
		encryption := strings.ToLower(integrationString(input.Config, "encryption"))
		if encryption == "" {
			encryption = "starttls"
			input.Config["encryption"] = encryption
		}
		input.Config["port"] = port
		parsedFrom, parseErr := mail.ParseAddress(fromAddress)
		if host == "" || len(host) > 253 || strings.ContainsAny(host, " /\\\t\r\n@") ||
			!validPort || parseErr != nil || parsedFrom.Address != fromAddress ||
			len(fromName) > 100 || (encryption != "tls" && encryption != "starttls" && encryption != "none") {
			return input, fmt.Errorf("SMTP host, port, sender, or encryption is invalid")
		}
		if ip := net.ParseIP(host); ip != nil && forbiddenAutomationIP(ip) {
			return input, fmt.Errorf("SMTP host is forbidden")
		}
		username, password := strings.TrimSpace(input.Credentials["username"]), input.Credentials["password"]
		if (username == "") != (password == "") {
			return input, fmt.Errorf("SMTP username and password must be configured together")
		}
	default:
		return input, fmt.Errorf("provider kind is invalid")
	}
	return input, nil
}

func (s *Service) externalListIntegrations(w http.ResponseWriter, r *http.Request) error {
	_, project, err := s.externalProjectWithRole(r, access.RoleViewer)
	if err != nil {
		return err
	}
	items, err := s.repository.IntegrationProfiles(r.Context(), project.ID)
	if err != nil {
		return databaseError("Unable to read integration profiles.", err)
	}
	output := make([]map[string]any, 0, len(items))
	for _, item := range items {
		output = append(output, integrationProfileView(item))
	}
	return httpx.OK(w, externalEnvelope(map[string]any{"items": output, "count": len(output)}))
}

func (s *Service) saveExternalIntegration(w http.ResponseWriter, r *http.Request, id int64) error {
	principal, project, err := s.externalProjectWithRole(r, access.RoleAdmin)
	if err != nil {
		return err
	}
	var input integrationProfileInput
	if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil {
		return httpx.BadRequest("Invalid integration profile request.")
	}
	input, err = validateIntegrationProfile(input, id == 0)
	if err != nil {
		return httpx.BadRequest(err.Error())
	}
	credentials := input.Credentials
	if id != 0 && len(credentials) == 0 {
		existing, ok, err := s.repository.IntegrationProfile(r.Context(), id)
		if err != nil {
			return databaseError("Unable to read integration profile.", err)
		}
		if !ok || existing.ProjectID != project.ID {
			return httpx.NotFound("Integration profile not found.")
		}
		cipher := existing.CredentialsCipher
		item, err := s.repository.UpsertIntegrationProfile(r.Context(), IntegrationProfile{
			ID: id, ProjectID: project.ID, Key: input.Key, Name: input.Name, Kind: input.Kind,
			Config: input.Config, CredentialsCipher: cipher, Enabled: boolValue(input.Enabled, existing.Enabled), CreatedBy: principal.ID,
		})
		if err != nil {
			return databaseError("Unable to save integration profile.", err)
		}
		return httpx.OK(w, externalEnvelope(integrationProfileView(item)))
	}
	credentialsJSON, _ := json.Marshal(credentials)
	cipher, err := s.box.Encrypt(credentialsJSON)
	if err != nil {
		return databaseError("Unable to encrypt integration credentials.", err)
	}
	item, err := s.repository.UpsertIntegrationProfile(r.Context(), IntegrationProfile{
		ID: id, ProjectID: project.ID, Key: input.Key, Name: input.Name, Kind: input.Kind,
		Config: input.Config, CredentialsCipher: cipher, Enabled: boolValue(input.Enabled, true), CreatedBy: principal.ID,
	})
	if err != nil {
		return databaseError("Unable to save integration profile.", err)
	}
	status := http.StatusOK
	if id == 0 {
		status = http.StatusCreated
	}
	s.recordExternalRequest(r, principal, project.ID, 0, "", "integration.save", status, "integration", item.ID)
	return httpx.JSON(w, status, externalEnvelope(integrationProfileView(item)))
}

func (s *Service) externalCreateIntegration(w http.ResponseWriter, r *http.Request) error {
	return s.saveExternalIntegration(w, r, 0)
}

func (s *Service) externalUpdateIntegration(w http.ResponseWriter, r *http.Request) error {
	id, err := strconv.ParseInt(r.PathValue("integrationId"), 10, 64)
	if err != nil || id <= 0 {
		return httpx.NotFound("Integration profile not found.")
	}
	return s.saveExternalIntegration(w, r, id)
}

func (s *Service) externalDeleteIntegration(w http.ResponseWriter, r *http.Request) error {
	principal, project, err := s.externalProjectWithRole(r, access.RoleAdmin)
	if err != nil {
		return err
	}
	id, err := strconv.ParseInt(r.PathValue("integrationId"), 10, 64)
	if err != nil || id <= 0 {
		return httpx.NotFound("Integration profile not found.")
	}
	deleted, err := s.repository.DeleteIntegrationProfile(r.Context(), project.ID, id)
	if err != nil {
		return databaseError("Unable to delete integration profile.", err)
	}
	if !deleted {
		return httpx.NotFound("Integration profile not found.")
	}
	s.recordExternalRequest(r, principal, project.ID, 0, "", "integration.delete", http.StatusOK, "integration", id)
	return httpx.OK(w, externalEnvelope(map[string]any{"deleted": true, "id": id}))
}

func (s *Service) externalIntegrationConnection(w http.ResponseWriter, r *http.Request) error {
	principal, project, err := s.externalProjectWithRole(r, access.RoleAdmin)
	if err != nil {
		return err
	}
	id, err := strconv.ParseInt(r.PathValue("integrationId"), 10, 64)
	if err != nil || id <= 0 {
		return httpx.NotFound("Integration profile not found.")
	}
	item, ok, err := s.repository.IntegrationProfile(r.Context(), id)
	if err != nil {
		return databaseError("Unable to read integration profile.", err)
	}
	if !ok || item.ProjectID != project.ID || (item.Kind != "github" && item.Kind != "gitlab") {
		return httpx.NotFound("Integration profile not found.")
	}
	state, err := platformcrypto.RandomToken(32)
	if err != nil {
		return databaseError("Unable to create provider connection state.", err)
	}
	if err := s.repository.CreateIntegrationConnectionState(r.Context(), item.ID, principal.ID, platformcrypto.SHA256Hex(state)); err != nil {
		return databaseError("Unable to save provider connection state.", err)
	}
	baseURL := strings.TrimRight(integrationString(item.Config, "baseUrl"), "/")
	var target string
	if item.Kind == "github" {
		target = baseURL + "/apps/" + url.PathEscape(integrationString(item.Config, "appSlug")) + "/installations/new?state=" + url.QueryEscape(state)
	} else {
		values := url.Values{
			"client_id": {integrationString(item.Config, "applicationId")}, "redirect_uri": {integrationString(item.Config, "redirectUri")},
			"response_type": {"code"}, "scope": {"api"}, "state": {state},
		}
		target = baseURL + "/oauth/authorize?" + values.Encode()
	}
	return httpx.OK(w, externalEnvelope(map[string]any{"authorizeUrl": target, "expiresInSeconds": 600}))
}

func (s *Service) integrationCallback(w http.ResponseWriter, r *http.Request) error {
	state := strings.TrimSpace(r.URL.Query().Get("state"))
	provider := strings.ToLower(strings.TrimSpace(r.PathValue("provider")))
	if state == "" || (provider != "github" && provider != "gitlab") {
		return httpx.BadRequest("Invalid integration callback.")
	}
	item, ok, err := s.repository.ConsumeIntegrationConnectionState(r.Context(), platformcrypto.SHA256Hex(state))
	if err != nil {
		return databaseError("Unable to consume provider connection state.", err)
	}
	if !ok || item.Kind != provider {
		return httpx.BadRequest("Provider connection state is invalid or expired.")
	}
	credentialsJSON, err := s.box.Decrypt(item.CredentialsCipher)
	if err != nil {
		return databaseError("Unable to decrypt provider credentials.", err)
	}
	credentials := map[string]string{}
	_ = json.Unmarshal(credentialsJSON, &credentials)
	if provider == "github" {
		installationID := strings.TrimSpace(r.URL.Query().Get("installation_id"))
		if _, err := strconv.ParseInt(installationID, 10, 64); err != nil {
			return httpx.BadRequest("GitHub installation_id is invalid.")
		}
		item.Config["installationId"] = installationID
	} else {
		code := strings.TrimSpace(r.URL.Query().Get("code"))
		if code == "" || credentials["applicationSecret"] == "" {
			return httpx.BadRequest("GitLab authorization code or application secret is missing.")
		}
		values := url.Values{
			"client_id": {integrationString(item.Config, "applicationId")}, "client_secret": {credentials["applicationSecret"]},
			"code": {code}, "grant_type": {"authorization_code"}, "redirect_uri": {integrationString(item.Config, "redirectUri")},
		}
		tokenURL := strings.TrimRight(integrationString(item.Config, "baseUrl"), "/") + "/oauth/token"
		request, err := http.NewRequestWithContext(r.Context(), http.MethodPost, tokenURL, strings.NewReader(values.Encode()))
		if err != nil {
			return err
		}
		request.Header.Set("Content-Type", "application/x-www-form-urlencoded")
		response, err := s.httpClient.Do(request)
		if err != nil {
			return databaseError("GitLab token exchange failed.", err)
		}
		defer response.Body.Close()
		body, _ := io.ReadAll(io.LimitReader(response.Body, 1<<20))
		if response.StatusCode < 200 || response.StatusCode >= 300 {
			return &httpx.Error{Status: http.StatusBadGateway, Message: "GitLab token exchange failed.", Cause: fmt.Errorf("HTTP %d: %s", response.StatusCode, strings.TrimSpace(string(body)))}
		}
		var token struct {
			AccessToken  string `json:"access_token"`
			RefreshToken string `json:"refresh_token"`
			TokenType    string `json:"token_type"`
			ExpiresIn    int64  `json:"expires_in"`
		}
		if json.Unmarshal(body, &token) != nil || token.AccessToken == "" {
			return &httpx.Error{Status: http.StatusBadGateway, Message: "GitLab token exchange returned an invalid response."}
		}
		credentials["accessToken"] = token.AccessToken
		credentials["refreshToken"] = token.RefreshToken
		credentials["tokenType"] = token.TokenType
		credentials["expiresAt"] = time.Now().UTC().Add(time.Duration(token.ExpiresIn) * time.Second).Format(time.RFC3339)
	}
	updatedCredentials, _ := json.Marshal(credentials)
	cipher, err := s.box.Encrypt(updatedCredentials)
	if err != nil {
		return databaseError("Unable to encrypt provider credentials.", err)
	}
	if err := s.repository.CompleteIntegrationConnection(r.Context(), item.ID, item.Config, cipher, "connected", ""); err != nil {
		return databaseError("Unable to complete provider connection.", err)
	}
	return httpx.OK(w, externalEnvelope(map[string]any{"connected": true, "provider": provider, "profileId": item.ID}))
}

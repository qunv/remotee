package stacks

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"regexp"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/qunv/remotee/internal/access"
	platformcrypto "github.com/qunv/remotee/internal/platform/crypto"
	"github.com/qunv/remotee/internal/platform/httpx"
	platformi18n "github.com/qunv/remotee/internal/platform/i18n"
)

var previewExternalPattern = regexp.MustCompile(`^[A-Za-z0-9._-]{1,128}$`)

type previewPolicyInput struct {
	Enabled          *bool  `json:"enabled"`
	Provider         string `json:"provider"`
	DomainSuffix     string `json:"domainSuffix"`
	ServiceName      string `json:"serviceName"`
	TargetPort       int    `json:"targetPort"`
	PublishedPortEnv string `json:"publishedPortEnv"`
	TTLMinutes       int    `json:"ttlMinutes"`
	MaxPreviews      int    `json:"maxPreviews"`
	AllowForks       bool   `json:"allowForks"`
	SecretPolicy     string `json:"secretPolicy"`
	CallbackURL      string `json:"callbackUrl"`
	CallbackSecret   string `json:"callbackSecret"`
}

func (s *Service) previewDetail(w http.ResponseWriter, r *http.Request) error {
	stackID, err := parsePathID(r, "id")
	if err != nil {
		return err
	}
	principal, _ := access.PrincipalFrom(r.Context())
	if _, ok, err := s.repository.ScopeForStack(r.Context(), stackID, principal.ID, principal.Role == access.RoleAdmin); err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	} else if !ok {
		return notFoundStack(r)
	}
	policy, hasPolicy, err := s.repository.PreviewPolicy(r.Context(), stackID)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	items, err := s.repository.PreviewEnvironments(r.Context(), stackID, 100)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	views := make([]map[string]any, 0, len(items))
	for _, item := range items {
		views = append(views, previewEnvironmentView(item))
	}
	output := map[string]any{"policy": nil, "items": views}
	if hasPolicy {
		output["policy"] = previewPolicyView(policy)
	}
	return httpx.OK(w, output)
}

func (s *Service) upsertPreviewPolicy(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireMutation(r)
	if err != nil {
		return err
	}
	stackID, err := parsePathID(r, "id")
	if err != nil {
		return err
	}
	stack, ok, err := s.repository.Find(r.Context(), stackID)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	if !ok {
		return notFoundStack(r)
	}
	server, ok, err := s.repository.Server(r.Context(), stack.ServerID)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	if !ok || server.Type != "local" {
		return httpx.BadRequest(platformi18n.Text(r, "stack.previewLocalOnly"))
	}
	source, hasSource, err := s.repository.GitSource(r.Context(), stackID)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	if !hasSource || !source.BuildEnabled {
		return httpx.Conflict(platformi18n.Text(r, "stack.previewNeedsBuild"))
	}
	var input previewPolicyInput
	if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil {
		return err
	}
	input.Provider = strings.ToLower(strings.TrimSpace(input.Provider))
	input.DomainSuffix = strings.ToLower(strings.Trim(strings.TrimSpace(input.DomainSuffix), "."))
	input.ServiceName = strings.TrimSpace(input.ServiceName)
	input.PublishedPortEnv = strings.TrimSpace(input.PublishedPortEnv)
	input.SecretPolicy = strings.ToLower(strings.TrimSpace(input.SecretPolicy))
	input.CallbackURL = strings.TrimSpace(input.CallbackURL)
	input.CallbackSecret = strings.TrimSpace(input.CallbackSecret)
	if input.Provider == "" {
		input.Provider = "generic"
	}
	if input.TTLMinutes == 0 {
		input.TTLMinutes = 1440
	}
	if input.MaxPreviews == 0 {
		input.MaxPreviews = 5
	}
	if input.SecretPolicy == "" {
		input.SecretPolicy = "none"
	}
	invalid := (input.Provider != "generic" && input.Provider != "github" && input.Provider != "gitlab") ||
		(input.DomainSuffix != "" && !validRouteDomain("preview."+input.DomainSuffix)) ||
		!resourceNamePattern.MatchString(input.ServiceName) || input.TargetPort < 1 || input.TargetPort > 65535 ||
		!environmentNamePattern.MatchString(input.PublishedPortEnv) || input.TTLMinutes < 5 || input.TTLMinutes > 10080 ||
		input.MaxPreviews < 1 || input.MaxPreviews > 100 || (input.SecretPolicy != "none" && input.SecretPolicy != "inherit")
	if input.CallbackURL != "" && validateAutomationURL(input.CallbackURL, true) != nil {
		invalid = true
	}
	services, _ := stack.Config["services"].(map[string]any)
	if _, exists := services[input.ServiceName]; !exists {
		invalid = true
	}
	if invalid {
		return httpx.BadRequest(platformi18n.Text(r, "stack.invalidPreviewPolicy"))
	}
	hookToken, err := platformcrypto.RandomToken(24)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	webhookSecret, err := platformcrypto.RandomToken(32)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	webhookCipher, err := s.box.Encrypt([]byte(webhookSecret))
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	var callbackCipher []byte
	if input.CallbackURL != "" {
		if input.CallbackSecret == "" {
			input.CallbackSecret, err = platformcrypto.RandomToken(32)
			if err != nil {
				return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
			}
		}
		if len(input.CallbackSecret) < 16 || len(input.CallbackSecret) > 512 {
			return httpx.BadRequest(platformi18n.Text(r, "stack.invalidPreviewPolicy"))
		}
		callbackCipher, err = s.box.Encrypt([]byte(input.CallbackSecret))
		if err != nil {
			return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
		}
	}
	item, err := s.repository.UpsertPreviewPolicy(r.Context(), PreviewPolicy{
		StackID: stackID, Enabled: boolValue(input.Enabled, true), Provider: input.Provider,
		HookTokenHash: platformcrypto.SHA256Hex(hookToken), WebhookSecretCipher: webhookCipher,
		DomainSuffix: input.DomainSuffix, ServiceName: input.ServiceName, TargetPort: input.TargetPort,
		PublishedPortEnv: input.PublishedPortEnv, TTLMinutes: input.TTLMinutes, MaxPreviews: input.MaxPreviews,
		AllowForks: input.AllowForks, SecretPolicy: input.SecretPolicy, CallbackURL: input.CallbackURL,
		CallbackSecretCipher: callbackCipher, CreatedBy: principal.ID,
	})
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	s.signalAutomation()
	s.writeAudit(r.Context(), principal.ID, "docker.stack.preview.policy.upsert", strconv.FormatInt(stackID, 10), map[string]any{
		"provider": item.Provider, "maxPreviews": item.MaxPreviews, "allowForks": item.AllowForks,
		"secretPolicy": item.SecretPolicy,
	})
	return httpx.OK(w, map[string]any{
		"ok": true, "policy": previewPolicyView(item),
		"hookPath": "/api/hooks/previews/" + hookToken, "webhookSecret": webhookSecret,
		"callbackSecret": input.CallbackSecret,
	})
}

func (s *Service) previewWebhook(w http.ResponseWriter, r *http.Request) error {
	token := strings.TrimSpace(r.PathValue("hookToken"))
	if len(token) < 20 || len(token) > 128 {
		return httpx.NotFound("Preview webhook not found.")
	}
	policy, ok, err := s.repository.FindPreviewPolicyByToken(r.Context(), platformcrypto.SHA256Hex(token))
	if err != nil {
		return httpx.ServiceUnavailable("Preview webhook unavailable.", err)
	}
	if !ok || !policy.Enabled {
		return httpx.NotFound("Preview webhook not found.")
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, (1<<20)+1))
	if err != nil || len(body) == 0 || len(body) > 1<<20 {
		return httpx.BadRequest("Invalid preview webhook payload.")
	}
	secret, err := s.box.Decrypt(policy.WebhookSecretCipher)
	if err != nil {
		return httpx.ServiceUnavailable("Preview webhook unavailable.", err)
	}
	signature := firstNonEmpty(r.Header.Get("X-Remotee-Signature"), r.Header.Get("X-Hub-Signature-256"))
	if !verifyAutomationSignature(secret, body, signature) {
		return httpx.Unauthorized("Invalid preview webhook signature.")
	}
	event, err := parsePreviewEvent(policy.Provider, body)
	if err != nil {
		return httpx.BadRequest("Invalid preview webhook payload.")
	}
	if event.Forked && !policy.AllowForks {
		return httpx.Forbidden("Fork previews are disabled.")
	}
	environmentKey := previewEnvironmentKey(event.ExternalID)
	item, created, err := s.repository.EnqueuePreview(r.Context(), policy, event.ExternalID, environmentKey,
		event.Revision, event.Namespace, event.Forked, event.Closing)
	if err != nil {
		if strings.Contains(err.Error(), "quota") {
			return httpx.Conflict("Preview quota exceeded.")
		}
		if errors.Is(err, pgx.ErrNoRows) {
			return httpx.NotFound("Preview environment not found.")
		}
		return databaseError("Unable to queue preview environment.", err)
	}
	if created {
		s.signalAutomation()
		s.signalOutbox()
	}
	return httpx.JSON(w, http.StatusAccepted, map[string]any{
		"ok": true, "queued": true, "previewId": item.ID, "status": item.Status,
		"environmentKey": item.EnvironmentKey, "domain": item.Domain,
	})
}

type previewEvent struct {
	Action     string
	ExternalID string
	Revision   string
	Namespace  string
	Forked     bool
	Closing    bool
}

func parsePreviewEvent(provider string, body []byte) (previewEvent, error) {
	var generic struct {
		Action          string `json:"action"`
		ExternalID      string `json:"externalId"`
		Revision        string `json:"revision"`
		SourceNamespace string `json:"sourceNamespace"`
		Forked          bool   `json:"forked"`
		PullRequest     struct {
			Number int `json:"number"`
			Head   struct {
				SHA  string `json:"sha"`
				Repo struct {
					FullName string `json:"full_name"`
					Fork     bool   `json:"fork"`
				} `json:"repo"`
			} `json:"head"`
		} `json:"pull_request"`
		ObjectAttributes struct {
			IID        int    `json:"iid"`
			Action     string `json:"action"`
			State      string `json:"state"`
			LastCommit struct {
				ID string `json:"id"`
			} `json:"last_commit"`
			Source struct {
				PathWithNamespace string `json:"path_with_namespace"`
			} `json:"source"`
			SourceProjectID int `json:"source_project_id"`
			TargetProjectID int `json:"target_project_id"`
		} `json:"object_attributes"`
	}
	if err := json.Unmarshal(body, &generic); err != nil {
		return previewEvent{}, err
	}
	event := previewEvent{Action: generic.Action, ExternalID: generic.ExternalID, Revision: generic.Revision, Namespace: generic.SourceNamespace, Forked: generic.Forked}
	switch provider {
	case "github":
		event.ExternalID = strconv.Itoa(generic.PullRequest.Number)
		event.Revision = generic.PullRequest.Head.SHA
		event.Namespace = generic.PullRequest.Head.Repo.FullName
		event.Forked = generic.PullRequest.Head.Repo.Fork
	case "gitlab":
		event.ExternalID = strconv.Itoa(generic.ObjectAttributes.IID)
		event.Revision = generic.ObjectAttributes.LastCommit.ID
		event.Namespace = generic.ObjectAttributes.Source.PathWithNamespace
		event.Forked = generic.ObjectAttributes.SourceProjectID != 0 && generic.ObjectAttributes.SourceProjectID != generic.ObjectAttributes.TargetProjectID
		event.Action = firstNonEmpty(generic.ObjectAttributes.Action, generic.ObjectAttributes.State)
	}
	event.Action = strings.ToLower(strings.TrimSpace(event.Action))
	event.ExternalID = strings.TrimSpace(event.ExternalID)
	event.Revision = strings.TrimSpace(event.Revision)
	event.Namespace = truncateRunes(strings.TrimSpace(event.Namespace), 300)
	event.Closing = event.Action == "close" || event.Action == "closed" || event.Action == "merge" || event.Action == "merged"
	if !previewExternalPattern.MatchString(event.ExternalID) || (!event.Closing && (len(event.Revision) < 7 || len(event.Revision) > 128)) {
		return previewEvent{}, errors.New("invalid preview event")
	}
	return event, nil
}

func previewEnvironmentKey(externalID string) string {
	value := strings.ToLower(externalID)
	value = regexp.MustCompile(`[^a-z0-9-]+`).ReplaceAllString(value, "-")
	value = strings.Trim(value, "-")
	if value == "" {
		value = platformcrypto.SHA256Hex(externalID)[:12]
	}
	return truncateRunes("preview-"+value, 63)
}

func previewPolicyView(item PreviewPolicy) map[string]any {
	return map[string]any{
		"stackId": item.StackID, "enabled": item.Enabled, "provider": item.Provider,
		"domainSuffix": item.DomainSuffix, "serviceName": item.ServiceName, "targetPort": item.TargetPort,
		"publishedPortEnv": item.PublishedPortEnv, "ttlMinutes": item.TTLMinutes,
		"maxPreviews": item.MaxPreviews, "allowForks": item.AllowForks, "secretPolicy": item.SecretPolicy,
		"callbackUrl": item.CallbackURL, "callbackSecret": func() string {
			if len(item.CallbackSecretCipher) > 0 {
				return keepAutomationSecret
			}
			return ""
		}(),
		"createdAt": item.CreatedAt, "updatedAt": item.UpdatedAt,
	}
}

func previewEnvironmentView(item PreviewEnvironment) map[string]any {
	return map[string]any{
		"id": item.ID, "baseStackId": item.PolicyStackID, "stackId": item.PreviewStackID,
		"environmentId": item.ManagedEnvironmentID, "externalId": item.ExternalID,
		"environmentKey": item.EnvironmentKey, "revision": item.SourceRevision,
		"sourceNamespace": item.SourceNamespace, "forked": item.Forked, "domain": item.Domain,
		"publishedPort": item.PublishedPort, "status": item.Status, "lastError": item.LastError,
		"callbackStatus": item.CallbackStatus, "expiresAt": item.ExpiresAt,
		"closedAt": item.ClosedAt, "createdAt": item.CreatedAt, "updatedAt": item.UpdatedAt,
	}
}

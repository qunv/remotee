package stacks

import (
	"crypto/hmac"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/qunv/remotee/internal/access"
	platformcrypto "github.com/qunv/remotee/internal/platform/crypto"
	"github.com/qunv/remotee/internal/platform/httpx"
	platformi18n "github.com/qunv/remotee/internal/platform/i18n"
)

var (
	automationNamePattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9 ._:/-]{1,119}$`)
	branchPattern         = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._/-]{0,199}$`)
	resourceNamePattern   = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_.-]{0,199}$`)
	eventPattern          = regexp.MustCompile(`^[a-z][a-z0-9_.-]{1,126}(?:\.\*)?$|^\*$`)
)

const keepAutomationSecret = "__REMOTEE_KEEP_SECRET__"

func (s *Service) automationDetail(w http.ResponseWriter, r *http.Request) error {
	stackID, err := parsePathID(r, "id")
	if err != nil {
		return err
	}
	if _, _, err := s.requireStackRead(r, stackID); err != nil {
		return err
	}
	stack, ok, err := s.repository.Find(r.Context(), stackID)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	if !ok {
		return notFoundStack(r)
	}
	source, hasSource, err := s.repository.GitSource(r.Context(), stackID)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	subscriptions, err := s.repository.WebhookSubscriptions(r.Context(), stackID)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	deliveries, err := s.repository.WebhookDeliveries(r.Context(), stackID, 50)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	notificationRoutes, err := s.repository.NotificationRoutes(r.Context(), stackID)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	notificationDeliveries, err := s.repository.NotificationDeliveries(r.Context(), stackID, 50)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	notificationSummary, err := s.repository.NotificationDeliverySummary(r.Context(), stackID)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	policy, hasPolicy, err := s.repository.HealthPolicy(r.Context(), stackID)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	incidents, err := s.repository.HealthIncidents(r.Context(), stackID, 50)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	schedules, err := s.repository.BackupSchedules(r.Context(), stackID)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	runs, err := s.repository.BackupRuns(r.Context(), stackID, 50)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	restoreRuns, err := s.repository.RestoreRuns(r.Context(), stackID, 50)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	drillPolicies, err := s.repository.RestoreDrillPolicies(r.Context(), stackID)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	output := map[string]any{
		"stackId": stack.ID, "stackKey": stack.Key,
		"source": nil, "webhooks": webhookSubscriptionViews(subscriptions),
		"deliveries":             webhookDeliveryViews(deliveries),
		"notificationRoutes":     notificationRouteViews(notificationRoutes),
		"notificationDeliveries": notificationDeliveryViews(notificationDeliveries),
		"notificationSummary": map[string]any{
			"pending": notificationSummary.Pending, "sending": notificationSummary.Sending,
			"succeeded": notificationSummary.Succeeded, "failed": notificationSummary.Failed,
			"dead": notificationSummary.Dead, "suppressed": notificationSummary.Suppressed,
			"lastSucceededAt": notificationSummary.LastSucceededAt, "lastFailedAt": notificationSummary.LastFailedAt,
		}, "healthPolicy": nil,
		"incidents": healthIncidentViews(incidents), "backupSchedules": []map[string]any{},
		"backupRuns": backupRunViews(runs), "restoreRuns": restoreRunViews(restoreRuns),
		"restoreDrillPolicies": restoreDrillPolicyViews(drillPolicies),
	}
	if hasSource {
		output["source"] = gitSourceView(source)
	}
	if hasPolicy {
		output["healthPolicy"] = healthPolicyView(policy)
	}
	backupViews := make([]map[string]any, 0, len(schedules))
	for _, schedule := range schedules {
		backupViews = append(backupViews, s.backupScheduleView(schedule))
	}
	output["backupSchedules"] = backupViews
	return httpx.OK(w, output)
}

type gitSourceInput struct {
	GitProfileID      int64  `json:"gitProfileId"`
	RegistryProfileID int64  `json:"registryProfileId"`
	RepositoryURL     string `json:"repositoryUrl"`
	Branch            string `json:"branch"`
	ComposePath       string `json:"composePath"`
	Enabled           *bool  `json:"enabled"`
	BuildEnabled      bool   `json:"buildEnabled"`
	DockerfilePath    string `json:"dockerfilePath"`
	BuildContext      string `json:"buildContext"`
	BuildService      string `json:"buildService"`
	ImageRepository   string `json:"imageRepository"`
	RegistryUsername  string `json:"registryUsername"`
	RegistryPassword  string `json:"registryPassword"`
}

func (s *Service) upsertGitSource(w http.ResponseWriter, r *http.Request) error {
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
	var input gitSourceInput
	if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil {
		return err
	}
	input.RepositoryURL = strings.TrimSpace(input.RepositoryURL)
	input.Branch = strings.TrimSpace(input.Branch)
	input.ComposePath = strings.TrimSpace(input.ComposePath)
	input.DockerfilePath = strings.TrimSpace(input.DockerfilePath)
	input.BuildContext = strings.TrimSpace(input.BuildContext)
	input.BuildService = strings.TrimSpace(input.BuildService)
	input.ImageRepository = strings.TrimSpace(input.ImageRepository)
	input.RegistryUsername = strings.TrimSpace(input.RegistryUsername)
	input.RegistryPassword = strings.TrimSpace(input.RegistryPassword)
	if input.Branch == "" {
		input.Branch = "main"
	}
	if input.ComposePath == "" {
		input.ComposePath = "compose.yaml"
	}
	if input.DockerfilePath == "" {
		input.DockerfilePath = "Dockerfile"
	}
	if input.BuildContext == "" {
		input.BuildContext = "."
	}
	if input.BuildEnabled && (!strings.HasPrefix(input.RepositoryURL, "https://") || !resourceNamePattern.MatchString(input.BuildService) || !validImageRepository(input.ImageRepository)) {
		return httpx.BadRequest(platformi18n.Text(r, "stack.invalidAutomation"))
	}
	if input.GitProfileID > 0 {
		if _, err := s.stackIntegrationProfile(r.Context(), stack.ID, input.GitProfileID, "github", "gitlab"); err != nil {
			return httpx.BadRequest(platformi18n.Text(r, "stack.invalidAutomation"))
		}
	}
	if input.RegistryProfileID > 0 {
		if _, err := s.stackIntegrationProfile(r.Context(), stack.ID, input.RegistryProfileID, "registry"); err != nil {
			return httpx.BadRequest(platformi18n.Text(r, "stack.invalidAutomation"))
		}
		input.RegistryUsername, input.RegistryPassword = "", ""
	}
	existingSource, hasExistingSource, err := s.repository.GitSource(r.Context(), stackID)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	var registryPasswordCipher []byte
	switch {
	case input.RegistryUsername == "" && input.RegistryPassword == "":
	case input.RegistryUsername != "" && (input.RegistryPassword == keepAutomationSecret || input.RegistryPassword == "") && hasExistingSource && existingSource.RegistryUsername == input.RegistryUsername && len(existingSource.RegistryPasswordCipher) > 0:
		registryPasswordCipher = existingSource.RegistryPasswordCipher
	case input.RegistryUsername != "" && len(input.RegistryPassword) >= 8 && len(input.RegistryPassword) <= 2048:
		registryPasswordCipher, err = s.box.Encrypt([]byte(input.RegistryPassword))
		if err != nil {
			return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
		}
	default:
		return httpx.BadRequest(platformi18n.Text(r, "stack.invalidAutomation"))
	}
	if err := validateRepositoryURL(input.RepositoryURL); err != nil || !branchPattern.MatchString(input.Branch) ||
		len(input.ComposePath) > 500 || strings.HasPrefix(input.ComposePath, "/") || strings.Contains(input.ComposePath, "..") ||
		len(input.DockerfilePath) > 500 || strings.HasPrefix(input.DockerfilePath, "/") || strings.Contains(input.DockerfilePath, "..") ||
		len(input.BuildContext) > 500 || strings.HasPrefix(input.BuildContext, "/") || strings.Contains(input.BuildContext, "..") ||
		(input.BuildEnabled && !validImageRepository(input.ImageRepository)) {
		return httpx.BadRequest(platformi18n.Text(r, "stack.invalidAutomation"))
	}
	hookToken, err := platformcrypto.RandomToken(24)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	webhookSecret, err := platformcrypto.RandomToken(32)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	cipher, err := s.box.Encrypt([]byte(webhookSecret))
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	item, err := s.repository.UpsertGitSource(r.Context(), GitSource{
		StackID: stackID, GitProfileID: input.GitProfileID, RegistryProfileID: input.RegistryProfileID,
		RepositoryURL: input.RepositoryURL, Branch: input.Branch,
		ComposePath: input.ComposePath, Enabled: boolValue(input.Enabled, true), CreatedBy: principal.ID,
		BuildEnabled: input.BuildEnabled, DockerfilePath: input.DockerfilePath,
		BuildContext: input.BuildContext, BuildService: input.BuildService, ImageRepository: input.ImageRepository,
		RegistryUsername: input.RegistryUsername, RegistryPasswordCipher: registryPasswordCipher,
	}, platformcrypto.SHA256Hex(hookToken), cipher)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	s.writeAudit(r.Context(), principal.ID, "docker.stack.source.upsert", strconv.FormatInt(stackID, 10), map[string]any{
		"repositoryUrl": item.RepositoryURL, "branch": item.Branch, "enabled": item.Enabled,
		"buildEnabled": item.BuildEnabled, "gitProfileId": item.GitProfileID,
		"registryProfileId": item.RegistryProfileID, "registryConfigured": item.RegistryProfileID > 0 || item.RegistryUsername != "",
	})
	return httpx.OK(w, map[string]any{
		"ok": true, "source": gitSourceView(item),
		"hookPath": "/api/hooks/stacks/" + hookToken, "webhookSecret": webhookSecret,
		"message": platformi18n.Text(r, "stack.sourceSaved"),
	})
}

func (s *Service) deleteGitSource(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireMutation(r)
	if err != nil {
		return err
	}
	stackID, err := parsePathID(r, "id")
	if err != nil {
		return err
	}
	deleted, err := s.repository.DeleteGitSource(r.Context(), stackID)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	if !deleted {
		return httpx.NotFound(platformi18n.Text(r, "stack.sourceNotFound"))
	}
	s.writeAudit(r.Context(), principal.ID, "docker.stack.source.delete", strconv.FormatInt(stackID, 10), nil)
	return httpx.OK(w, map[string]any{"ok": true})
}

func (s *Service) gitWebhook(w http.ResponseWriter, r *http.Request) error {
	token := strings.TrimSpace(r.PathValue("hookToken"))
	if len(token) < 20 || len(token) > 128 {
		return httpx.NotFound("Webhook not found.")
	}
	source, ok, err := s.repository.FindGitSourceByToken(r.Context(), platformcrypto.SHA256Hex(token))
	if err != nil {
		return httpx.ServiceUnavailable("Webhook unavailable.", err)
	}
	if !ok || !source.Enabled {
		return httpx.NotFound("Webhook not found.")
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, (1<<20)+1))
	if err != nil || len(body) == 0 || len(body) > 1<<20 {
		return httpx.BadRequest("Invalid webhook payload.")
	}
	secret, err := s.box.Decrypt(source.WebhookSecretCipher)
	if err != nil {
		return httpx.ServiceUnavailable("Webhook unavailable.", err)
	}
	signature := r.Header.Get("X-Remotee-Signature")
	if signature == "" {
		signature = r.Header.Get("X-Hub-Signature-256")
	}
	if !verifyAutomationSignature(secret, body, signature) {
		return httpx.Unauthorized("Invalid webhook signature.")
	}
	var payload struct {
		Ref         string `json:"ref"`
		After       string `json:"after"`
		CheckoutSHA string `json:"checkout_sha"`
		HeadCommit  struct {
			ID      string `json:"id"`
			Message string `json:"message"`
			Author  struct {
				Name     string `json:"name"`
				Username string `json:"username"`
			} `json:"author"`
		} `json:"head_commit"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return httpx.BadRequest("Invalid webhook payload.")
	}
	branch := strings.TrimPrefix(strings.TrimSpace(payload.Ref), "refs/heads/")
	if branch != source.Branch {
		return httpx.OK(w, map[string]any{"ok": true, "ignored": true, "reason": "branch_mismatch"})
	}
	revision := firstNonEmpty(payload.After, payload.CheckoutSHA, payload.HeadCommit.ID)
	if len(revision) < 7 || len(revision) > 128 {
		return httpx.BadRequest("Webhook revision is invalid.")
	}
	author := firstNonEmpty(payload.HeadCommit.Author.Name, payload.HeadCommit.Author.Username)
	provenance := DeploymentProvenance{
		SourceType: "git", Revision: revision,
		Author: truncateRunes(author, 200), Message: truncateRunes(payload.HeadCommit.Message, 2000),
	}
	if source.BuildEnabled {
		build, created, err := s.repository.EnqueueGitSourceBuild(r.Context(), source, provenance)
		if err != nil {
			return databaseError("Unable to queue source build.", err)
		}
		if created {
			s.signalAutomation()
			s.signalOutbox()
		}
		return httpx.JSON(w, http.StatusAccepted, map[string]any{
			"ok": true, "queued": true, "reused": !created,
			"buildRunId": build.ID, "buildStatus": build.Status,
			"message": "Source build queued.",
		})
	}
	deployment, created, err := s.repository.EnqueueGitDeployment(r.Context(), source, provenance, httpx.RequestID(r))
	if err != nil {
		return databaseError("Unable to queue deployment.", err)
	}
	if created {
		s.signalDeployments()
		s.signalOutbox()
	}
	return httpx.JSON(w, http.StatusAccepted, queuedDeploymentResponse(deployment, created, "Deployment queued."))
}

type webhookSubscriptionInput struct {
	Name          string   `json:"name"`
	TargetURL     string   `json:"targetUrl"`
	Secret        string   `json:"secret"`
	EventPatterns []string `json:"eventPatterns"`
	Enabled       *bool    `json:"enabled"`
}

func (s *Service) createWebhookSubscription(w http.ResponseWriter, r *http.Request) error {
	return s.saveWebhookSubscription(w, r, 0)
}

func (s *Service) updateWebhookSubscription(w http.ResponseWriter, r *http.Request) error {
	id, err := parseAutomationID(r, "subscriptionId")
	if err != nil {
		return err
	}
	return s.saveWebhookSubscription(w, r, id)
}

func (s *Service) saveWebhookSubscription(w http.ResponseWriter, r *http.Request, id int64) error {
	principal, err := s.requireMutation(r)
	if err != nil {
		return err
	}
	stackID, err := parsePathID(r, "id")
	if err != nil {
		return err
	}
	var input webhookSubscriptionInput
	if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil {
		return err
	}
	input.Name = strings.TrimSpace(input.Name)
	input.TargetURL = strings.TrimSpace(input.TargetURL)
	if !automationNamePattern.MatchString(input.Name) || validateAutomationURL(input.TargetURL, true) != nil ||
		len(input.EventPatterns) == 0 || len(input.EventPatterns) > 32 {
		return httpx.BadRequest(platformi18n.Text(r, "stack.invalidAutomation"))
	}
	for _, pattern := range input.EventPatterns {
		if !eventPattern.MatchString(strings.TrimSpace(pattern)) {
			return httpx.BadRequest(platformi18n.Text(r, "stack.invalidAutomation"))
		}
	}
	secret := strings.TrimSpace(input.Secret)
	if id == 0 && secret == "" {
		secret, err = platformcrypto.RandomToken(32)
		if err != nil {
			return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
		}
	}
	var cipher []byte
	if id > 0 && (secret == "" || secret == keepAutomationSecret) {
		existing, err := s.repository.WebhookSubscriptions(r.Context(), stackID)
		if err != nil {
			return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
		}
		for _, candidate := range existing {
			if candidate.ID == id {
				cipher = candidate.SecretCipher
				break
			}
		}
		if len(cipher) == 0 {
			return httpx.NotFound(platformi18n.Text(r, "stack.webhookNotFound"))
		}
	} else {
		if len(secret) < 16 || len(secret) > 512 {
			return httpx.BadRequest(platformi18n.Text(r, "stack.invalidAutomation"))
		}
		cipher, err = s.box.Encrypt([]byte(secret))
		if err != nil {
			return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
		}
	}
	stack, ok, err := s.repository.Find(r.Context(), stackID)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	if !ok {
		return notFoundStack(r)
	}
	item, err := s.repository.UpsertWebhookSubscription(r.Context(), WebhookSubscription{
		ID: id, ProjectID: stack.ProjectID, StackID: stackID, APIVersion: "v1", Name: input.Name, TargetURL: input.TargetURL,
		SecretCipher: cipher, EventPatterns: input.EventPatterns,
		Enabled: boolValue(input.Enabled, true), CreatedBy: principal.ID,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound(platformi18n.Text(r, "stack.webhookNotFound"))
	}
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	s.writeAudit(r.Context(), principal.ID, "docker.stack.webhook.upsert", strconv.FormatInt(item.ID, 10), map[string]any{
		"stackId": stackID, "targetUrl": item.TargetURL, "events": item.EventPatterns,
	})
	response := map[string]any{"ok": true, "webhook": webhookSubscriptionView(item)}
	if id == 0 {
		response["secret"] = secret
	}
	return httpx.OK(w, response)
}

func (s *Service) deleteWebhookSubscription(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireMutation(r)
	if err != nil {
		return err
	}
	stackID, err := parsePathID(r, "id")
	if err != nil {
		return err
	}
	id, err := parseAutomationID(r, "subscriptionId")
	if err != nil {
		return err
	}
	deleted, err := s.repository.DeleteWebhookSubscription(r.Context(), stackID, id)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	if !deleted {
		return httpx.NotFound(platformi18n.Text(r, "stack.webhookNotFound"))
	}
	s.writeAudit(r.Context(), principal.ID, "docker.stack.webhook.delete", strconv.FormatInt(id, 10), map[string]any{"stackId": stackID})
	return httpx.OK(w, map[string]any{"ok": true})
}

type healthPolicyInput struct {
	Mode              string `json:"mode"`
	ServiceName       string `json:"serviceName"`
	EndpointURL       string `json:"endpointUrl"`
	IntervalSeconds   int    `json:"intervalSeconds"`
	TimeoutSeconds    int    `json:"timeoutSeconds"`
	FailureThreshold  int    `json:"failureThreshold"`
	RecoveryThreshold int    `json:"recoveryThreshold"`
	Enabled           *bool  `json:"enabled"`
}

func (s *Service) upsertHealthPolicy(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireMutation(r)
	if err != nil {
		return err
	}
	stackID, err := parsePathID(r, "id")
	if err != nil {
		return err
	}
	var input healthPolicyInput
	if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil {
		return err
	}
	input.Mode = strings.TrimSpace(input.Mode)
	input.ServiceName = strings.TrimSpace(input.ServiceName)
	input.EndpointURL = strings.TrimSpace(input.EndpointURL)
	if input.IntervalSeconds == 0 {
		input.IntervalSeconds = 30
	}
	if input.TimeoutSeconds == 0 {
		input.TimeoutSeconds = 5
	}
	if input.FailureThreshold == 0 {
		input.FailureThreshold = 3
	}
	if input.RecoveryThreshold == 0 {
		input.RecoveryThreshold = 2
	}
	invalid := (input.Mode != "docker" && input.Mode != "http") || input.IntervalSeconds < 10 || input.IntervalSeconds > 86400 ||
		input.TimeoutSeconds < 1 || input.TimeoutSeconds > 60 || input.FailureThreshold < 1 || input.FailureThreshold > 20 ||
		input.RecoveryThreshold < 1 || input.RecoveryThreshold > 20
	if input.Mode == "docker" && input.ServiceName != "" && !resourceNamePattern.MatchString(input.ServiceName) {
		invalid = true
	}
	if input.Mode == "http" && validateAutomationURL(input.EndpointURL, true) != nil {
		invalid = true
	}
	if invalid {
		return httpx.BadRequest(platformi18n.Text(r, "stack.invalidAutomation"))
	}
	policy, err := s.repository.UpsertHealthPolicy(r.Context(), HealthPolicy{
		StackID: stackID, Mode: input.Mode, ServiceName: input.ServiceName, EndpointURL: input.EndpointURL,
		IntervalSeconds: input.IntervalSeconds, TimeoutSeconds: input.TimeoutSeconds,
		FailureThreshold: input.FailureThreshold, RecoveryThreshold: input.RecoveryThreshold,
		Enabled: boolValue(input.Enabled, true),
	}, principal.ID)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	s.signalAutomation()
	s.writeAudit(r.Context(), principal.ID, "docker.stack.health.upsert", strconv.FormatInt(stackID, 10), map[string]any{"mode": policy.Mode, "enabled": policy.Enabled})
	return httpx.OK(w, map[string]any{"ok": true, "healthPolicy": healthPolicyView(policy)})
}

type backupScheduleInput struct {
	StorageProfileID   int64             `json:"storageProfileId"`
	Name               string            `json:"name"`
	Engine             string            `json:"engine"`
	ServiceName        string            `json:"serviceName"`
	NetworkName        string            `json:"networkName"`
	DatabaseName       string            `json:"databaseName"`
	DatabaseUser       string            `json:"databaseUser"`
	PasswordSecretName string            `json:"passwordSecretName"`
	DatabaseHost       string            `json:"databaseHost"`
	DatabasePort       int               `json:"databasePort"`
	IntervalMinutes    int               `json:"intervalMinutes"`
	RetentionCount     int               `json:"retentionCount"`
	DestinationType    string            `json:"destinationType"`
	Destination        BackupDestination `json:"destination"`
	Enabled            *bool             `json:"enabled"`
}

func (s *Service) createBackupSchedule(w http.ResponseWriter, r *http.Request) error {
	return s.saveBackupSchedule(w, r, 0)
}

func (s *Service) updateBackupSchedule(w http.ResponseWriter, r *http.Request) error {
	id, err := parseAutomationID(r, "scheduleId")
	if err != nil {
		return err
	}
	return s.saveBackupSchedule(w, r, id)
}

func (s *Service) saveBackupSchedule(w http.ResponseWriter, r *http.Request, id int64) error {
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
	var input backupScheduleInput
	if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil {
		return err
	}
	normalizeBackupInput(&input, stack.Key)
	if input.StorageProfileID > 0 {
		if _, err := s.stackIntegrationProfile(r.Context(), stack.ID, input.StorageProfileID, "s3"); err != nil {
			return httpx.BadRequest(platformi18n.Text(r, "stack.invalidAutomation"))
		}
		input.DestinationType = "s3"
		input.Destination = BackupDestination{}
	}
	if err := validateBackupInput(input, stack); err != nil {
		return httpx.BadRequest(platformi18n.Text(r, "stack.invalidAutomation"))
	}
	destinationData, err := json.Marshal(input.Destination)
	if err != nil {
		return httpx.BadRequest(platformi18n.Text(r, "stack.invalidAutomation"))
	}
	cipher, err := s.box.Encrypt(destinationData)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	schedule, err := s.repository.UpsertBackupSchedule(r.Context(), BackupSchedule{
		ID: id, StackID: stackID, StorageProfileID: input.StorageProfileID, Name: input.Name, Engine: input.Engine,
		ServiceName: input.ServiceName, NetworkName: input.NetworkName,
		DatabaseName: input.DatabaseName, DatabaseUser: input.DatabaseUser,
		PasswordSecretName: input.PasswordSecretName, DatabaseHost: input.DatabaseHost,
		DatabasePort: input.DatabasePort, IntervalMinutes: input.IntervalMinutes,
		RetentionCount: input.RetentionCount, DestinationType: input.DestinationType,
		DestinationCipher: cipher, Enabled: boolValue(input.Enabled, true),
	}, principal.ID)
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound(platformi18n.Text(r, "stack.backupNotFound"))
	}
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	s.signalAutomation()
	s.writeAudit(r.Context(), principal.ID, "docker.stack.backup.upsert", strconv.FormatInt(schedule.ID, 10), map[string]any{
		"stackId": stackID, "engine": schedule.Engine, "destination": schedule.DestinationType,
	})
	return httpx.OK(w, map[string]any{"ok": true, "backupSchedule": s.backupScheduleView(schedule)})
}

func (s *Service) deleteBackupSchedule(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireMutation(r)
	if err != nil {
		return err
	}
	stackID, err := parsePathID(r, "id")
	if err != nil {
		return err
	}
	id, err := parseAutomationID(r, "scheduleId")
	if err != nil {
		return err
	}
	deleted, err := s.repository.DeleteBackupSchedule(r.Context(), stackID, id)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	if !deleted {
		return httpx.NotFound(platformi18n.Text(r, "stack.backupNotFound"))
	}
	s.writeAudit(r.Context(), principal.ID, "docker.stack.backup.delete", strconv.FormatInt(id, 10), map[string]any{"stackId": stackID})
	return httpx.OK(w, map[string]any{"ok": true})
}

func (s *Service) runBackupNow(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireMutation(r)
	if err != nil {
		return err
	}
	stackID, err := parsePathID(r, "id")
	if err != nil {
		return err
	}
	id, err := parseAutomationID(r, "scheduleId")
	if err != nil {
		return err
	}
	_, run, err := s.repository.TriggerBackup(r.Context(), stackID, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound(platformi18n.Text(r, "stack.backupNotFound"))
	}
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	s.signalAutomation()
	s.signalOutbox()
	s.writeAudit(r.Context(), principal.ID, "docker.stack.backup.run", strconv.FormatInt(run.ID, 10), map[string]any{"stackId": stackID, "scheduleId": id})
	return httpx.JSON(w, http.StatusAccepted, map[string]any{"ok": true, "runId": run.ID, "status": run.Status})
}

type restoreBackupInput struct {
	Confirmation string `json:"confirmation"`
}

func (s *Service) restoreBackupRun(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireMutation(r)
	if err != nil {
		return err
	}
	stackID, err := parsePathID(r, "id")
	if err != nil {
		return err
	}
	scheduleID, err := parseAutomationID(r, "scheduleId")
	if err != nil {
		return err
	}
	runID, err := parseAutomationID(r, "runId")
	if err != nil {
		return err
	}
	var input restoreBackupInput
	if err := httpx.DecodeJSON(r, 4096, &input); err != nil {
		return err
	}
	schedule, source, ok, err := s.repository.BackupArtifact(r.Context(), stackID, scheduleID, runID)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	if !ok {
		return httpx.NotFound(platformi18n.Text(r, "stack.backupNotFound"))
	}
	if strings.TrimSpace(input.Confirmation) != schedule.DatabaseName {
		return httpx.BadRequest("Type the database name exactly to confirm this destructive restore.")
	}
	restore, err := s.repository.TriggerRestore(r.Context(), stackID, scheduleID, source.ID, "restore", schedule.DatabaseName, principal.ID)
	if errors.Is(err, errRestoreAlreadyActive) {
		return httpx.Conflict("A restore is already queued or running for this database.")
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound(platformi18n.Text(r, "stack.backupNotFound"))
	}
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	s.signalAutomation()
	s.signalOutbox()
	s.writeAudit(r.Context(), principal.ID, "docker.stack.backup.restore", strconv.FormatInt(restore.ID, 10), map[string]any{
		"stackId": stackID, "scheduleId": scheduleID, "backupRunId": source.ID,
		"targetDatabaseName": schedule.DatabaseName, "checksumSha256": source.ChecksumSHA256,
	})
	return httpx.JSON(w, http.StatusAccepted, map[string]any{
		"ok": true, "restoreRunId": restore.ID, "status": restore.Status,
		"targetDatabaseName": restore.TargetDatabaseName,
	})
}

type restoreDrillPolicyInput struct {
	IntervalMinutes int   `json:"intervalMinutes"`
	Enabled         *bool `json:"enabled"`
}

func (s *Service) upsertRestoreDrillPolicy(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireMutation(r)
	if err != nil {
		return err
	}
	stackID, err := parsePathID(r, "id")
	if err != nil {
		return err
	}
	scheduleID, err := parseAutomationID(r, "scheduleId")
	if err != nil {
		return err
	}
	var input restoreDrillPolicyInput
	if err := httpx.DecodeJSON(r, 4096, &input); err != nil {
		return err
	}
	if input.IntervalMinutes == 0 {
		input.IntervalMinutes = 10080
	}
	if input.IntervalMinutes < 60 || input.IntervalMinutes > 525600 {
		return httpx.BadRequest("Restore drill interval must be between 60 and 525600 minutes.")
	}
	policy, err := s.repository.UpsertRestoreDrillPolicy(
		r.Context(), stackID, scheduleID, input.IntervalMinutes, boolValue(input.Enabled, true), principal.ID,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound(platformi18n.Text(r, "stack.backupNotFound"))
	}
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	s.signalAutomation()
	s.writeAudit(r.Context(), principal.ID, "docker.stack.backup.drill-policy.upsert", strconv.FormatInt(policy.ID, 10), map[string]any{
		"stackId": stackID, "scheduleId": scheduleID, "intervalMinutes": policy.IntervalMinutes, "enabled": policy.Enabled,
	})
	return httpx.OK(w, map[string]any{"ok": true, "restoreDrillPolicy": restoreDrillPolicyView(policy)})
}

func (s *Service) drillBackupRun(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireMutation(r)
	if err != nil {
		return err
	}
	stackID, err := parsePathID(r, "id")
	if err != nil {
		return err
	}
	scheduleID, err := parseAutomationID(r, "scheduleId")
	if err != nil {
		return err
	}
	runID, err := parseAutomationID(r, "runId")
	if err != nil {
		return err
	}
	_, source, ok, err := s.repository.BackupArtifact(r.Context(), stackID, scheduleID, runID)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	if !ok {
		return httpx.NotFound(platformi18n.Text(r, "stack.backupNotFound"))
	}
	targetDatabaseName := drillTargetDatabaseName(scheduleID, time.Now())
	restore, err := s.repository.TriggerRestore(r.Context(), stackID, scheduleID, source.ID, "drill", targetDatabaseName, principal.ID)
	if errors.Is(err, errRestoreAlreadyActive) {
		return httpx.Conflict("A restore or drill is already queued or running for this backup schedule.")
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound(platformi18n.Text(r, "stack.backupNotFound"))
	}
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	s.signalAutomation()
	s.signalOutbox()
	s.writeAudit(r.Context(), principal.ID, "docker.stack.backup.drill", strconv.FormatInt(restore.ID, 10), map[string]any{
		"stackId": stackID, "scheduleId": scheduleID, "backupRunId": source.ID,
		"targetDatabaseName": targetDatabaseName, "checksumSha256": source.ChecksumSHA256,
	})
	return httpx.JSON(w, http.StatusAccepted, map[string]any{
		"ok": true, "restoreRunId": restore.ID, "status": restore.Status,
		"targetDatabaseName": restore.TargetDatabaseName, "mode": restore.Mode,
	})
}

func parseAutomationID(r *http.Request, name string) (int64, error) {
	value, err := strconv.ParseInt(r.PathValue(name), 10, 64)
	if err != nil || value <= 0 {
		return 0, httpx.NotFound(platformi18n.Text(r, "stack.automationNotFound"))
	}
	return value, nil
}

func validImageRepository(value string) bool {
	if value == "" || len(value) > 500 || strings.ContainsAny(value, " \t\r\n") ||
		strings.Contains(value, "://") || strings.Contains(value, "@") || strings.HasPrefix(value, "/") || strings.HasSuffix(value, "/") {
		return false
	}
	lastSlash := strings.LastIndex(value, "/")
	if lastColon := strings.LastIndex(value, ":"); lastColon > lastSlash {
		return false
	}
	parts := strings.Split(value, "/")
	for index, part := range parts {
		if part == "" {
			return false
		}
		if index == 0 && strings.Contains(part, ":") {
			host, port, ok := strings.Cut(part, ":")
			if !ok || host == "" || port == "" {
				return false
			}
			if _, err := strconv.Atoi(port); err != nil {
				return false
			}
			part = host
		}
		for _, character := range part {
			if (character >= 'a' && character <= 'z') || (character >= 'A' && character <= 'Z') ||
				(character >= '0' && character <= '9') || character == '.' || character == '_' || character == '-' {
				continue
			}
			return false
		}
	}
	return true
}

func validateRepositoryURL(value string) error {
	if len(value) == 0 || len(value) > 2048 {
		return errors.New("invalid repository URL")
	}
	if strings.HasPrefix(value, "git@") {
		return nil
	}
	parsed, err := url.Parse(value)
	if err != nil || parsed.Host == "" || parsed.User != nil || parsed.Fragment != "" {
		return errors.New("invalid repository URL")
	}
	if parsed.Scheme != "https" && parsed.Scheme != "ssh" && parsed.Scheme != "git" {
		return errors.New("unsupported repository URL")
	}
	if parsed.Scheme == "https" && !publicGitHostname(parsed.Hostname()) {
		return errors.New("repository host is not public")
	}
	return nil
}

func publicGitHostname(host string) bool {
	host = strings.TrimSuffix(strings.ToLower(strings.TrimSpace(host)), ".")
	if host == "" || host == "localhost" || strings.HasSuffix(host, ".localhost") || strings.HasSuffix(host, ".local") {
		return false
	}
	if ip := net.ParseIP(host); ip != nil {
		return publicGitIP(ip)
	}
	return true
}

func publicGitIP(ip net.IP) bool {
	if ip == nil || !ip.IsGlobalUnicast() || ip.IsPrivate() || ip.IsLoopback() || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() || ip.IsUnspecified() {
		return false
	}
	blocked := []string{"0.0.0.0/8", "100.64.0.0/10", "192.0.0.0/24", "192.0.2.0/24", "198.18.0.0/15", "198.51.100.0/24", "203.0.113.0/24", "224.0.0.0/4", "240.0.0.0/4", "2001:db8::/32", "fc00::/7", "fe80::/10"}
	for _, value := range blocked {
		_, network, _ := net.ParseCIDR(value)
		if network.Contains(ip) {
			return false
		}
	}
	return true
}

func normalizeBackupInput(input *backupScheduleInput, stackKey string) {
	input.Name = strings.TrimSpace(input.Name)
	input.Engine = strings.ToLower(strings.TrimSpace(input.Engine))
	input.ServiceName = strings.TrimSpace(input.ServiceName)
	input.NetworkName = strings.TrimSpace(input.NetworkName)
	input.DatabaseName = strings.TrimSpace(input.DatabaseName)
	input.DatabaseUser = strings.TrimSpace(input.DatabaseUser)
	input.PasswordSecretName = strings.TrimSpace(input.PasswordSecretName)
	input.DatabaseHost = strings.TrimSpace(input.DatabaseHost)
	input.DestinationType = strings.ToLower(strings.TrimSpace(input.DestinationType))
	if input.NetworkName == "" {
		input.NetworkName = stackKey + "_default"
	}
	if input.DatabaseHost == "" {
		input.DatabaseHost = input.ServiceName
	}
	if input.IntervalMinutes == 0 {
		input.IntervalMinutes = 1440
	}
	if input.RetentionCount == 0 {
		input.RetentionCount = 7
	}
	if input.DatabasePort == 0 {
		switch input.Engine {
		case "postgres":
			input.DatabasePort = 5432
		case "mysql", "mariadb":
			input.DatabasePort = 3306
		case "mongodb":
			input.DatabasePort = 27017
		}
	}
	if input.DestinationType == "" {
		input.DestinationType = "local"
	}
}

func validateBackupInput(input backupScheduleInput, stack Stack) error {
	if !automationNamePattern.MatchString(input.Name) || !resourceNamePattern.MatchString(input.ServiceName) ||
		!resourceNamePattern.MatchString(input.NetworkName) || !resourceNamePattern.MatchString(input.DatabaseName) ||
		!resourceNamePattern.MatchString(input.DatabaseUser) || !secretNamePattern.MatchString(input.PasswordSecretName) ||
		!resourceNamePattern.MatchString(input.DatabaseHost) || input.DatabasePort < 1 || input.DatabasePort > 65535 ||
		input.IntervalMinutes < 5 || input.IntervalMinutes > 525600 || input.RetentionCount < 1 || input.RetentionCount > 365 {
		return errors.New("invalid backup configuration")
	}
	if input.Engine != "postgres" && input.Engine != "mysql" && input.Engine != "mariadb" && input.Engine != "mongodb" {
		return errors.New("unsupported backup engine")
	}
	if _, exists := stack.Secrets[input.PasswordSecretName]; !exists {
		return errors.New("password secret does not exist")
	}
	if input.DestinationType == "s3" {
		if input.StorageProfileID == 0 && (validateAutomationURL(input.Destination.Endpoint, true) != nil || input.Destination.Bucket == "" ||
			input.Destination.Region == "" || input.Destination.AccessKey == "" || input.Destination.SecretKey == "") {
			return errors.New("invalid S3 destination")
		}
	} else if input.DestinationType != "local" {
		return errors.New("unsupported destination")
	}
	return nil
}

func gitSourceView(item GitSource) map[string]any {
	return map[string]any{
		"stackId": item.StackID, "gitProfileId": item.GitProfileID, "registryProfileId": item.RegistryProfileID,
		"repositoryUrl": item.RepositoryURL, "branch": item.Branch,
		"composePath": item.ComposePath, "enabled": item.Enabled,
		"buildEnabled": item.BuildEnabled, "dockerfilePath": item.DockerfilePath,
		"buildContext": item.BuildContext, "buildService": item.BuildService, "imageRepository": item.ImageRepository,
		"registryUsername": item.RegistryUsername,
		"registryPassword": func() string {
			if len(item.RegistryPasswordCipher) > 0 {
				return keepAutomationSecret
			}
			return ""
		}(),
		"lastRevision": item.LastRevision,
		"lastAuthor":   item.LastAuthor, "lastMessage": item.LastMessage,
		"lastReceivedAt": item.LastReceivedAt, "createdAt": item.CreatedAt, "updatedAt": item.UpdatedAt,
	}
}

func webhookSubscriptionView(item WebhookSubscription) map[string]any {
	return map[string]any{
		"id": item.ID, "projectId": item.ProjectID, "stackId": item.StackID, "apiVersion": item.APIVersion,
		"name": item.Name, "targetUrl": item.TargetURL,
		"secret": keepAutomationSecret, "eventPatterns": item.EventPatterns, "enabled": item.Enabled,
		"createdAt": item.CreatedAt, "updatedAt": item.UpdatedAt,
	}
}

func webhookSubscriptionViews(items []WebhookSubscription) []map[string]any {
	output := make([]map[string]any, 0, len(items))
	for _, item := range items {
		output = append(output, webhookSubscriptionView(item))
	}
	return output
}

func webhookDeliveryViews(items []WebhookDelivery) []map[string]any {
	output := make([]map[string]any, 0, len(items))
	for _, item := range items {
		output = append(output, map[string]any{
			"id": item.ID, "subscriptionId": item.SubscriptionID, "subscription": item.Subscription,
			"eventType": item.EventType, "status": item.Status, "attempts": item.Attempts,
			"responseStatus": item.ResponseStatus, "responseBody": item.ResponseBody,
			"lastError": item.LastError, "createdAt": item.CreatedAt, "deliveredAt": item.DeliveredAt,
		})
	}
	return output
}

func healthPolicyView(item HealthPolicy) map[string]any {
	return map[string]any{
		"stackId": item.StackID, "mode": item.Mode, "serviceName": item.ServiceName,
		"endpointUrl": item.EndpointURL, "intervalSeconds": item.IntervalSeconds,
		"timeoutSeconds": item.TimeoutSeconds, "failureThreshold": item.FailureThreshold,
		"recoveryThreshold": item.RecoveryThreshold, "enabled": item.Enabled,
		"consecutiveFailures": item.ConsecutiveFailures, "consecutiveSuccesses": item.ConsecutiveSuccesses,
		"lastStatus": item.LastStatus, "lastError": item.LastError,
		"lastCheckedAt": item.LastCheckedAt, "nextCheckAt": item.NextCheckAt,
	}
}

func healthIncidentViews(items []HealthIncident) []map[string]any {
	output := make([]map[string]any, 0, len(items))
	for _, item := range items {
		output = append(output, map[string]any{
			"id": item.ID, "stackId": item.StackID, "status": item.Status, "cause": item.Cause,
			"openedAt": item.OpenedAt, "resolvedAt": item.ResolvedAt, "lastObservedAt": item.LastObservedAt,
		})
	}
	return output
}

func (s *Service) backupScheduleView(item BackupSchedule) map[string]any {
	destination := BackupDestination{}
	if data, err := s.box.Decrypt(item.DestinationCipher); err == nil {
		_ = json.Unmarshal(data, &destination)
	}
	if destination.AccessKey != "" {
		destination.AccessKey = maskCredential(destination.AccessKey)
	}
	if destination.SecretKey != "" {
		destination.SecretKey = keepAutomationSecret
	}
	return map[string]any{
		"id": item.ID, "stackId": item.StackID, "storageProfileId": item.StorageProfileID,
		"name": item.Name, "engine": item.Engine,
		"serviceName": item.ServiceName, "networkName": item.NetworkName,
		"databaseName": item.DatabaseName, "databaseUser": item.DatabaseUser,
		"passwordSecretName": item.PasswordSecretName, "databaseHost": item.DatabaseHost,
		"databasePort": item.DatabasePort, "intervalMinutes": item.IntervalMinutes,
		"retentionCount": item.RetentionCount, "destinationType": item.DestinationType,
		"destination": destination, "enabled": item.Enabled,
		"nextRunAt": item.NextRunAt, "lastRunAt": item.LastRunAt,
	}
}

func restoreDrillPolicyView(item RestoreDrillPolicy) map[string]any {
	return map[string]any{
		"id": item.ID, "scheduleId": item.ScheduleID, "stackId": item.StackID,
		"intervalMinutes": item.IntervalMinutes, "enabled": item.Enabled,
		"nextRunAt": item.NextRunAt, "lastRunAt": item.LastRunAt,
		"createdAt": item.CreatedAt, "updatedAt": item.UpdatedAt,
	}
}

func restoreDrillPolicyViews(items []RestoreDrillPolicy) []map[string]any {
	output := make([]map[string]any, 0, len(items))
	for _, item := range items {
		output = append(output, restoreDrillPolicyView(item))
	}
	return output
}

func restoreRunViews(items []RestoreRun) []map[string]any {
	output := make([]map[string]any, 0, len(items))
	for _, item := range items {
		output = append(output, map[string]any{
			"id": item.ID, "backupRunId": item.BackupRunID, "scheduleId": item.ScheduleID,
			"stackId": item.StackID, "mode": item.Mode, "targetDatabaseName": item.TargetDatabaseName,
			"status": item.Status, "expectedChecksumSha256": item.ExpectedChecksumSHA256,
			"actualChecksumSha256": item.ActualChecksumSHA256, "output": item.Output,
			"errorMessage": item.ErrorMessage, "requestedBy": item.RequestedBy,
			"startedAt": item.StartedAt, "finishedAt": item.FinishedAt,
		})
	}
	return output
}

func backupRunViews(items []BackupRun) []map[string]any {
	output := make([]map[string]any, 0, len(items))
	for _, item := range items {
		output = append(output, map[string]any{
			"id": item.ID, "scheduleId": item.ScheduleID, "stackId": item.StackID,
			"status": item.Status, "objectKey": item.ObjectKey, "sizeBytes": item.SizeBytes,
			"checksumSha256": item.ChecksumSHA256, "output": item.Output,
			"errorMessage": item.ErrorMessage, "startedAt": item.StartedAt, "finishedAt": item.FinishedAt,
		})
	}
	return output
}

func maskCredential(value string) string {
	if len(value) <= 6 {
		return "***"
	}
	return value[:3] + "…" + value[len(value)-3:]
}

func firstNonEmpty(values ...string) string {
	for _, value := range values {
		if value = strings.TrimSpace(value); value != "" {
			return value
		}
	}
	return ""
}

func truncateRunes(value string, maximum int) string {
	characters := []rune(strings.TrimSpace(value))
	if len(characters) > maximum {
		characters = characters[:maximum]
	}
	return string(characters)
}

var _ = hmac.Equal
var _ access.Principal

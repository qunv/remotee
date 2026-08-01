package stacks

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"sync"

	"github.com/qunv/remotee/internal/access"
	"github.com/qunv/remotee/internal/platform/config"
	platformcrypto "github.com/qunv/remotee/internal/platform/crypto"
	"github.com/qunv/remotee/internal/platform/httpx"
	platformi18n "github.com/qunv/remotee/internal/platform/i18n"
)

type Auditor interface {
	Write(context.Context, int64, string, string, any)
}

type Service struct {
	repository *Repository
	compose    *ComposeManager
	targets    *TargetManager
	engine     Engine
	audit      Auditor
	logger     *slog.Logger
	box        *platformcrypto.Box
	httpClient *http.Client
	readOnly   bool
	edgeMu     sync.Mutex
	lifecycle  deploymentLifecycle
}

func NewService(repository *Repository, compose *ComposeManager, engine Engine, audit Auditor, cfg config.DockerConfig, logger *slog.Logger) (*Service, error) {
	box, err := platformcrypto.NewBox(cfg.StackSecretKey)
	if err != nil {
		return nil, fmt.Errorf("initialize stack automation encryption: %w", err)
	}
	serviceLogger := serviceLogger(logger)
	return &Service{
		repository: repository, compose: compose, targets: NewTargetManager(repository, compose, box, serviceLogger),
		engine: engine, audit: audit, logger: serviceLogger, box: box, httpClient: newAutomationHTTPClient(),
		readOnly: cfg.ReadOnly, lifecycle: newDeploymentLifecycle(),
	}, nil
}

func (s *Service) Register(mux *http.ServeMux, authorize func(httpx.Handler, bool) http.Handler) {
	s.registerExternalAPI(mux, authorize)
	s.registerMCP(mux, authorize)
	mux.Handle("GET /api/docker/scale", authorize(s.scaleDetail, false))
	mux.Handle("POST /api/docker/projects", authorize(s.createProject, false))
	mux.Handle("POST /api/docker/projects/{projectId}/environments", authorize(s.createEnvironment, false))
	mux.Handle("GET /api/docker/projects/{projectId}/members", authorize(s.projectMembers, false))
	mux.Handle("PUT /api/docker/projects/{projectId}/members", authorize(s.upsertProjectMember, false))
	mux.Handle("DELETE /api/docker/projects/{projectId}/members/{userId}", authorize(s.deleteProjectMember, false))
	mux.Handle("POST /api/docker/servers", authorize(s.createServer, false))
	mux.Handle("PUT /api/docker/servers/{serverId}", authorize(s.updateServer, false))
	mux.Handle("DELETE /api/docker/servers/{serverId}", authorize(s.deleteServer, false))
	mux.Handle("GET /api/docker/catalog", authorize(s.catalogList, false))
	mux.Handle("POST /api/docker/catalog/{template}/install", authorize(s.catalogInstall, false))
	mux.Handle("POST /api/docker/stacks/{id}/catalog/{template}/upgrade", authorize(s.catalogUpgrade, false))
	mux.Handle("GET /api/docker/stacks", authorize(s.list, false))
	mux.Handle("POST /api/docker/stacks", authorize(s.create, false))
	mux.Handle("POST /api/docker/stacks/import", authorize(s.importStack, false))
	mux.Handle("GET /api/docker/stacks/{id}", authorize(s.detail, false))
	mux.Handle("GET /api/docker/stacks/{id}/deployments", authorize(s.deployments, false))
	mux.Handle("POST /api/docker/stacks/{id}/deployments/{deploymentId}/cancel", authorize(s.cancelDeployment, false))
	mux.Handle("POST /api/docker/stacks/{id}/deployments/{deploymentId}/retry", authorize(s.retryDeployment, false))
	mux.Handle("GET /api/docker/stacks/{id}/automation", authorize(s.automationDetail, false))
	mux.Handle("PUT /api/docker/stacks/{id}/automation/source", authorize(s.upsertGitSource, false))
	mux.Handle("DELETE /api/docker/stacks/{id}/automation/source", authorize(s.deleteGitSource, false))
	mux.Handle("POST /api/docker/stacks/{id}/automation/webhooks", authorize(s.createWebhookSubscription, false))
	mux.Handle("PUT /api/docker/stacks/{id}/automation/webhooks/{subscriptionId}", authorize(s.updateWebhookSubscription, false))
	mux.Handle("DELETE /api/docker/stacks/{id}/automation/webhooks/{subscriptionId}", authorize(s.deleteWebhookSubscription, false))
	mux.Handle("POST /api/docker/stacks/{id}/automation/notifications", authorize(s.createNotificationRoute, false))
	mux.Handle("PUT /api/docker/stacks/{id}/automation/notifications/{routeId}", authorize(s.updateNotificationRoute, false))
	mux.Handle("DELETE /api/docker/stacks/{id}/automation/notifications/{routeId}", authorize(s.deleteNotificationRoute, false))
	mux.Handle("POST /api/docker/stacks/{id}/automation/notifications/{routeId}/test", authorize(s.testNotificationRoute, false))
	mux.Handle("POST /api/docker/stacks/{id}/automation/notifications/deliveries/{deliveryId}/retry", authorize(s.retryNotificationDelivery, false))
	mux.Handle("PUT /api/docker/stacks/{id}/automation/health", authorize(s.upsertHealthPolicy, false))
	mux.Handle("POST /api/docker/stacks/{id}/automation/backups", authorize(s.createBackupSchedule, false))
	mux.Handle("PUT /api/docker/stacks/{id}/automation/backups/{scheduleId}", authorize(s.updateBackupSchedule, false))
	mux.Handle("DELETE /api/docker/stacks/{id}/automation/backups/{scheduleId}", authorize(s.deleteBackupSchedule, false))
	mux.Handle("POST /api/docker/stacks/{id}/automation/backups/{scheduleId}/run", authorize(s.runBackupNow, false))
	mux.Handle("POST /api/docker/stacks/{id}/automation/backups/{scheduleId}/runs/{runId}/restore", authorize(s.restoreBackupRun, false))
	mux.Handle("POST /api/docker/stacks/{id}/automation/backups/{scheduleId}/runs/{runId}/drill", authorize(s.drillBackupRun, false))
	mux.Handle("PUT /api/docker/stacks/{id}/automation/backups/{scheduleId}/drill-policy", authorize(s.upsertRestoreDrillPolicy, false))
	mux.Handle("POST /api/docker/stacks/{id}/terminal-capabilities", authorize(s.createTerminalCapability, false))
	mux.Handle("GET /api/docker/terminal/{token}", http.HandlerFunc(s.terminalWebSocket))
	mux.Handle("GET /api/docker/stacks/{id}/previews", authorize(s.previewDetail, false))
	mux.Handle("PUT /api/docker/stacks/{id}/previews/policy", authorize(s.upsertPreviewPolicy, false))
	mux.Handle("POST /api/hooks/previews/{hookToken}", httpx.Adapt(s.previewWebhook))
	mux.Handle("GET /api/docker/stacks/{id}/developer", authorize(s.developerDetail, false))
	mux.Handle("POST /api/docker/stacks/{id}/developer/tasks", authorize(s.createScheduledTask, false))
	mux.Handle("PUT /api/docker/stacks/{id}/developer/tasks/{taskId}", authorize(s.updateScheduledTask, false))
	mux.Handle("DELETE /api/docker/stacks/{id}/developer/tasks/{taskId}", authorize(s.deleteScheduledTask, false))
	mux.Handle("POST /api/docker/stacks/{id}/developer/tasks/{taskId}/run", authorize(s.runScheduledTaskNow, false))
	mux.Handle("POST /api/docker/stacks/{id}/developer/task-runs/{runId}/cancel", authorize(s.cancelScheduledTaskRun, false))
	mux.Handle("POST /api/docker/stacks/{id}/developer/builds", authorize(s.triggerSourceBuild, false))
	mux.Handle("POST /api/docker/stacks/{id}/developer/routes", authorize(s.createStackRoute, false))
	mux.Handle("PUT /api/docker/stacks/{id}/developer/routes/{routeId}", authorize(s.updateStackRoute, false))
	mux.Handle("DELETE /api/docker/stacks/{id}/developer/routes/{routeId}", authorize(s.deleteStackRoute, false))
	mux.Handle("POST /api/docker/edge/preview", authorize(s.previewEdgeProxy, false))
	mux.Handle("POST /api/docker/edge/apply", authorize(s.applyEdgeProxy, false))
	mux.Handle("POST /api/hooks/stacks/{hookToken}", httpx.Adapt(s.gitWebhook))
	mux.Handle("PUT /api/docker/stacks/{id}", authorize(s.update, false))
	mux.Handle("DELETE /api/docker/stacks/{id}", authorize(s.delete, false))
	mux.Handle("POST /api/docker/stacks/{id}/actions/{action}", authorize(s.action, false))
	mux.Handle("GET /api/docker/stacks/{id}/logs", authorize(s.logs, false))
	mux.Handle("POST /api/docker/stacks/{id}/versions/{versionId}/rollback", authorize(s.rollback, false))
}

func (s *Service) requireStackRead(r *http.Request, stackID int64) (access.Principal, ResourceScope, error) {
	principal, _ := access.PrincipalFrom(r.Context())
	scope, ok, err := s.repository.ScopeForStack(r.Context(), stackID, principal.ID, principal.Role == access.RoleAdmin)
	if err != nil {
		return access.Principal{}, ResourceScope{}, databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	if !ok || !principal.AllowsResource(stackID, scope.ProjectID, access.RoleViewer) {
		return access.Principal{}, ResourceScope{}, notFoundStack(r)
	}
	return principal, scope, nil
}

func (s *Service) requireWritable(r *http.Request) (access.Principal, error) {
	principal, _ := access.PrincipalFrom(r.Context())
	if s.readOnly || s.engine.ReadOnly() {
		return access.Principal{}, httpx.Forbidden(platformi18n.Text(r, "docker.readOnly"))
	}
	if !principal.Role.OperateDocker() {
		return access.Principal{}, httpx.Forbidden(platformi18n.Text(r, "stack.roleDenied"))
	}
	return principal, nil
}

func (s *Service) requireMutation(r *http.Request) (access.Principal, error) {
	principal, _ := access.PrincipalFrom(r.Context())
	if s.readOnly || s.engine.ReadOnly() {
		return access.Principal{}, httpx.Forbidden(platformi18n.Text(r, "docker.readOnly"))
	}
	if stackValue := strings.TrimSpace(r.PathValue("id")); stackValue != "" {
		stackID, err := strconv.ParseInt(stackValue, 10, 64)
		if err != nil || stackID <= 0 {
			return access.Principal{}, notFoundStack(r)
		}
		scope, ok, err := s.repository.ScopeForStack(r.Context(), stackID, principal.ID, principal.Role == access.RoleAdmin)
		if err != nil {
			return access.Principal{}, databaseError(platformi18n.Text(r, "stack.readFailed"), err)
		}
		if !ok || !scope.Role.OperateDocker() || !principal.AllowsResource(stackID, scope.ProjectID, access.RoleOperator) {
			return access.Principal{}, httpx.Forbidden(platformi18n.Text(r, "stack.roleDenied"))
		}
		return principal, nil
	}
	if !principal.Role.OperateDocker() {
		return access.Principal{}, httpx.Forbidden(platformi18n.Text(r, "stack.roleDenied"))
	}
	return principal, nil
}

func parsePathID(r *http.Request, name string) (int64, error) {
	value, err := strconv.ParseInt(r.PathValue(name), 10, 64)
	if err != nil || value <= 0 {
		return 0, httpx.NotFound(platformi18n.Text(r, "stack.notFound"))
	}
	return value, nil
}

func validatePayload(r *http.Request, input stackPayloadInput, creating bool) (StackPayload, bool, error) {
	if input.Name == nil || input.ComposeYAML == nil || *input.Name == "" || len(*input.Name) > 100 ||
		*input.ComposeYAML == "" || len(*input.ComposeYAML) > 1<<20 {
		return StackPayload{}, false, httpx.BadRequest(platformi18n.Text(r, "stack.invalidPayload"))
	}
	key := ""
	if creating {
		if input.Key == nil || !validStackKey(*input.Key) {
			return StackPayload{}, false, httpx.BadRequest(platformi18n.Text(r, "stack.invalidPayload"))
		}
		key = *input.Key
	}
	description := valueOrEmpty(input.Description)
	note := valueOrEmpty(input.Note)
	if len(description) > 2000 || len(note) > 200 {
		return StackPayload{}, false, httpx.BadRequest(platformi18n.Text(r, "stack.invalidPayload"))
	}
	environment := input.Environment
	if environment == nil {
		environment = map[string]string{}
	}
	secrets := input.Secrets
	if secrets == nil {
		secrets = map[string]string{}
	}
	if err := validateStringMap(r, "environment", environment, 300, 16384); err != nil {
		return StackPayload{}, false, err
	}
	if err := validateStringMap(r, "secrets", secrets, 100, 65536); err != nil {
		return StackPayload{}, false, err
	}
	deploy := creating
	if input.Deploy != nil {
		deploy = *input.Deploy
	}
	return StackPayload{ProjectID: input.ProjectID, EnvironmentID: input.EnvironmentID, ServerID: input.ServerID,
		Key: key, Name: *input.Name, Description: description, ComposeYAML: *input.ComposeYAML,
		Environment: environment, Secrets: secrets, Note: note, Deploy: &deploy}, deploy, nil
}

type stackPayloadInput struct {
	ProjectID     int64             `json:"projectId"`
	EnvironmentID int64             `json:"environmentId"`
	ServerID      int64             `json:"serverId"`
	Key           *string           `json:"key"`
	Name          *string           `json:"name"`
	Description   *string           `json:"description"`
	ComposeYAML   *string           `json:"composeYaml"`
	Environment   map[string]string `json:"environment"`
	Secrets       map[string]string `json:"secrets"`
	Note          *string           `json:"note"`
	Deploy        *bool             `json:"deploy"`
}

func validateStringMap(r *http.Request, name string, values map[string]string, maximumItems, maximumValueBytes int) error {
	if len(values) > maximumItems {
		return httpx.BadRequest(platformi18n.Text(r, "stack.invalidPayload"))
	}
	for _, value := range values {
		if len(value) > maximumValueBytes {
			return httpx.BadRequest(platformi18n.Text(r, "stack.invalidPayload"))
		}
	}
	return nil
}

func valueOrEmpty(value *string) string {
	if value == nil {
		return ""
	}
	return *value
}

func mergeSecrets(submitted, existing map[string]string) map[string]string {
	output := map[string]string{}
	for name, value := range submitted {
		switch {
		case value == keepSecretMarker || value == legacyKeepSecretMarker:
			if current, ok := existing[name]; ok {
				output[name] = current
			}
		default:
			output[name] = value
		}
	}
	return output
}

func maskedSecrets(secrets map[string]string) (map[string]string, []string) {
	masked := make(map[string]string, len(secrets))
	names := make([]string, 0, len(secrets))
	for name := range secrets {
		masked[name] = keepSecretMarker
		names = append(names, name)
	}
	sort.Strings(names)
	return masked, names
}

func (s *Service) writeAudit(ctx context.Context, actorID int64, action, target string, details any) {
	if s.audit == nil {
		return
	}
	if strings.HasPrefix(action, "docker.stack.") {
		values, _ := details.(map[string]any)
		if values == nil {
			values = map[string]any{}
		}
		stackID := int64Value(values["stackId"])
		if stackID == 0 {
			stackID, _ = strconv.ParseInt(target, 10, 64)
			if stackID > 0 {
				values["stackId"] = stackID
			}
		}
		if stackID > 0 && int64Value(values["projectId"]) == 0 {
			if stack, ok, err := s.repository.Find(ctx, stackID); err == nil && ok {
				for key, value := range stackAuditDetails(stack) {
					if _, exists := values[key]; !exists {
						values[key] = value
					}
				}
			}
		}
		details = values
	}
	s.audit.Write(ctx, actorID, action, target, details)
}

func int64Value(value any) int64 {
	switch current := value.(type) {
	case int64:
		return current
	case int:
		return int64(current)
	case float64:
		return int64(current)
	case json.Number:
		parsed, _ := current.Int64()
		return parsed
	case string:
		parsed, _ := strconv.ParseInt(current, 10, 64)
		return parsed
	default:
		return 0
	}
}

func databaseError(message string, err error) error {
	return &httpx.Error{Status: http.StatusInternalServerError, Message: message, Cause: err}
}

func composeError(r *http.Request, status int, err error) error {
	return &httpx.Error{Status: status, Message: platformi18n.Text(r, "stack.composeFailed"), Cause: err}
}

func boolValue(value *bool, fallback bool) bool {
	if value == nil {
		return fallback
	}
	return *value
}

func notFoundStack(r *http.Request) error {
	return httpx.NotFound(platformi18n.Text(r, "stack.notFound"))
}

func parseTail(value string) int {
	if value == "" {
		return 400
	}
	parsed, err := strconv.Atoi(value)
	if err != nil {
		return 400
	}
	return parsed
}

func ensureAction(r *http.Request, value string) error {
	switch value {
	case "start", "stop", "restart", "rebuild", "pull", "redeploy", "down":
		return nil
	default:
		return httpx.BadRequest(platformi18n.Text(r, "stack.invalidAction"))
	}
}

func stackAuditDetails(stack Stack) map[string]any {
	return map[string]any{
		"stackId": stack.ID, "projectId": stack.ProjectID, "environmentId": stack.EnvironmentID,
		"serverId": stack.ServerID, "parentStackId": stack.ParentStackID, "previewKey": stack.PreviewKey,
		"version": stack.VersionNumber,
	}
}

func operationDetails(stack Stack, action string) map[string]any {
	details := stackAuditDetails(stack)
	details["action"] = action
	return details
}

func parseVersionID(r *http.Request) (int64, error) {
	value, err := strconv.ParseInt(r.PathValue("versionId"), 10, 64)
	if err != nil || value <= 0 {
		return 0, httpx.NotFound(platformi18n.Text(r, "stack.versionNotFound"))
	}
	return value, nil
}

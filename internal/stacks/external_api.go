package stacks

import (
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/qunv/remotee/internal/access"
	"github.com/qunv/remotee/internal/platform/httpx"
)

func (s *Service) registerExternalAPI(mux *http.ServeMux, authorize func(httpx.Handler, bool) http.Handler) {
	mux.Handle("GET /api/v1", authorize(s.externalInfo, false))
	mux.Handle("GET /api/v1/projects", authorize(s.externalListProjects, false))
	mux.Handle("GET /api/v1/projects/{projectKey}/stacks", authorize(s.externalListStacks, false))
	mux.Handle("GET /api/v1/projects/{projectKey}/stacks/{stackKey}", authorize(s.externalGetStack, false))
	mux.Handle("GET /api/v1/projects/{projectKey}/stacks/{stackKey}/deployments", authorize(s.externalListDeployments, false))
	mux.Handle("POST /api/v1/projects/{projectKey}/stacks/{stackKey}/deployments", authorize(s.externalCreateDeployment, false))
	mux.Handle("GET /api/v1/projects/{projectKey}/deployments/{deploymentId}", authorize(s.externalGetDeployment, false))
	mux.Handle("POST /api/v1/projects/{projectKey}/deployments/{deploymentId}/cancel", authorize(s.externalCancelDeployment, false))
	mux.Handle("POST /api/v1/projects/{projectKey}/deployments/{deploymentId}/retry", authorize(s.externalRetryDeployment, false))
	mux.Handle("GET /api/v1/projects/{projectKey}/stacks/{stackKey}/webhooks", authorize(s.externalListWebhooks, false))
	mux.Handle("POST /api/v1/projects/{projectKey}/stacks/{stackKey}/webhooks", authorize(s.externalCreateWebhook, false))
	mux.Handle("DELETE /api/v1/projects/{projectKey}/stacks/{stackKey}/webhooks/{webhookId}", authorize(s.externalDeleteWebhook, false))
	mux.Handle("GET /api/v1/projects/{projectKey}/integrations", authorize(s.externalListIntegrations, false))
	mux.Handle("POST /api/v1/projects/{projectKey}/integrations", authorize(s.externalCreateIntegration, false))
	mux.Handle("PUT /api/v1/projects/{projectKey}/integrations/{integrationId}", authorize(s.externalUpdateIntegration, false))
	mux.Handle("DELETE /api/v1/projects/{projectKey}/integrations/{integrationId}", authorize(s.externalDeleteIntegration, false))
	mux.Handle("POST /api/v1/projects/{projectKey}/integrations/{integrationId}/connection", authorize(s.externalIntegrationConnection, false))
	mux.Handle("GET /api/integrations/callback/{provider}", httpx.Adapt(s.integrationCallback))
}

func externalEnvelope(data any) map[string]any {
	return map[string]any{"apiVersion": "v1", "data": data}
}

func externalStackView(item Stack) map[string]any {
	return map[string]any{
		"id": item.ID, "key": item.Key, "name": item.Name, "description": item.Description,
		"projectId": item.ProjectID, "environmentId": item.EnvironmentID, "serverId": item.ServerID,
		"currentVersionId": item.CurrentVersionID, "deployedVersionId": item.DeployedVersionID,
		"version": item.VersionNumber, "pending": item.CurrentVersionID != item.DeployedVersionID,
		"createdAt": item.CreatedAt, "updatedAt": item.UpdatedAt,
	}
}

func externalDeploymentView(item Deployment, projectKey string) map[string]any {
	view := deploymentView(item)
	view["links"] = map[string]string{
		"self": fmt.Sprintf("/api/v1/projects/%s/deployments/%d", projectKey, item.ID),
	}
	return view
}

func (s *Service) externalProject(r *http.Request) (access.Principal, Project, error) {
	principal, _ := access.PrincipalFrom(r.Context())
	key := strings.TrimSpace(r.PathValue("projectKey"))
	if !validStackKey(key) {
		return access.Principal{}, Project{}, httpx.NotFound("Project not found.")
	}
	project, ok, err := s.repository.ProjectByKey(r.Context(), key, principal.ID, principal.Role == access.RoleAdmin)
	if err != nil {
		return access.Principal{}, Project{}, databaseError("Unable to read project.", err)
	}
	if !ok {
		return access.Principal{}, Project{}, httpx.NotFound("Project not found.")
	}
	return principal, project, nil
}

func (s *Service) externalStack(r *http.Request, required access.Role) (access.Principal, Project, Stack, error) {
	principal, project, err := s.externalProject(r)
	if err != nil {
		return access.Principal{}, Project{}, Stack{}, err
	}
	key := strings.TrimSpace(r.PathValue("stackKey"))
	if !validStackKey(key) {
		return access.Principal{}, Project{}, Stack{}, httpx.NotFound("Stack not found.")
	}
	stack, ok, err := s.repository.ProjectStackByKey(r.Context(), project.ID, key)
	if err != nil {
		return access.Principal{}, Project{}, Stack{}, databaseError("Unable to read stack.", err)
	}
	if !ok || !project.Role.Allows(required) || !principal.AllowsResource(stack.ID, project.ID, required) {
		return access.Principal{}, Project{}, Stack{}, httpx.NotFound("Stack not found.")
	}
	return principal, project, stack, nil
}

func (s *Service) externalListStacks(w http.ResponseWriter, r *http.Request) error {
	principal, project, err := s.externalProject(r)
	if err != nil {
		return err
	}
	items, err := s.repository.ProjectStacks(r.Context(), project.ID)
	if err != nil {
		return databaseError("Unable to read stacks.", err)
	}
	output := make([]map[string]any, 0, len(items))
	for _, item := range items {
		if principal.AllowsResource(item.ID, project.ID, access.RoleViewer) {
			output = append(output, externalStackView(item))
		}
	}
	return httpx.OK(w, externalEnvelope(map[string]any{"items": output, "count": len(output)}))
}

func (s *Service) externalGetStack(w http.ResponseWriter, r *http.Request) error {
	_, _, stack, err := s.externalStack(r, access.RoleViewer)
	if err != nil {
		return err
	}
	return httpx.OK(w, externalEnvelope(externalStackView(stack)))
}

func (s *Service) externalListDeployments(w http.ResponseWriter, r *http.Request) error {
	_, project, stack, err := s.externalStack(r, access.RoleViewer)
	if err != nil {
		return err
	}
	limit := parseDeploymentLimit(r.URL.Query().Get("limit"))
	items, err := s.repository.Deployments(r.Context(), stack.ID, limit)
	if err != nil {
		return databaseError("Unable to read deployments.", err)
	}
	output := make([]map[string]any, 0, len(items))
	for _, item := range items {
		output = append(output, externalDeploymentView(item, project.Key))
	}
	return httpx.OK(w, externalEnvelope(map[string]any{"items": output, "limit": limit}))
}

func externalIdempotencyKey(r *http.Request) (string, error) {
	value := strings.TrimSpace(r.Header.Get("Idempotency-Key"))
	if !idempotencyKeyPattern.MatchString(value) {
		return "", httpx.BadRequest("A valid Idempotency-Key header is required.")
	}
	return value, nil
}

func externalNamespace(principal access.Principal) string {
	if principal.APIToken && principal.TokenID > 0 {
		return "token:" + strconv.FormatInt(principal.TokenID, 10)
	}
	return "user:" + strconv.FormatInt(principal.ID, 10)
}

func (s *Service) recordExternalRequest(r *http.Request, principal access.Principal, projectID, stackID int64, key, operation string, status int, resourceType string, resourceID int64) {
	if err := s.repository.RecordExternalRequest(r.Context(), principal.TokenID, principal.ID, projectID, stackID,
		httpx.RequestID(r), key, operation, r.Method, r.URL.Path, status, resourceType, strconv.FormatInt(resourceID, 10)); err != nil {
		s.logger.Warn("record external API request", "operation", operation, "error", err)
	}
}

func (s *Service) externalCreateDeployment(w http.ResponseWriter, r *http.Request) error {
	if s.readOnly || s.engine.ReadOnly() {
		return httpx.Forbidden("Docker integration is read-only.")
	}
	principal, project, stack, err := s.externalStack(r, access.RoleOperator)
	if err != nil {
		return err
	}
	key, err := externalIdempotencyKey(r)
	if err != nil {
		return err
	}
	var input struct {
		Action string `json:"action"`
	}
	if r.ContentLength != 0 {
		if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil {
			return httpx.BadRequest("Invalid deployment request.")
		}
	}
	input.Action = strings.TrimSpace(input.Action)
	if input.Action == "" {
		input.Action = "redeploy"
	}
	if !trackedDeploymentAction(input.Action) {
		return httpx.BadRequest("Action must be start, rebuild, or redeploy.")
	}
	item, created, err := s.repository.EnqueueExternalDeployment(r.Context(), stack.ID, stack.CurrentVersionID,
		input.Action, principal.ID, externalNamespace(principal), key, httpx.RequestID(r))
	if err != nil {
		return httpx.Conflict("A deployment is already active for this stack.")
	}
	if created {
		s.signalDeployments()
		s.signalOutbox()
	}
	location := fmt.Sprintf("/api/v1/projects/%s/deployments/%d", project.Key, item.ID)
	w.Header().Set("Location", location)
	s.recordExternalRequest(r, principal, project.ID, stack.ID, key, "deployment.create", http.StatusAccepted, "deployment", item.ID)
	s.writeAudit(r.Context(), principal.ID, "api.v1.deployment.create", strconv.FormatInt(item.ID, 10), map[string]any{
		"projectId": project.ID, "stackId": stack.ID, "deploymentId": item.ID, "reused": !created,
	})
	return httpx.JSON(w, http.StatusAccepted, externalEnvelope(externalDeploymentView(item, project.Key)))
}

func (s *Service) externalDeployment(r *http.Request, required access.Role) (access.Principal, Project, Deployment, error) {
	principal, project, err := s.externalProject(r)
	if err != nil {
		return access.Principal{}, Project{}, Deployment{}, err
	}
	id, err := strconv.ParseInt(r.PathValue("deploymentId"), 10, 64)
	if err != nil || id <= 0 {
		return access.Principal{}, Project{}, Deployment{}, httpx.NotFound("Deployment not found.")
	}
	item, ok, err := s.repository.ProjectDeployment(r.Context(), project.ID, id)
	if err != nil {
		return access.Principal{}, Project{}, Deployment{}, databaseError("Unable to read deployment.", err)
	}
	if !ok || !project.Role.Allows(required) || !principal.AllowsResource(item.StackID, project.ID, required) {
		return access.Principal{}, Project{}, Deployment{}, httpx.NotFound("Deployment not found.")
	}
	return principal, project, item, nil
}

func (s *Service) externalGetDeployment(w http.ResponseWriter, r *http.Request) error {
	_, project, item, err := s.externalDeployment(r, access.RoleViewer)
	if err != nil {
		return err
	}
	return httpx.OK(w, externalEnvelope(externalDeploymentView(item, project.Key)))
}

func (s *Service) externalCancelDeployment(w http.ResponseWriter, r *http.Request) error {
	if s.readOnly || s.engine.ReadOnly() {
		return httpx.Forbidden("Docker integration is read-only.")
	}
	principal, project, previous, err := s.externalDeployment(r, access.RoleOperator)
	if err != nil {
		return err
	}
	key, err := externalIdempotencyKey(r)
	if err != nil {
		return err
	}
	item, mode, err := s.repository.RequestDeploymentCancel(r.Context(), previous.StackID, previous.ID)
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound("Deployment not found.")
	}
	if err != nil {
		return databaseError("Unable to cancel deployment.", err)
	}
	if mode == "requested" {
		s.cancelActiveDeployment(item.ID)
	}
	if current, ok, readErr := s.repository.ProjectDeployment(r.Context(), project.ID, item.ID); readErr == nil && ok {
		item = current
	}
	s.signalOutbox()
	s.recordExternalRequest(r, principal, project.ID, item.StackID, key, "deployment.cancel", http.StatusOK, "deployment", item.ID)
	return httpx.OK(w, externalEnvelope(externalDeploymentView(item, project.Key)))
}

func (s *Service) externalRetryDeployment(w http.ResponseWriter, r *http.Request) error {
	if s.readOnly || s.engine.ReadOnly() {
		return httpx.Forbidden("Docker integration is read-only.")
	}
	principal, project, previous, err := s.externalDeployment(r, access.RoleOperator)
	if err != nil {
		return err
	}
	key, err := externalIdempotencyKey(r)
	if err != nil {
		return err
	}
	item, created, err := s.repository.RetryExternalDeployment(r.Context(), project.ID, previous.ID, principal.ID,
		externalNamespace(principal), key, httpx.RequestID(r))
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound("Deployment not found.")
	}
	if err != nil {
		return httpx.Conflict(err.Error())
	}
	if created {
		s.signalDeployments()
		s.signalOutbox()
	}
	location := fmt.Sprintf("/api/v1/projects/%s/deployments/%d", project.Key, item.ID)
	w.Header().Set("Location", location)
	s.recordExternalRequest(r, principal, project.ID, item.StackID, key, "deployment.retry", http.StatusAccepted, "deployment", item.ID)
	return httpx.JSON(w, http.StatusAccepted, externalEnvelope(externalDeploymentView(item, project.Key)))
}

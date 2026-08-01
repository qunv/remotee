package stacks

import (
	"errors"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/qunv/remotee/internal/access"
	"github.com/qunv/remotee/internal/platform/httpx"
	platformi18n "github.com/qunv/remotee/internal/platform/i18n"
)

var scaleKeyPattern = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{1,62}$`)

func (s *Service) scaleDetail(w http.ResponseWriter, r *http.Request) error {
	principal, _ := access.PrincipalFrom(r.Context())
	globalAdmin := principal.Role == access.RoleAdmin
	projects, err := s.repository.Projects(r.Context(), principal.ID, globalAdmin)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	environments := make([]map[string]any, 0)
	for _, project := range projects {
		items, err := s.repository.Environments(r.Context(), project.ID, principal.ID, globalAdmin)
		if err != nil {
			return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
		}
		for _, item := range items {
			environments = append(environments, environmentView(item))
		}
	}
	servers, err := s.repository.Servers(r.Context())
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	serverViews := make([]map[string]any, 0, len(servers))
	for _, item := range servers {
		if item.Enabled || globalAdmin {
			serverViews = append(serverViews, serverView(item, globalAdmin))
		}
	}
	projectViews := make([]map[string]any, 0, len(projects))
	for _, item := range projects {
		projectViews = append(projectViews, projectView(item))
	}
	return httpx.OK(w, map[string]any{
		"projects": projectViews, "environments": environments, "servers": serverViews,
		"canManageServers": globalAdmin, "canCreateProject": globalAdmin,
	})
}

type projectInput struct {
	Key             string `json:"key"`
	Name            string `json:"name"`
	Description     string `json:"description"`
	MaxEnvironments int    `json:"maxEnvironments"`
	MaxResources    int    `json:"maxResources"`
	MaxPreviews     int    `json:"maxPreviews"`
}

func (s *Service) createProject(w http.ResponseWriter, r *http.Request) error {
	principal, _ := access.PrincipalFrom(r.Context())
	if principal.Role != access.RoleAdmin {
		return httpx.Forbidden(platformi18n.Text(r, "stack.projectAdminOnly"))
	}
	var input projectInput
	if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil {
		return err
	}
	input.Key = strings.ToLower(strings.TrimSpace(input.Key))
	input.Name = strings.TrimSpace(input.Name)
	input.Description = strings.TrimSpace(input.Description)
	if input.MaxEnvironments == 0 {
		input.MaxEnvironments = 20
	}
	if input.MaxResources == 0 {
		input.MaxResources = 100
	}
	if input.MaxPreviews == 0 {
		input.MaxPreviews = 10
	}
	if !scaleKeyPattern.MatchString(input.Key) || len(input.Name) < 2 || len(input.Name) > 100 ||
		len(input.Description) > 2000 || input.MaxEnvironments < 1 || input.MaxEnvironments > 1000 ||
		input.MaxResources < 1 || input.MaxResources > 10000 || input.MaxPreviews < 0 || input.MaxPreviews > 1000 {
		return httpx.BadRequest(platformi18n.Text(r, "stack.invalidScaleConfig"))
	}
	item, err := s.repository.CreateProject(r.Context(), Project{
		Key: input.Key, Name: input.Name, Description: input.Description,
		MaxEnvironments: input.MaxEnvironments, MaxResources: input.MaxResources, MaxPreviews: input.MaxPreviews,
	}, principal.ID)
	if isUniqueViolation(err) {
		return httpx.Conflict(platformi18n.Text(r, "stack.projectDuplicate"))
	}
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	s.writeAudit(r.Context(), principal.ID, "docker.project.create", item.Key, map[string]any{"projectId": item.ID})
	return httpx.JSON(w, http.StatusCreated, map[string]any{"ok": true, "project": projectView(item)})
}

type environmentInput struct {
	Key          string `json:"key"`
	Name         string `json:"name"`
	Kind         string `json:"kind"`
	NamingPrefix string `json:"namingPrefix"`
	MaxResources int    `json:"maxResources"`
}

func (s *Service) createEnvironment(w http.ResponseWriter, r *http.Request) error {
	principal, _ := access.PrincipalFrom(r.Context())
	projectID, err := parseScaleID(r, "projectId")
	if err != nil {
		return err
	}
	role, ok, err := s.repository.ProjectRole(r.Context(), projectID, principal.ID, principal.Role == access.RoleAdmin)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	if !ok || role != access.RoleAdmin {
		return httpx.Forbidden(platformi18n.Text(r, "stack.projectAdminOnly"))
	}
	var input environmentInput
	if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil {
		return err
	}
	input.Key = strings.ToLower(strings.TrimSpace(input.Key))
	input.Name = strings.TrimSpace(input.Name)
	input.Kind = strings.ToLower(strings.TrimSpace(input.Kind))
	input.NamingPrefix = strings.ToLower(strings.TrimSpace(input.NamingPrefix))
	if input.Kind == "" {
		input.Kind = "custom"
	}
	if input.MaxResources == 0 {
		input.MaxResources = 50
	}
	if !scaleKeyPattern.MatchString(input.Key) || len(input.Name) < 2 || len(input.Name) > 100 ||
		(input.Kind != "production" && input.Kind != "staging" && input.Kind != "custom") ||
		(input.NamingPrefix != "" && (!scaleKeyPattern.MatchString(input.NamingPrefix) || len(input.NamingPrefix) > 40)) ||
		input.MaxResources < 1 || input.MaxResources > 10000 {
		return httpx.BadRequest(platformi18n.Text(r, "stack.invalidScaleConfig"))
	}
	item, err := s.repository.CreateEnvironment(r.Context(), Environment{
		ProjectID: projectID, Key: input.Key, Name: input.Name, Kind: input.Kind,
		NamingPrefix: input.NamingPrefix, MaxResources: input.MaxResources,
	}, principal.ID)
	if isUniqueViolation(err) {
		return httpx.Conflict(platformi18n.Text(r, "stack.environmentDuplicate"))
	}
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	s.writeAudit(r.Context(), principal.ID, "docker.environment.create", item.Key, map[string]any{"projectId": projectID, "environmentId": item.ID})
	return httpx.JSON(w, http.StatusCreated, map[string]any{"ok": true, "environment": environmentView(item)})
}

func (s *Service) projectMembers(w http.ResponseWriter, r *http.Request) error {
	principal, _ := access.PrincipalFrom(r.Context())
	projectID, err := parseScaleID(r, "projectId")
	if err != nil {
		return err
	}
	role, ok, err := s.repository.ProjectRole(r.Context(), projectID, principal.ID, principal.Role == access.RoleAdmin)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	if !ok || role != access.RoleAdmin {
		return httpx.Forbidden(platformi18n.Text(r, "stack.projectAdminOnly"))
	}
	items, err := s.repository.ProjectMembers(r.Context(), projectID)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	views := make([]map[string]any, 0, len(items))
	for _, item := range items {
		views = append(views, projectMemberView(item))
	}
	return httpx.OK(w, map[string]any{"items": views})
}

type memberInput struct {
	UserID int64  `json:"userId"`
	Role   string `json:"role"`
}

func (s *Service) upsertProjectMember(w http.ResponseWriter, r *http.Request) error {
	principal, _ := access.PrincipalFrom(r.Context())
	projectID, err := parseScaleID(r, "projectId")
	if err != nil {
		return err
	}
	current, ok, err := s.repository.ProjectRole(r.Context(), projectID, principal.ID, principal.Role == access.RoleAdmin)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	if !ok || current != access.RoleAdmin {
		return httpx.Forbidden(platformi18n.Text(r, "stack.projectAdminOnly"))
	}
	var input memberInput
	if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil {
		return err
	}
	role, valid := access.ParseRole(strings.ToLower(strings.TrimSpace(input.Role)))
	if !valid || input.UserID <= 0 {
		return httpx.BadRequest(platformi18n.Text(r, "stack.invalidScaleConfig"))
	}
	if err := s.repository.UpsertProjectMember(r.Context(), projectID, input.UserID, role, principal.ID); err != nil {
		if errors.Is(err, errProjectNeedsAdmin) {
			return httpx.Conflict(platformi18n.Text(r, "stack.projectNeedsAdmin"))
		}
		var postgresError *pgconn.PgError
		if errors.As(err, &postgresError) && postgresError.Code == "23503" {
			return httpx.NotFound(platformi18n.Text(r, "stack.memberNotFound"))
		}
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	s.writeAudit(r.Context(), principal.ID, "docker.project.member.upsert", strconv.FormatInt(input.UserID, 10), map[string]any{"projectId": projectID, "role": role})
	return httpx.OK(w, map[string]any{"ok": true})
}

func (s *Service) deleteProjectMember(w http.ResponseWriter, r *http.Request) error {
	principal, _ := access.PrincipalFrom(r.Context())
	projectID, err := parseScaleID(r, "projectId")
	if err != nil {
		return err
	}
	userID, err := parseScaleID(r, "userId")
	if err != nil {
		return err
	}
	current, ok, err := s.repository.ProjectRole(r.Context(), projectID, principal.ID, principal.Role == access.RoleAdmin)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	if !ok || current != access.RoleAdmin {
		return httpx.Forbidden(platformi18n.Text(r, "stack.projectAdminOnly"))
	}
	deleted, err := s.repository.DeleteProjectMember(r.Context(), projectID, userID)
	if errors.Is(err, errProjectNeedsAdmin) {
		return httpx.Conflict(platformi18n.Text(r, "stack.projectNeedsAdmin"))
	}
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	if !deleted {
		return httpx.NotFound(platformi18n.Text(r, "stack.memberNotFound"))
	}
	s.writeAudit(r.Context(), principal.ID, "docker.project.member.delete", strconv.FormatInt(userID, 10), map[string]any{"projectId": projectID})
	return httpx.OK(w, map[string]any{"ok": true})
}

type serverInput struct {
	Key              string `json:"key"`
	Name             string `json:"name"`
	Endpoint         string `json:"endpoint"`
	AgentToken       string `json:"agentToken"`
	Enabled          *bool  `json:"enabled"`
	ConcurrencyLimit int    `json:"concurrencyLimit"`
	TimeoutSeconds   int    `json:"timeoutSeconds"`
}

func (s *Service) createServer(w http.ResponseWriter, r *http.Request) error {
	return s.saveServer(w, r, 0)
}

func (s *Service) updateServer(w http.ResponseWriter, r *http.Request) error {
	id, err := parseScaleID(r, "serverId")
	if err != nil {
		return err
	}
	return s.saveServer(w, r, id)
}

func (s *Service) saveServer(w http.ResponseWriter, r *http.Request, id int64) error {
	principal, _ := access.PrincipalFrom(r.Context())
	if principal.Role != access.RoleAdmin {
		return httpx.Forbidden(platformi18n.Text(r, "stack.serverAdminOnly"))
	}
	var input serverInput
	if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil {
		return err
	}
	input.Key = strings.ToLower(strings.TrimSpace(input.Key))
	input.Name = strings.TrimSpace(input.Name)
	input.Endpoint = strings.TrimRight(strings.TrimSpace(input.Endpoint), "/")
	input.AgentToken = strings.TrimSpace(input.AgentToken)
	if input.ConcurrencyLimit == 0 {
		input.ConcurrencyLimit = 4
	}
	if input.TimeoutSeconds == 0 {
		input.TimeoutSeconds = 30
	}
	if id > 0 && input.Key == "" {
		existing, ok, err := s.repository.Server(r.Context(), id)
		if err != nil {
			return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
		}
		if !ok || existing.Type != "agent" {
			return httpx.NotFound(platformi18n.Text(r, "stack.serverNotFound"))
		}
		input.Key = existing.Key
		if input.AgentToken == "" || input.AgentToken == keepAutomationSecret {
			input.AgentToken = keepAutomationSecret
		}
	}
	if !scaleKeyPattern.MatchString(input.Key) || len(input.Name) < 2 || len(input.Name) > 100 ||
		validateAgentEndpoint(input.Endpoint) != nil || input.ConcurrencyLimit < 1 || input.ConcurrencyLimit > 64 ||
		input.TimeoutSeconds < 1 || input.TimeoutSeconds > 600 {
		return httpx.BadRequest(platformi18n.Text(r, "stack.invalidScaleConfig"))
	}
	var cipher []byte
	if id > 0 && input.AgentToken == keepAutomationSecret {
		existing, _, err := s.repository.Server(r.Context(), id)
		if err != nil {
			return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
		}
		cipher = existing.AgentTokenCipher
	} else {
		if len(input.AgentToken) < 24 || len(input.AgentToken) > 2048 {
			return httpx.BadRequest(platformi18n.Text(r, "stack.invalidScaleConfig"))
		}
		var err error
		cipher, err = s.box.Encrypt([]byte(input.AgentToken))
		if err != nil {
			return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
		}
	}
	item, err := s.repository.UpsertServer(r.Context(), Server{
		ID: id, Key: input.Key, Name: input.Name, Type: "agent", Endpoint: input.Endpoint,
		AgentTokenCipher: cipher, Enabled: boolValue(input.Enabled, true),
		ConcurrencyLimit: input.ConcurrencyLimit, TimeoutSeconds: input.TimeoutSeconds,
	}, principal.ID)
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound(platformi18n.Text(r, "stack.serverNotFound"))
	}
	if isUniqueViolation(err) {
		return httpx.Conflict(platformi18n.Text(r, "stack.serverDuplicate"))
	}
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	s.signalTargets()
	s.writeAudit(r.Context(), principal.ID, "docker.server.upsert", item.Key, map[string]any{"serverId": item.ID, "endpoint": item.Endpoint, "enabled": item.Enabled})
	status := http.StatusOK
	if id == 0 {
		status = http.StatusCreated
	}
	return httpx.JSON(w, status, map[string]any{"ok": true, "server": serverView(item, true)})
}

func (s *Service) deleteServer(w http.ResponseWriter, r *http.Request) error {
	principal, _ := access.PrincipalFrom(r.Context())
	if principal.Role != access.RoleAdmin {
		return httpx.Forbidden(platformi18n.Text(r, "stack.serverAdminOnly"))
	}
	id, err := parseScaleID(r, "serverId")
	if err != nil {
		return err
	}
	deleted, err := s.repository.DeleteServer(r.Context(), id)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	if !deleted {
		return httpx.Conflict(platformi18n.Text(r, "stack.serverInUse"))
	}
	s.signalTargets()
	s.writeAudit(r.Context(), principal.ID, "docker.server.delete", strconv.FormatInt(id, 10), nil)
	return httpx.OK(w, map[string]any{"ok": true})
}

func validateAgentEndpoint(value string) error {
	parsed, err := url.Parse(value)
	if err != nil || parsed.Host == "" || parsed.User != nil || parsed.RawQuery != "" || parsed.Fragment != "" {
		return errors.New("invalid agent endpoint")
	}
	if parsed.Scheme == "https" {
		return nil
	}
	if parsed.Scheme != "http" {
		return errors.New("agent endpoint must use HTTPS")
	}
	host := strings.ToLower(parsed.Hostname())
	ip := net.ParseIP(host)
	internalHostname := host != "" && !strings.Contains(host, ".")
	if host != "localhost" && !internalHostname && (ip == nil || (!ip.IsLoopback() && !ip.IsPrivate())) {
		return errors.New("plain HTTP agent endpoints are limited to loopback or private networks")
	}
	return nil
}

func parseScaleID(r *http.Request, name string) (int64, error) {
	value, err := strconv.ParseInt(r.PathValue(name), 10, 64)
	if err != nil || value <= 0 {
		return 0, httpx.NotFound(platformi18n.Text(r, "stack.scaleResourceNotFound"))
	}
	return value, nil
}

func projectView(item Project) map[string]any {
	return map[string]any{
		"id": item.ID, "key": item.Key, "name": item.Name, "description": item.Description,
		"maxEnvironments": item.MaxEnvironments, "maxResources": item.MaxResources,
		"maxPreviews": item.MaxPreviews, "role": item.Role,
		"createdAt": item.CreatedAt, "updatedAt": item.UpdatedAt,
	}
}

func environmentView(item Environment) map[string]any {
	return map[string]any{
		"id": item.ID, "projectId": item.ProjectID, "projectKey": item.ProjectKey,
		"key": item.Key, "name": item.Name, "kind": item.Kind, "namingPrefix": item.NamingPrefix,
		"maxResources": item.MaxResources, "resourceCount": item.ResourceCount, "ephemeral": item.Ephemeral,
		"createdAt": item.CreatedAt, "updatedAt": item.UpdatedAt,
	}
}

func serverView(item Server, admin bool) map[string]any {
	view := map[string]any{
		"id": item.ID, "key": item.Key, "name": item.Name, "type": item.Type,
		"enabled": item.Enabled, "concurrencyLimit": item.ConcurrencyLimit,
		"timeoutSeconds": item.TimeoutSeconds, "healthStatus": item.HealthStatus,
		"healthMessage": item.HealthMessage, "lastCheckedAt": item.LastCheckedAt,
		"createdAt": item.CreatedAt, "updatedAt": item.UpdatedAt,
	}
	if admin {
		view["endpoint"] = item.Endpoint
		if len(item.AgentTokenCipher) > 0 {
			view["agentToken"] = keepAutomationSecret
		}
	}
	return view
}

func projectMemberView(item ProjectMember) map[string]any {
	return map[string]any{
		"projectId": item.ProjectID, "userId": item.UserID, "username": item.Username,
		"displayName": item.DisplayName, "role": item.Role, "grantedAt": item.GrantedAt,
	}
}

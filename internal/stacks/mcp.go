package stacks

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strconv"
	"strings"

	"github.com/qunv/remotee/internal/access"
	"github.com/qunv/remotee/internal/platform/httpx"
)

const mcpProtocolVersion = "2025-11-25"

type mcpRequest struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id,omitempty"`
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params,omitempty"`
}

type mcpError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
	Data    any    `json:"data,omitempty"`
}

type mcpResponse struct {
	JSONRPC string          `json:"jsonrpc"`
	ID      json.RawMessage `json:"id,omitempty"`
	Result  any             `json:"result,omitempty"`
	Error   *mcpError       `json:"error,omitempty"`
}

type mcpToolCall struct {
	Name      string         `json:"name"`
	Arguments map[string]any `json:"arguments"`
}

func (s *Service) registerMCP(mux *http.ServeMux, authorize func(httpx.Handler, bool) http.Handler) {
	mux.Handle("POST /api/mcp/v1", authorize(s.mcpHTTP, false))
}

func (s *Service) mcpHTTP(w http.ResponseWriter, r *http.Request) error {
	if version := strings.TrimSpace(r.Header.Get("MCP-Protocol-Version")); version != "" && version != mcpProtocolVersion {
		return httpx.BadRequest("Unsupported MCP protocol version.")
	}
	var request mcpRequest
	if err := httpx.DecodeJSON(r, 1<<20, &request); err != nil {
		return s.writeMCPError(w, nil, -32700, "Parse error", nil)
	}
	if request.JSONRPC != "2.0" || request.Method == "" {
		return s.writeMCPError(w, request.ID, -32600, "Invalid Request", nil)
	}
	if len(request.ID) == 0 || string(request.ID) == "null" {
		if request.Method == "notifications/initialized" || strings.HasPrefix(request.Method, "notifications/") {
			w.WriteHeader(http.StatusAccepted)
			return nil
		}
		return s.writeMCPError(w, request.ID, -32600, "Request id is required", nil)
	}
	principal, _ := access.PrincipalFrom(r.Context())
	switch request.Method {
	case "initialize":
		var params struct {
			ProtocolVersion string `json:"protocolVersion"`
		}
		_ = json.Unmarshal(request.Params, &params)
		return s.writeMCPResult(w, request.ID, map[string]any{
			"protocolVersion": mcpProtocolVersion,
			"capabilities":    map[string]any{"tools": map[string]any{"listChanged": false}},
			"serverInfo":      map[string]any{"name": "remotee", "version": "v1"},
			"instructions":    "Use only high-level project, stack, and deployment tools. Remotee MCP does not expose shell, terminal, secrets, raw Compose, or Docker APIs.",
		})
	case "ping":
		return s.writeMCPResult(w, request.ID, map[string]any{})
	case "tools/list":
		return s.writeMCPResult(w, request.ID, map[string]any{"tools": mcpTools()})
	case "tools/call":
		var call mcpToolCall
		if json.Unmarshal(request.Params, &call) != nil || call.Name == "" {
			return s.writeMCPError(w, request.ID, -32602, "Invalid tool arguments", nil)
		}
		result, err := s.callMCPTool(r.Context(), principal, call)
		if err != nil {
			return s.writeMCPResult(w, request.ID, map[string]any{
				"content": []map[string]any{{"type": "text", "text": err.Error()}}, "isError": true,
			})
		}
		data, _ := json.Marshal(result)
		return s.writeMCPResult(w, request.ID, map[string]any{
			"content":           []map[string]any{{"type": "text", "text": string(data)}},
			"structuredContent": result, "isError": false,
		})
	default:
		return s.writeMCPError(w, request.ID, -32601, "Method not found", nil)
	}
}

func (s *Service) writeMCPResult(w http.ResponseWriter, id json.RawMessage, result any) error {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("MCP-Protocol-Version", mcpProtocolVersion)
	return httpx.JSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: id, Result: result})
}

func (s *Service) writeMCPError(w http.ResponseWriter, id json.RawMessage, code int, message string, data any) error {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("MCP-Protocol-Version", mcpProtocolVersion)
	return httpx.JSON(w, http.StatusOK, mcpResponse{JSONRPC: "2.0", ID: id, Error: &mcpError{Code: code, Message: message, Data: data}})
}

func mcpTools() []map[string]any {
	return []map[string]any{
		mcpTool("list_projects", "List projects visible to the current scoped token.", map[string]any{}),
		mcpTool("list_stacks", "List stacks in one project.", map[string]any{"projectKey": stringSchema("Project key")}),
		mcpTool("get_stack", "Read safe stack metadata without Compose, environment, or secrets.", map[string]any{
			"projectKey": stringSchema("Project key"), "stackKey": stringSchema("Stack key"),
		}),
		mcpTool("list_deployments", "List deployment status history for one stack.", map[string]any{
			"projectKey": stringSchema("Project key"), "stackKey": stringSchema("Stack key"),
			"limit": map[string]any{"type": "integer", "minimum": 1, "maximum": 100},
		}),
		mcpTool("get_deployment", "Read one deployment status.", map[string]any{
			"projectKey": stringSchema("Project key"), "deploymentId": map[string]any{"type": "integer", "minimum": 1},
		}),
		mcpTool("deploy_stack", "Queue a start, rebuild, or redeploy operation. Requires an idempotency key.", map[string]any{
			"projectKey": stringSchema("Project key"), "stackKey": stringSchema("Stack key"),
			"action":         map[string]any{"type": "string", "enum": []string{"start", "rebuild", "redeploy"}},
			"idempotencyKey": stringSchema("Unique client operation key, 8-128 characters"),
		}),
		mcpTool("cancel_deployment", "Cancel a queued or running deployment. Requires an idempotency key.", map[string]any{
			"projectKey": stringSchema("Project key"), "deploymentId": map[string]any{"type": "integer", "minimum": 1},
			"idempotencyKey": stringSchema("Unique client operation key, 8-128 characters"),
		}),
	}
}

func mcpTool(name, description string, properties map[string]any) map[string]any {
	required := make([]string, 0, len(properties))
	for key := range properties {
		if key != "limit" {
			required = append(required, key)
		}
	}
	return map[string]any{
		"name": name, "description": description,
		"inputSchema": map[string]any{"type": "object", "properties": properties, "required": required, "additionalProperties": false},
	}
}

func stringSchema(description string) map[string]any {
	return map[string]any{"type": "string", "minLength": 1, "maxLength": 128, "description": description}
}

func mcpString(arguments map[string]any, name string) (string, error) {
	value, ok := arguments[name].(string)
	value = strings.TrimSpace(value)
	if !ok || value == "" {
		return "", fmt.Errorf("%s is required", name)
	}
	return value, nil
}

func mcpInt64(arguments map[string]any, name string) (int64, error) {
	value := arguments[name]
	switch current := value.(type) {
	case float64:
		if current > 0 && current == float64(int64(current)) {
			return int64(current), nil
		}
	case json.Number:
		result, err := current.Int64()
		if err == nil && result > 0 {
			return result, nil
		}
	case int64:
		if current > 0 {
			return current, nil
		}
	case int:
		if current > 0 {
			return int64(current), nil
		}
	}
	return 0, fmt.Errorf("%s must be a positive integer", name)
}

func (s *Service) mcpProject(ctx context.Context, principal access.Principal, key string, required access.Role) (Project, error) {
	project, ok, err := s.repository.ProjectByKey(ctx, key, principal.ID, principal.Role == access.RoleAdmin)
	if err != nil {
		return Project{}, err
	}
	if !ok {
		return Project{}, fmt.Errorf("project not found")
	}
	role := project.Role
	if principal.APIToken && principal.ResourceScoped {
		var allowed bool
		role, allowed = principal.ProjectScopes[project.ID]
		if !allowed {
			if required == access.RoleViewer {
				items, listErr := s.repository.ProjectStacks(ctx, project.ID)
				if listErr != nil {
					return Project{}, listErr
				}
				for _, item := range items {
					if principal.AllowsResource(item.ID, project.ID, required) {
						return project, nil
					}
				}
			}
			return Project{}, fmt.Errorf("project not found")
		}
	}
	if !role.Allows(required) {
		return Project{}, fmt.Errorf("project not found")
	}
	return project, nil
}

func (s *Service) mcpStack(ctx context.Context, principal access.Principal, project Project, key string, required access.Role) (Stack, error) {
	stack, ok, err := s.repository.ProjectStackByKey(ctx, project.ID, key)
	if err != nil {
		return Stack{}, err
	}
	if !ok || !principal.AllowsResource(stack.ID, project.ID, required) {
		return Stack{}, fmt.Errorf("stack not found")
	}
	return stack, nil
}

func mcpRequireScope(principal access.Principal, scope string) error {
	if !principal.HasScope(scope) {
		return fmt.Errorf("token scope %s is required", scope)
	}
	return nil
}

func (s *Service) callMCPTool(ctx context.Context, principal access.Principal, call mcpToolCall) (map[string]any, error) {
	arguments := call.Arguments
	if arguments == nil {
		arguments = map[string]any{}
	}
	switch call.Name {
	case "list_projects":
		if err := mcpRequireScope(principal, "projects:read"); err != nil {
			return nil, err
		}
		projects, err := s.repository.Projects(ctx, principal.ID, principal.Role == access.RoleAdmin)
		if err != nil {
			return nil, err
		}
		items := make([]map[string]any, 0)
		for _, project := range projects {
			if _, err := s.mcpProject(ctx, principal, project.Key, access.RoleViewer); err == nil {
				items = append(items, map[string]any{"id": project.ID, "key": project.Key, "name": project.Name})
			}
		}
		return map[string]any{"items": items, "count": len(items)}, nil
	case "list_stacks":
		if err := mcpRequireScope(principal, "stacks:read"); err != nil {
			return nil, err
		}
		projectKey, err := mcpString(arguments, "projectKey")
		if err != nil {
			return nil, err
		}
		project, err := s.mcpProject(ctx, principal, projectKey, access.RoleViewer)
		if err != nil {
			return nil, err
		}
		stacks, err := s.repository.ProjectStacks(ctx, project.ID)
		if err != nil {
			return nil, err
		}
		items := make([]map[string]any, 0)
		for _, stack := range stacks {
			if principal.AllowsResource(stack.ID, project.ID, access.RoleViewer) {
				items = append(items, externalStackView(stack))
			}
		}
		return map[string]any{"items": items, "count": len(items)}, nil
	case "get_stack":
		if err := mcpRequireScope(principal, "stacks:read"); err != nil {
			return nil, err
		}
		projectKey, err := mcpString(arguments, "projectKey")
		if err != nil {
			return nil, err
		}
		stackKey, err := mcpString(arguments, "stackKey")
		if err != nil {
			return nil, err
		}
		project, err := s.mcpProject(ctx, principal, projectKey, access.RoleViewer)
		if err != nil {
			return nil, err
		}
		stack, err := s.mcpStack(ctx, principal, project, stackKey, access.RoleViewer)
		if err != nil {
			return nil, err
		}
		return externalStackView(stack), nil
	case "list_deployments":
		if err := mcpRequireScope(principal, "deployments:read"); err != nil {
			return nil, err
		}
		projectKey, err := mcpString(arguments, "projectKey")
		if err != nil {
			return nil, err
		}
		stackKey, err := mcpString(arguments, "stackKey")
		if err != nil {
			return nil, err
		}
		project, err := s.mcpProject(ctx, principal, projectKey, access.RoleViewer)
		if err != nil {
			return nil, err
		}
		stack, err := s.mcpStack(ctx, principal, project, stackKey, access.RoleViewer)
		if err != nil {
			return nil, err
		}
		limit := 25
		if value, ok := arguments["limit"].(float64); ok && value >= 1 && value <= 100 {
			limit = int(value)
		}
		deployments, err := s.repository.Deployments(ctx, stack.ID, limit)
		if err != nil {
			return nil, err
		}
		items := make([]map[string]any, 0, len(deployments))
		for _, deployment := range deployments {
			items = append(items, externalDeploymentView(deployment, project.Key))
		}
		return map[string]any{"items": items, "limit": limit}, nil
	case "get_deployment":
		if err := mcpRequireScope(principal, "deployments:read"); err != nil {
			return nil, err
		}
		projectKey, err := mcpString(arguments, "projectKey")
		if err != nil {
			return nil, err
		}
		deploymentID, err := mcpInt64(arguments, "deploymentId")
		if err != nil {
			return nil, err
		}
		project, err := s.mcpProject(ctx, principal, projectKey, access.RoleViewer)
		if err != nil {
			return nil, err
		}
		deployment, ok, err := s.repository.ProjectDeployment(ctx, project.ID, deploymentID)
		if err != nil {
			return nil, err
		}
		if !ok || !principal.AllowsResource(deployment.StackID, project.ID, access.RoleViewer) {
			return nil, fmt.Errorf("deployment not found")
		}
		return externalDeploymentView(deployment, project.Key), nil
	case "deploy_stack":
		if err := mcpRequireScope(principal, "deployments:write"); err != nil {
			return nil, err
		}
		if s.readOnly || s.engine.ReadOnly() {
			return nil, fmt.Errorf("Docker integration is read-only")
		}
		projectKey, err := mcpString(arguments, "projectKey")
		if err != nil {
			return nil, err
		}
		stackKey, err := mcpString(arguments, "stackKey")
		if err != nil {
			return nil, err
		}
		action, err := mcpString(arguments, "action")
		if err != nil || !trackedDeploymentAction(action) {
			return nil, fmt.Errorf("action must be start, rebuild, or redeploy")
		}
		idempotencyKey, err := mcpString(arguments, "idempotencyKey")
		if err != nil || !idempotencyKeyPattern.MatchString(idempotencyKey) {
			return nil, fmt.Errorf("idempotencyKey is invalid")
		}
		project, err := s.mcpProject(ctx, principal, projectKey, access.RoleOperator)
		if err != nil {
			return nil, err
		}
		stack, err := s.mcpStack(ctx, principal, project, stackKey, access.RoleOperator)
		if err != nil {
			return nil, err
		}
		deployment, created, err := s.repository.EnqueueExternalDeployment(ctx, stack.ID, stack.CurrentVersionID,
			action, principal.ID, externalNamespace(principal), idempotencyKey, "mcp")
		if err != nil {
			return nil, err
		}
		if created {
			s.signalDeployments()
			s.signalOutbox()
		}
		return map[string]any{"deployment": externalDeploymentView(deployment, project.Key), "reused": !created}, nil
	case "cancel_deployment":
		if err := mcpRequireScope(principal, "deployments:write"); err != nil {
			return nil, err
		}
		if s.readOnly || s.engine.ReadOnly() {
			return nil, fmt.Errorf("Docker integration is read-only")
		}
		projectKey, err := mcpString(arguments, "projectKey")
		if err != nil {
			return nil, err
		}
		deploymentID, err := mcpInt64(arguments, "deploymentId")
		if err != nil {
			return nil, err
		}
		idempotencyKey, err := mcpString(arguments, "idempotencyKey")
		if err != nil || !idempotencyKeyPattern.MatchString(idempotencyKey) {
			return nil, fmt.Errorf("idempotencyKey is invalid")
		}
		project, err := s.mcpProject(ctx, principal, projectKey, access.RoleOperator)
		if err != nil {
			return nil, err
		}
		deployment, ok, err := s.repository.ProjectDeployment(ctx, project.ID, deploymentID)
		if err != nil {
			return nil, err
		}
		if !ok || !principal.AllowsResource(deployment.StackID, project.ID, access.RoleOperator) {
			return nil, fmt.Errorf("deployment not found")
		}
		item, mode, err := s.repository.RequestDeploymentCancel(ctx, deployment.StackID, deployment.ID)
		if err != nil {
			return nil, err
		}
		if mode == "requested" {
			s.cancelActiveDeployment(item.ID)
		}
		s.signalOutbox()
		return map[string]any{"deploymentId": item.ID, "status": item.Status, "cancelMode": mode,
			"idempotencyKey": idempotencyKey}, nil
	default:
		return nil, fmt.Errorf("unknown tool %q", call.Name)
	}
}

var _ = strconv.IntSize

package security

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"sort"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/qunv/remotee/internal/access"
	cryptox "github.com/qunv/remotee/internal/platform/crypto"
	"github.com/qunv/remotee/internal/platform/httpx"
)

type apiTokenResourceScope struct {
	ID   int64       `json:"id"`
	Key  string      `json:"key"`
	Name string      `json:"name"`
	Role access.Role `json:"role"`
}

type apiToken struct {
	ID            int64                   `json:"id"`
	Name          string                  `json:"name"`
	TokenPrefix   string                  `json:"tokenPrefix"`
	Scopes        []string                `json:"scopes"`
	ProjectScopes []apiTokenResourceScope `json:"projectScopes"`
	StackScopes   []apiTokenResourceScope `json:"stackScopes"`
	ExpiresAt     string                  `json:"expiresAt"`
	LastUsedAt    string                  `json:"lastUsedAt"`
	RevokedAt     string                  `json:"revokedAt"`
	CreatedAt     string                  `json:"createdAt"`
	Active        bool                    `json:"active"`
}

const tokenSelect = `
SELECT tokens.id,tokens.name,tokens.token_prefix,tokens.scopes,
 COALESCE((SELECT jsonb_agg(jsonb_build_object('id',scope.project_id,'key',projects.project_key,'name',projects.display_name,'role',scope.access_role) ORDER BY lower(projects.display_name),projects.id)
   FROM api_token_project_scopes scope JOIN managed_projects projects ON projects.id=scope.project_id WHERE scope.token_id=tokens.id),'[]'::jsonb)::text,
 COALESCE((SELECT jsonb_agg(jsonb_build_object('id',scope.stack_id,'key',stacks.stack_key,'name',stacks.display_name,'role',scope.access_role) ORDER BY lower(stacks.display_name),stacks.id)
   FROM api_token_stack_scopes scope JOIN docker_stacks stacks ON stacks.id=scope.stack_id WHERE scope.token_id=tokens.id),'[]'::jsonb)::text,
 tokens.expires_at::text,COALESCE(tokens.last_used_at::text,''),COALESCE(tokens.revoked_at::text,''),tokens.created_at::text
FROM api_tokens tokens`

func scanToken(row pgx.Row) (apiToken, error) {
	var value apiToken
	var rawScopes []byte
	var projectScopesJSON, stackScopesJSON string
	err := row.Scan(&value.ID, &value.Name, &value.TokenPrefix, &rawScopes, &projectScopesJSON, &stackScopesJSON,
		&value.ExpiresAt, &value.LastUsedAt, &value.RevokedAt, &value.CreatedAt)
	if err != nil {
		return apiToken{}, err
	}
	_ = json.Unmarshal(rawScopes, &value.Scopes)
	_ = json.Unmarshal([]byte(projectScopesJSON), &value.ProjectScopes)
	_ = json.Unmarshal([]byte(stackScopesJSON), &value.StackScopes)
	if value.Scopes == nil {
		value.Scopes = []string{}
	}
	if value.ProjectScopes == nil {
		value.ProjectScopes = []apiTokenResourceScope{}
	}
	if value.StackScopes == nil {
		value.StackScopes = []apiTokenResourceScope{}
	}
	value.Active = value.RevokedAt == ""
	return value, nil
}

func (s *Service) listTokens(w http.ResponseWriter, r *http.Request) error {
	principal, _ := access.PrincipalFrom(r.Context())
	rows, err := s.pool.Query(r.Context(), tokenSelect+` WHERE tokens.user_id=$1 ORDER BY tokens.created_at DESC LIMIT 100`, principal.ID)
	if err != nil {
		return httpx.ServiceUnavailable("Không thể đọc API token.", err)
	}
	defer rows.Close()
	items := make([]apiToken, 0)
	for rows.Next() {
		value, err := scanToken(rows)
		if err != nil {
			return err
		}
		items = append(items, value)
	}
	return httpx.OK(w, map[string]any{"items": items})
}

type tokenResourceInput struct {
	ID   int64       `json:"id"`
	Role access.Role `json:"role"`
}

type tokenInput struct {
	Name          string               `json:"name"`
	Scopes        []string             `json:"scopes"`
	ProjectScopes []tokenResourceInput `json:"projectScopes"`
	StackScopes   []tokenResourceInput `json:"stackScopes"`
	ExpiresInDays int                  `json:"expiresInDays"`
}

var externalTokenScopes = map[string]bool{
	"projects:read": true, "stacks:read": true, "deployments:read": true,
	"deployments:write": true, "webhooks:manage": true, "integrations:manage": true, "mcp:invoke": true,
}

func validateScopes(role access.Role, values []string) ([]string, bool) {
	if len(values) == 0 || len(values) > 24 {
		return nil, false
	}
	base := map[string]bool{
		"read": true, "docker:read": true, "files:read": true, "settings:read": true, "security:read": true,
		"projects:read": true, "stacks:read": true, "deployments:read": true, "mcp:invoke": true,
	}
	operate := map[string]bool{"docker:write": true, "files:write": true}
	externalOperate := map[string]bool{"deployments:write": true, "webhooks:manage": true, "integrations:manage": true}
	admin := map[string]bool{"users:manage": true, "settings:manage": true, "security:manage": true, "audit:read": true, "all": true}
	unique := map[string]struct{}{}
	for _, value := range values {
		value = strings.TrimSpace(value)
		if !(base[value] || externalOperate[value] || (role != access.RoleViewer && operate[value]) || (role == access.RoleAdmin && admin[value])) {
			return nil, false
		}
		unique[value] = struct{}{}
	}
	out := make([]string, 0, len(unique))
	for value := range unique {
		out = append(out, value)
	}
	sort.Strings(out)
	return out, true
}

func requestedExternalScope(scopes []string) bool {
	for _, scope := range scopes {
		if externalTokenScopes[scope] {
			return true
		}
	}
	return false
}

func requestedScope(scopes []string, wanted string) bool {
	for _, scope := range scopes {
		if scope == wanted || scope == "all" {
			return true
		}
	}
	return false
}

func validateTokenResourceInputs(values []tokenResourceInput) (map[int64]access.Role, bool) {
	if len(values) > 64 {
		return nil, false
	}
	result := make(map[int64]access.Role, len(values))
	for _, value := range values {
		if value.ID <= 0 {
			return nil, false
		}
		role, ok := access.ParseRole(string(value.Role))
		if !ok {
			return nil, false
		}
		if existing, duplicate := result[value.ID]; duplicate && existing != role {
			return nil, false
		}
		result[value.ID] = role
	}
	return result, true
}

func (s *Service) validateTokenResources(ctx context.Context, tx pgx.Tx, principal access.Principal, scopes []string, input tokenInput) (map[int64]access.Role, map[int64]access.Role, error) {
	projects, projectsOK := validateTokenResourceInputs(input.ProjectScopes)
	stacks, stacksOK := validateTokenResourceInputs(input.StackScopes)
	if !projectsOK || !stacksOK || len(projects)+len(stacks) > 64 {
		return nil, nil, httpx.BadRequest("Resource scope của token không hợp lệ.")
	}
	if requestedExternalScope(scopes) && len(projects)+len(stacks) == 0 {
		return nil, nil, httpx.BadRequest("Token external phải giới hạn ít nhất một project hoặc stack.")
	}
	hasOperator, hasAdmin := false, false
	for projectID, requestedRole := range projects {
		var granted string
		err := tx.QueryRow(ctx, `
SELECT CASE WHEN $3 THEN 'admin' ELSE members.role END
FROM managed_projects projects
LEFT JOIN project_members members ON members.project_id=projects.id AND members.user_id=$2
WHERE projects.id=$1 AND ($3 OR members.user_id IS NOT NULL)`, projectID, principal.ID, principal.Role == access.RoleAdmin).Scan(&granted)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil, httpx.Forbidden("Bạn không có quyền với project đã chọn.")
		}
		if err != nil {
			return nil, nil, err
		}
		grantedRole, _ := access.ParseRole(granted)
		if !grantedRole.Allows(requestedRole) {
			return nil, nil, httpx.Forbidden("Token không thể có role cao hơn quyền hiện tại của bạn.")
		}
		hasOperator = hasOperator || requestedRole.Allows(access.RoleOperator)
		hasAdmin = hasAdmin || requestedRole == access.RoleAdmin
	}
	for stackID, requestedRole := range stacks {
		var granted string
		err := tx.QueryRow(ctx, `
SELECT CASE WHEN $3 THEN 'admin' ELSE members.role END
FROM docker_stacks stacks
JOIN managed_projects projects ON projects.id=stacks.project_id
LEFT JOIN project_members members ON members.project_id=projects.id AND members.user_id=$2
WHERE stacks.id=$1 AND ($3 OR members.user_id IS NOT NULL)`, stackID, principal.ID, principal.Role == access.RoleAdmin).Scan(&granted)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil, httpx.Forbidden("Bạn không có quyền với stack đã chọn.")
		}
		if err != nil {
			return nil, nil, err
		}
		grantedRole, _ := access.ParseRole(granted)
		if !grantedRole.Allows(requestedRole) {
			return nil, nil, httpx.Forbidden("Token không thể có role cao hơn quyền hiện tại của bạn.")
		}
		hasOperator = hasOperator || requestedRole.Allows(access.RoleOperator)
		hasAdmin = hasAdmin || requestedRole == access.RoleAdmin
	}
	if (requestedScope(scopes, "deployments:write") || requestedScope(scopes, "webhooks:manage")) && !hasOperator {
		return nil, nil, httpx.BadRequest("Scope ghi deployment/webhook cần ít nhất một resource role operator.")
	}
	if requestedScope(scopes, "integrations:manage") && !hasAdmin {
		return nil, nil, httpx.BadRequest("Scope integration cần ít nhất một project role admin.")
	}
	return projects, stacks, nil
}

func (s *Service) createToken(w http.ResponseWriter, r *http.Request) error {
	principal, _ := access.PrincipalFrom(r.Context())
	var input tokenInput
	if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil {
		return httpx.BadRequest("Tên, phạm vi quyền hoặc ngày hết hạn của token không hợp lệ.")
	}
	input.Name = strings.TrimSpace(input.Name)
	scopes, ok := validateScopes(principal.Role, input.Scopes)
	if input.Name == "" || len(input.Name) > 100 || !ok || input.ExpiresInDays < 1 || input.ExpiresInDays > 365 {
		return httpx.BadRequest("Tên, phạm vi quyền hoặc ngày hết hạn của token không hợp lệ.")
	}
	random, err := cryptox.RandomToken(48)
	if err != nil {
		return httpx.ServiceUnavailable("Không thể tạo API token.", err)
	}
	rawToken := "sm_" + random
	tx, err := s.pool.BeginTx(r.Context(), pgx.TxOptions{})
	if err != nil {
		return httpx.ServiceUnavailable("Không thể tạo API token.", err)
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	projects, stacks, err := s.validateTokenResources(r.Context(), tx, principal, scopes, input)
	if err != nil {
		var appError *httpx.Error
		if errors.As(err, &appError) {
			return err
		}
		return httpx.ServiceUnavailable("Không thể xác minh resource scope của token.", err)
	}
	data, _ := json.Marshal(scopes)
	var tokenID int64
	err = tx.QueryRow(r.Context(), `
INSERT INTO api_tokens(user_id,name,token_prefix,token_hash,scopes,expires_at)
SELECT id,$2,LEFT($3,16),encode(digest($3,'sha256'),'hex'),$4::jsonb,NOW()+($5::integer*INTERVAL '1 day')
FROM app_users WHERE id=$1 AND active=TRUE RETURNING id`, principal.ID, input.Name, rawToken, string(data), input.ExpiresInDays).Scan(&tokenID)
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound("Không tìm thấy tài khoản.")
	}
	if err != nil {
		return httpx.ServiceUnavailable("Không thể tạo API token.", err)
	}
	for projectID, role := range projects {
		if _, err = tx.Exec(r.Context(), `INSERT INTO api_token_project_scopes(token_id,project_id,access_role) VALUES($1,$2,$3)`, tokenID, projectID, string(role)); err != nil {
			return httpx.ServiceUnavailable("Không thể lưu project scope của token.", err)
		}
	}
	for stackID, role := range stacks {
		if _, err = tx.Exec(r.Context(), `INSERT INTO api_token_stack_scopes(token_id,stack_id,access_role) VALUES($1,$2,$3)`, tokenID, stackID, string(role)); err != nil {
			return httpx.ServiceUnavailable("Không thể lưu stack scope của token.", err)
		}
	}
	if err = tx.Commit(r.Context()); err != nil {
		return httpx.ServiceUnavailable("Không thể tạo API token.", err)
	}
	item, err := scanToken(s.pool.QueryRow(r.Context(), tokenSelect+` WHERE tokens.id=$1 AND tokens.user_id=$2`, tokenID, principal.ID))
	if err != nil {
		return httpx.ServiceUnavailable("Token đã được tạo nhưng không thể đọc lại metadata.", err)
	}
	s.audit.Write(r.Context(), principal.ID, "security.token.create", item.Name, map[string]any{
		"tokenId": item.ID, "name": item.Name, "scopes": item.Scopes,
		"projectScopeCount": len(item.ProjectScopes), "stackScopeCount": len(item.StackScopes),
	})
	return httpx.JSON(w, http.StatusCreated, map[string]any{
		"token": item, "rawToken": rawToken,
		"warning": "Token chỉ được hiển thị một lần. Hãy lưu vào nơi an toàn.",
	})
}

func (s *Service) tokenScopeOptions(w http.ResponseWriter, r *http.Request) error {
	principal, _ := access.PrincipalFrom(r.Context())
	projectRows, err := s.pool.Query(r.Context(), `
SELECT projects.id,projects.project_key,projects.display_name,CASE WHEN $2 THEN 'admin' ELSE members.role END
FROM managed_projects projects LEFT JOIN project_members members ON members.project_id=projects.id AND members.user_id=$1
WHERE $2 OR members.user_id IS NOT NULL ORDER BY lower(projects.display_name),projects.id`, principal.ID, principal.Role == access.RoleAdmin)
	if err != nil {
		return httpx.ServiceUnavailable("Không thể đọc project scope.", err)
	}
	projects := make([]apiTokenResourceScope, 0)
	for projectRows.Next() {
		var item apiTokenResourceScope
		if err := projectRows.Scan(&item.ID, &item.Key, &item.Name, &item.Role); err != nil {
			projectRows.Close()
			return err
		}
		projects = append(projects, item)
	}
	projectRows.Close()
	stackRows, err := s.pool.Query(r.Context(), `
SELECT stacks.id,stacks.stack_key,stacks.display_name,CASE WHEN $2 THEN 'admin' ELSE members.role END
FROM docker_stacks stacks JOIN managed_projects projects ON projects.id=stacks.project_id
LEFT JOIN project_members members ON members.project_id=projects.id AND members.user_id=$1
WHERE $2 OR members.user_id IS NOT NULL ORDER BY lower(stacks.display_name),stacks.id`, principal.ID, principal.Role == access.RoleAdmin)
	if err != nil {
		return httpx.ServiceUnavailable("Không thể đọc stack scope.", err)
	}
	defer stackRows.Close()
	stacks := make([]apiTokenResourceScope, 0)
	for stackRows.Next() {
		var item apiTokenResourceScope
		if err := stackRows.Scan(&item.ID, &item.Key, &item.Name, &item.Role); err != nil {
			return err
		}
		stacks = append(stacks, item)
	}
	return httpx.OK(w, map[string]any{"projects": projects, "stacks": stacks})
}

func pathID(r *http.Request) (int64, error) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		return 0, httpx.BadRequest("ID không hợp lệ.")
	}
	return id, nil
}

func (s *Service) revokeToken(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r)
	if err != nil {
		return err
	}
	principal, _ := access.PrincipalFrom(r.Context())
	tag, err := s.pool.Exec(r.Context(), `UPDATE api_tokens SET revoked_at=COALESCE(revoked_at,NOW()) WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL`, id, principal.ID)
	if err != nil {
		return httpx.ServiceUnavailable("Không thể thu hồi API token.", err)
	}
	if tag.RowsAffected() == 0 {
		return httpx.NotFound("Không tìm thấy token.")
	}
	s.audit.Write(r.Context(), principal.ID, "security.token.revoke", strconv.FormatInt(id, 10), nil)
	return httpx.OK(w, map[string]any{"ok": true})
}

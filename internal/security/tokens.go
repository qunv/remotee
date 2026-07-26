package security

import (
	"encoding/json"
	"errors"
	"net/http"
	"sort"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"

	"github.com/qunv/server-manager/remotee/internal/access"
	cryptox "github.com/qunv/server-manager/remotee/internal/platform/crypto"
	"github.com/qunv/server-manager/remotee/internal/platform/httpx"
)

type apiToken struct {
	ID          int64    `json:"id"`
	Name        string   `json:"name"`
	TokenPrefix string   `json:"tokenPrefix"`
	Scopes      []string `json:"scopes"`
	ExpiresAt   string   `json:"expiresAt"`
	LastUsedAt  string   `json:"lastUsedAt"`
	RevokedAt   string   `json:"revokedAt"`
	CreatedAt   string   `json:"createdAt"`
	Active      bool     `json:"active"`
}

func scanToken(row pgx.Row) (apiToken, error) {
	var v apiToken
	var raw []byte
	err := row.Scan(&v.ID, &v.Name, &v.TokenPrefix, &raw, &v.ExpiresAt, &v.LastUsedAt, &v.RevokedAt, &v.CreatedAt)
	if err == nil {
		_ = json.Unmarshal(raw, &v.Scopes)
		if v.Scopes == nil {
			v.Scopes = []string{}
		}
		v.Active = v.RevokedAt == ""
	}
	return v, err
}
func (s *Service) listTokens(w http.ResponseWriter, r *http.Request) error {
	p, _ := access.PrincipalFrom(r.Context())
	rows, err := s.pool.Query(r.Context(), `SELECT id,name,token_prefix,scopes,expires_at::text,COALESCE(last_used_at::text,''),COALESCE(revoked_at::text,''),created_at::text FROM api_tokens WHERE user_id=$1 ORDER BY created_at DESC LIMIT 100`, p.ID)
	if err != nil {
		return httpx.ServiceUnavailable("Không thể đọc API token.", err)
	}
	defer rows.Close()
	items := make([]apiToken, 0)
	for rows.Next() {
		v, err := scanToken(rows)
		if err != nil {
			return err
		}
		items = append(items, v)
	}
	return httpx.OK(w, map[string]any{"items": items})
}

type tokenInput struct {
	Name          string   `json:"name"`
	Scopes        []string `json:"scopes"`
	ExpiresInDays int      `json:"expiresInDays"`
}

func validateScopes(role access.Role, values []string) ([]string, bool) {
	if len(values) == 0 || len(values) > 16 {
		return nil, false
	}
	base := map[string]bool{"read": true, "docker:read": true, "files:read": true, "settings:read": true, "security:read": true}
	operate := map[string]bool{"docker:write": true, "files:write": true}
	admin := map[string]bool{"users:manage": true, "settings:manage": true, "security:manage": true, "audit:read": true, "all": true}
	unique := map[string]struct{}{}
	for _, v := range values {
		if !(base[v] || (role != access.RoleViewer && operate[v]) || (role == access.RoleAdmin && admin[v])) {
			return nil, false
		}
		unique[v] = struct{}{}
	}
	out := make([]string, 0, len(unique))
	for v := range unique {
		out = append(out, v)
	}
	sort.Strings(out)
	return out, true
}
func (s *Service) createToken(w http.ResponseWriter, r *http.Request) error {
	p, _ := access.PrincipalFrom(r.Context())
	var in tokenInput
	if err := httpx.DecodeJSON(r, 1<<20, &in); err != nil {
		return httpx.BadRequest("Tên, phạm vi quyền hoặc ngày hết hạn của token không hợp lệ.")
	}
	in.Name = strings.TrimSpace(in.Name)
	scopes, ok := validateScopes(p.Role, in.Scopes)
	if in.Name == "" || len(in.Name) > 100 || !ok || in.ExpiresInDays < 1 || in.ExpiresInDays > 365 {
		return httpx.BadRequest("Tên, phạm vi quyền hoặc ngày hết hạn của token không hợp lệ.")
	}
	random, err := cryptox.RandomToken(48)
	if err != nil {
		return httpx.ServiceUnavailable("Không thể tạo API token.", err)
	}
	rawToken := "sm_" + random
	data, _ := json.Marshal(scopes)
	item, err := scanToken(s.pool.QueryRow(r.Context(), `INSERT INTO api_tokens(user_id,name,token_prefix,token_hash,scopes,expires_at) SELECT id,$2,LEFT($3,16),encode(digest($3,'sha256'),'hex'),$4::jsonb,NOW()+($5::integer*INTERVAL '1 day') FROM app_users WHERE id=$1 AND active=TRUE RETURNING id,name,token_prefix,scopes,expires_at::text,''::text,''::text,created_at::text`, p.ID, in.Name, rawToken, string(data), in.ExpiresInDays))
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound("Không tìm thấy tài khoản.")
	}
	if err != nil {
		return httpx.ServiceUnavailable("Không thể tạo API token.", err)
	}
	s.audit.Write(r.Context(), p.ID, "security.token.create", item.Name, map[string]any{"tokenId": item.ID, "name": item.Name})
	return httpx.JSON(w, http.StatusCreated, map[string]any{"token": item, "rawToken": rawToken, "warning": "Token chỉ được hiển thị một lần. Hãy lưu vào nơi an toàn."})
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
	p, _ := access.PrincipalFrom(r.Context())
	tag, err := s.pool.Exec(r.Context(), `UPDATE api_tokens SET revoked_at=COALESCE(revoked_at,NOW()) WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL`, id, p.ID)
	if err != nil {
		return httpx.ServiceUnavailable("Không thể thu hồi API token.", err)
	}
	if tag.RowsAffected() == 0 {
		return httpx.NotFound("Không tìm thấy token.")
	}
	s.audit.Write(r.Context(), p.ID, "security.token.revoke", strconv.FormatInt(id, 10), nil)
	return httpx.OK(w, map[string]any{"ok": true})
}

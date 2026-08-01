package auth

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/qunv/remotee/internal/access"
	"github.com/qunv/remotee/internal/platform/config"
	cryptox "github.com/qunv/remotee/internal/platform/crypto"
	"github.com/qunv/remotee/internal/platform/httpx"
	"github.com/qunv/remotee/internal/platform/ratelimit"
)

const CookieName = "JSESSIONID"

type Auditor interface {
	Write(context.Context, int64, string, string, any)
}
type Service struct {
	pool              *pgxpool.Pool
	cfg               config.Config
	audit             Auditor
	mediaURL          func(int64, string) string
	loginIPAttempts   *ratelimit.FailureLimiter
	loginUserAttempts *ratelimit.FailureLimiter
}

func New(pool *pgxpool.Pool, cfg config.Config, audit Auditor, mediaURL func(int64, string) string) *Service {
	return &Service{
		pool: pool, cfg: cfg, audit: audit, mediaURL: mediaURL,
		loginIPAttempts:   ratelimit.NewFailureLimiter(20, 15*time.Minute),
		loginUserAttempts: ratelimit.NewFailureLimiter(10, 15*time.Minute),
	}
}

type User struct {
	ID          int64       `json:"id"`
	Username    string      `json:"username"`
	DisplayName string      `json:"displayName"`
	Role        access.Role `json:"role"`
	AvatarURL   string      `json:"avatarUrl"`
	CoverURL    string      `json:"coverUrl"`
}

func (s *Service) userJSON(p access.Principal) User {
	avatarURL, coverURL := "", ""
	if s.mediaURL != nil {
		avatarURL = s.mediaURL(p.ID, "avatar")
		coverURL = s.mediaURL(p.ID, "cover")
	}
	return User{ID: p.ID, Username: p.Username, DisplayName: p.DisplayName, Role: p.Role, AvatarURL: avatarURL, CoverURL: coverURL}
}
func deviceName(ua string) string {
	browser := "Trình duyệt"
	switch {
	case strings.Contains(ua, "Edg/"):
		browser = "Microsoft Edge"
	case strings.Contains(ua, "Chrome/"):
		browser = "Google Chrome"
	case strings.Contains(ua, "Firefox/"):
		browser = "Firefox"
	case strings.Contains(ua, "Safari/"):
		browser = "Safari"
	}
	system := "thiết bị không xác định"
	switch {
	case strings.Contains(ua, "Windows"):
		system = "Windows"
	case strings.Contains(ua, "Mac OS"):
		system = "macOS"
	case strings.Contains(ua, "Android"):
		system = "Android"
	case strings.Contains(ua, "iPhone"):
		system = "iPhone"
	case strings.Contains(ua, "Linux"):
		system = "Linux"
	}
	return browser + " trên " + system
}

func (s *Service) authenticate(ctx context.Context, username, password string) (access.Principal, error) {
	var p access.Principal
	var role string
	err := s.pool.QueryRow(ctx, `SELECT id,username,display_name,role::text FROM app_users WHERE username=$1 AND active=TRUE AND password_hash=crypt($2,password_hash)`, username, password).Scan(&p.ID, &p.Username, &p.DisplayName, &role)
	if err != nil {
		return p, err
	}
	parsed, ok := access.ParseRole(role)
	if !ok {
		return p, fmt.Errorf("invalid role %q", role)
	}
	p.Role = parsed
	return p, nil
}
func (s *Service) adminIPAllowed(ctx context.Context, ip string) (bool, error) {
	var allowed bool
	err := s.pool.QueryRow(ctx, `SELECT NOT EXISTS(SELECT 1 FROM admin_ip_allowlist WHERE enabled=TRUE) OR EXISTS(SELECT 1 FROM admin_ip_allowlist WHERE enabled=TRUE AND $1::inet <<= cidr)`, ip).Scan(&allowed)
	return allowed, err
}

type sessionCredential struct {
	ID        string
	Token     string
	TokenHash string
}

func newSessionCredential() (sessionCredential, error) {
	id, err := cryptox.UUIDString()
	if err != nil {
		return sessionCredential{}, err
	}
	token, err := cryptox.RandomToken(48)
	if err != nil {
		return sessionCredential{}, err
	}
	return sessionCredential{ID: id, Token: token, TokenHash: cryptox.SHA256Hex(token)}, nil
}

func (s *Service) createSession(ctx context.Context, p access.Principal, ip, ua string) (sessionCredential, bool, error) {
	credential, err := newSessionCredential()
	if err != nil {
		return sessionCredential{}, false, err
	}
	var newDevice bool
	err = s.pool.QueryRow(ctx, `WITH known AS (SELECT EXISTS(SELECT 1 FROM account_sessions WHERE user_id=$1 AND ip_address=$4::inet AND user_agent=$5 AND created_at>=NOW()-INTERVAL '90 days') value), inserted AS (INSERT INTO account_sessions(session_key,token_hash,user_id,ip_address,user_agent,device_name,expires_at) VALUES($2::uuid,$3,$1,$4::inet,$5,$6,NOW()+($7::bigint*INTERVAL '1 second')) RETURNING session_key), notice AS (INSERT INTO security_notifications(user_id,kind,title,message,details) SELECT $1,'new_login','Đăng nhập mới','Tài khoản vừa đăng nhập từ '||$6||' ('||$4||').',jsonb_build_object('ipAddress',$4,'deviceName',$6) FROM known WHERE NOT known.value RETURNING id) SELECT NOT known.value FROM known,inserted`, p.ID, credential.ID, credential.TokenHash, ip, ua, deviceName(ua), s.cfg.Server.SessionLifetimeSeconds).Scan(&newDevice)
	return credential, newDevice, err
}

const resolveSessionQuery = `
WITH candidate AS MATERIALIZED (
  SELECT sess.session_key,u.id,u.username,u.display_name,u.role::text role
  FROM account_sessions sess
  JOIN app_users u ON u.id=sess.user_id
  WHERE sess.token_hash=$1 AND sess.revoked_at IS NULL AND sess.expires_at>NOW() AND u.active=TRUE
  LIMIT 1
), touched AS (
  UPDATE account_sessions sess
  SET last_seen_at=NOW()
  FROM candidate
  WHERE sess.session_key=candidate.session_key
    AND sess.last_seen_at<NOW()-INTERVAL '30 seconds'
  RETURNING sess.session_key
)
SELECT id,username,display_name,role,session_key::text FROM candidate`

func (s *Service) resolveSession(ctx context.Context, token string) (access.Principal, error) {
	var p access.Principal
	var role string
	tokenHash := cryptox.SHA256Hex(token)
	err := s.pool.QueryRow(ctx, resolveSessionQuery, tokenHash).Scan(&p.ID, &p.Username, &p.DisplayName, &role, &p.SessionID)
	if err != nil {
		return p, err
	}
	parsed, ok := access.ParseRole(role)
	if !ok {
		return p, fmt.Errorf("invalid role")
	}
	p.Role = parsed
	return p, nil
}

const resolveTokenQuery = `
WITH candidate AS MATERIALIZED (
  SELECT t.id token_id,u.id,u.username,u.display_name,u.role::text role,t.scopes::text scopes,
    COALESCE((SELECT jsonb_object_agg(scope.project_id::text,scope.access_role) FROM api_token_project_scopes scope WHERE scope.token_id=t.id),'{}'::jsonb)::text project_scopes,
    COALESCE((SELECT jsonb_object_agg(scope.stack_id::text,scope.access_role) FROM api_token_stack_scopes scope WHERE scope.token_id=t.id),'{}'::jsonb)::text stack_scopes,
    (EXISTS(SELECT 1 FROM api_token_project_scopes scope WHERE scope.token_id=t.id) OR
     EXISTS(SELECT 1 FROM api_token_stack_scopes scope WHERE scope.token_id=t.id)) resource_scoped
  FROM api_tokens t
  JOIN app_users u ON u.id=t.user_id
  WHERE t.token_hash=encode(digest($1,'sha256'),'hex')
    AND t.revoked_at IS NULL AND t.expires_at>NOW() AND u.active=TRUE
    AND (t.scopes?'all' OR t.scopes?$2)
  LIMIT 1
), touched AS (
  UPDATE api_tokens token
  SET last_used_at=NOW()
  FROM candidate
  WHERE token.id=candidate.token_id
    AND (token.last_used_at IS NULL OR token.last_used_at<NOW()-INTERVAL '5 minutes')
  RETURNING token.id
)
SELECT token_id,id,username,display_name,role,scopes,project_scopes,stack_scopes,resource_scoped FROM candidate`

func parseRoleScopeMap(raw string) map[int64]access.Role {
	values := map[string]string{}
	_ = json.Unmarshal([]byte(raw), &values)
	output := make(map[int64]access.Role, len(values))
	for key, value := range values {
		id, err := strconv.ParseInt(key, 10, 64)
		role, ok := access.ParseRole(value)
		if err == nil && id > 0 && ok {
			output[id] = role
		}
	}
	return output
}

func (s *Service) resolveToken(ctx context.Context, token, scope string) (access.Principal, error) {
	var p access.Principal
	var role, scopesJSON, projectScopesJSON, stackScopesJSON string
	err := s.pool.QueryRow(ctx, resolveTokenQuery, token, scope).Scan(
		&p.TokenID, &p.ID, &p.Username, &p.DisplayName, &role, &scopesJSON,
		&projectScopesJSON, &stackScopesJSON, &p.ResourceScoped,
	)
	if err != nil {
		return p, err
	}
	parsed, ok := access.ParseRole(role)
	if !ok {
		return p, fmt.Errorf("invalid role")
	}
	p.Role = parsed
	p.APIToken = true
	p.TokenScopes = map[string]bool{}
	var scopes []string
	_ = json.Unmarshal([]byte(scopesJSON), &scopes)
	for _, current := range scopes {
		p.TokenScopes[current] = true
	}
	p.ProjectScopes = parseRoleScopeMap(projectScopesJSON)
	p.StackScopes = parseRoleScopeMap(stackScopesJSON)
	return p, nil
}

func requiredScope(r *http.Request) string {
	write := r.Method != http.MethodGet && r.Method != http.MethodHead && r.Method != http.MethodOptions
	p := r.URL.Path
	switch {
	case strings.HasPrefix(p, "/api/mcp"):
		return "mcp:invoke"
	case strings.Contains(p, "/integrations") && strings.HasPrefix(p, "/api/v1/"):
		return "integrations:manage"
	case strings.Contains(p, "/webhooks") && strings.HasPrefix(p, "/api/v1/"):
		return "webhooks:manage"
	case strings.Contains(p, "/deployments") && strings.HasPrefix(p, "/api/v1/"):
		if write {
			return "deployments:write"
		}
		return "deployments:read"
	case strings.Contains(p, "/stacks") && strings.HasPrefix(p, "/api/v1/projects/"):
		return "stacks:read"
	case strings.HasPrefix(p, "/api/v1/projects"):
		return "projects:read"
	case strings.HasPrefix(p, "/api/docker"):
		if write {
			return "docker:write"
		}
		return "docker:read"
	case strings.HasPrefix(p, "/api/files") || strings.HasPrefix(p, "/api/file-shares") || strings.HasPrefix(p, "/api/drive"):
		if write {
			return "files:write"
		}
		return "files:read"
	case strings.HasPrefix(p, "/api/users") || strings.HasPrefix(p, "/api/sites"):
		return "users:manage"
	case strings.HasPrefix(p, "/api/settings"):
		if write {
			return "settings:manage"
		}
		return "settings:read"
	case strings.HasPrefix(p, "/api/security"):
		if write {
			return "security:manage"
		}
		return "security:read"
	case strings.HasPrefix(p, "/api/audit"):
		return "audit:read"
	}
	return "read"
}
func dangerous(r *http.Request) bool {
	if r.Method == http.MethodGet || r.Method == http.MethodHead || r.Method == http.MethodOptions {
		return false
	}
	p := r.URL.Path
	if p == "/api/auth/login" || p == "/api/auth/logout" || p == "/api/security/reauth" || p == "/api/security/notifications/read" {
		return false
	}
	if strings.HasPrefix(p, "/api/docker") || strings.HasPrefix(p, "/api/users") || strings.HasPrefix(p, "/api/sites") || strings.HasPrefix(p, "/api/settings") || strings.HasPrefix(p, "/api/security/tokens") || strings.HasPrefix(p, "/api/security/allowlist") || strings.HasPrefix(p, "/api/security/vault") || strings.HasPrefix(p, "/api/security/sessions/revoke") {
		return true
	}
	if strings.HasPrefix(p, "/api/files") && (r.Method == http.MethodDelete || r.Method == http.MethodPut) {
		return true
	}
	return strings.HasPrefix(p, "/api/file-shares") && r.Method == http.MethodDelete
}
func (s *Service) recentlyReauthenticated(ctx context.Context, sessionID string) (bool, error) {
	var ok bool
	err := s.pool.QueryRow(ctx, `SELECT reauthenticated_at IS NOT NULL AND reauthenticated_at>=NOW()-($2::bigint*INTERVAL '1 second') FROM account_sessions WHERE session_key=$1::uuid`, sessionID, int64(s.cfg.Security.ReauthenticationWindow().Seconds())).Scan(&ok)
	return ok, err
}

func (s *Service) OptionalPrincipal(r *http.Request) (access.Principal, bool, error) {
	authorization := r.Header.Get("Authorization")
	_, cookieErr := r.Cookie(CookieName)
	if !strings.HasPrefix(authorization, "Bearer ") && errors.Is(cookieErr, http.ErrNoCookie) {
		return access.Principal{}, false, nil
	}
	principal, err := s.ResolveRequest(r, false, false)
	if err != nil {
		var appError *httpx.Error
		if errors.As(err, &appError) && appError.Status == http.StatusUnauthorized {
			return access.Principal{}, false, nil
		}
		return access.Principal{}, false, err
	}
	return principal, true, nil
}

func (s *Service) ResolveRequest(r *http.Request, admin bool, enforceDangerous bool) (access.Principal, error) {
	var principal access.Principal
	var err error
	apiToken := false
	authorization := r.Header.Get("Authorization")
	if strings.HasPrefix(authorization, "Bearer ") {
		apiToken = true
		principal, err = s.resolveToken(r.Context(), strings.TrimSpace(strings.TrimPrefix(authorization, "Bearer ")), requiredScope(r))
	} else {
		cookie, cookieErr := r.Cookie(CookieName)
		if cookieErr != nil {
			return principal, httpx.Unauthorized("Bạn cần đăng nhập để tiếp tục.")
		}
		principal, err = s.resolveSession(r.Context(), cookie.Value)
	}
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			if apiToken {
				return principal, httpx.Unauthorized("API token không hợp lệ, hết hạn hoặc thiếu phạm vi quyền.")
			}
			return principal, httpx.Unauthorized("Bạn cần đăng nhập để tiếp tục.")
		}
		return principal, httpx.ServiceUnavailable("Không thể xác thực phiên đăng nhập.", err)
	}
	if principal.Role == access.RoleAdmin {
		allowed, allowErr := s.adminIPAllowed(r.Context(), httpx.ClientIP(r, s.cfg.Security.TrustProxyHeaders))
		if allowErr != nil {
			return principal, httpx.ServiceUnavailable("Không thể kiểm tra allowlist quản trị viên.", allowErr)
		}
		if !allowed {
			return principal, httpx.Unauthorized("Bạn cần đăng nhập để tiếp tục.")
		}
	}
	if admin && !principal.Role.ManageUsers() {
		return principal, httpx.Forbidden("Chức năng này chỉ dành cho quản trị viên.")
	}
	if enforceDangerous && !principal.APIToken && dangerous(r) {
		ok, checkErr := s.recentlyReauthenticated(r.Context(), principal.SessionID)
		if checkErr != nil {
			return principal, httpx.ServiceUnavailable("Không thể xác minh trạng thái bảo mật.", checkErr)
		}
		if !ok {
			return principal, &httpx.Error{
				Status:  428,
				Message: "Vui lòng nhập lại mật khẩu trước khi thực hiện thao tác nguy hiểm.",
				Code:    "reauth_required",
				Fields:  map[string]any{"reauthRequired": true},
			}
		}
	}
	return principal, nil
}

func (s *Service) Authorize(handler httpx.Handler, admin bool) http.Handler {
	return httpx.Adapt(func(w http.ResponseWriter, r *http.Request) error {
		principal, err := s.ResolveRequest(r, admin, true)
		if err != nil {
			return err
		}
		if !principal.APIToken {
			if err := validateUnsafeRequestOrigin(r, s.cfg.Security.TrustProxyHeaders); err != nil {
				return err
			}
		}
		return handler(w, r.WithContext(access.WithPrincipal(r.Context(), principal)))
	})
}

func validateUnsafeRequestOrigin(r *http.Request, trustProxy bool) error {
	if r.Method == http.MethodGet || r.Method == http.MethodHead || r.Method == http.MethodOptions {
		return nil
	}
	if strings.EqualFold(strings.TrimSpace(r.Header.Get("Sec-Fetch-Site")), "cross-site") {
		return httpx.Forbidden("Yêu cầu khác nguồn đã bị từ chối.")
	}
	expected := requestOrigin(r, trustProxy)
	if origin := strings.TrimSpace(r.Header.Get("Origin")); origin != "" {
		if origin == "null" || !sameOrigin(origin, expected) {
			return httpx.Forbidden("Yêu cầu khác nguồn đã bị từ chối.")
		}
		return nil
	}
	if referer := strings.TrimSpace(r.Header.Get("Referer")); referer != "" && !sameOrigin(referer, expected) {
		return httpx.Forbidden("Yêu cầu khác nguồn đã bị từ chối.")
	}
	return nil
}

func requestOrigin(r *http.Request, trustProxy bool) string {
	scheme := "http"
	if r.TLS != nil {
		scheme = "https"
	}
	host := r.Host
	if trustProxy {
		if forwarded := strings.ToLower(strings.TrimSpace(strings.Split(r.Header.Get("X-Forwarded-Proto"), ",")[0])); forwarded == "http" || forwarded == "https" {
			scheme = forwarded
		}
		if forwardedHost := strings.TrimSpace(strings.Split(r.Header.Get("X-Forwarded-Host"), ",")[0]); forwardedHost != "" {
			host = forwardedHost
		}
	}
	return scheme + "://" + strings.ToLower(host)
}

func sameOrigin(value, expected string) bool {
	parsed, err := url.Parse(value)
	if err != nil || parsed.Scheme == "" || parsed.Host == "" {
		return false
	}
	return strings.EqualFold(parsed.Scheme+"://"+parsed.Host, expected)
}

func (s *Service) Register(mux *http.ServeMux) {
	mux.HandleFunc("POST /api/auth/login", httpx.Adapt(s.login))
	mux.Handle("POST /api/auth/logout", s.Authorize(s.logout, false))
	mux.Handle("GET /api/auth/me", s.Authorize(s.me, false))
}

type loginInput struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

func (s *Service) sessionCookie(value string, maxAge int, expires time.Time) *http.Cookie {
	return &http.Cookie{
		Name: CookieName, Value: value, Path: "/", HttpOnly: true,
		Secure: s.cfg.Security.SecureCookies, SameSite: http.SameSiteLaxMode,
		MaxAge: maxAge, Expires: expires,
	}
}

func (s *Service) login(w http.ResponseWriter, r *http.Request) error {
	var input loginInput
	if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil {
		return err
	}
	username, err := httpx.RequireString(input.Username, 32, "Vui lòng nhập tên đăng nhập và mật khẩu.")
	if err != nil {
		return err
	}
	password, err := httpx.RequireString(input.Password, 256, "Vui lòng nhập tên đăng nhập và mật khẩu.")
	if err != nil {
		return err
	}
	ip := httpx.ClientIP(r, s.cfg.Security.TrustProxyHeaders)
	now := time.Now()
	ipKey := "ip:" + ip
	userKey := "user:" + strings.ToLower(username)
	ipAllowed, ipRetry := s.loginIPAttempts.Allowed(now, ipKey)
	userAllowed, userRetry := s.loginUserAttempts.Allowed(now, userKey)
	if !ipAllowed || !userAllowed {
		retryAfter := max(ipRetry, userRetry)
		seconds := max(1, int((retryAfter+time.Second-1)/time.Second))
		w.Header().Set("Retry-After", strconv.Itoa(seconds))
		return &httpx.Error{Status: http.StatusTooManyRequests, Message: "Bạn đã thử đăng nhập quá nhiều lần. Vui lòng thử lại sau.", Code: "rate_limited"}
	}
	p, err := s.authenticate(r.Context(), username, password)
	if errors.Is(err, pgx.ErrNoRows) {
		s.loginIPAttempts.Failed(now, ipKey)
		s.loginUserAttempts.Failed(now, userKey)
		return httpx.Unauthorized("Tên đăng nhập hoặc mật khẩu không đúng.")
	}
	if err != nil {
		return httpx.ServiceUnavailable("Không thể kết nối database.", err)
	}
	// Keep the per-IP failure budget until its window expires so a valid
	// account cannot be used to reset brute-force attempts against others.
	s.loginUserAttempts.Clear(userKey)
	if p.Role == access.RoleAdmin {
		allowed, err := s.adminIPAllowed(r.Context(), ip)
		if err != nil {
			return httpx.ServiceUnavailable("Không thể kiểm tra allowlist quản trị viên.", err)
		}
		if !allowed {
			return httpx.Forbidden("Địa chỉ IP hiện tại không nằm trong allowlist quản trị viên.")
		}
	}
	credential, newDevice, err := s.createSession(r.Context(), p, ip, r.UserAgent())
	if err != nil {
		return httpx.ServiceUnavailable("Không thể tạo phiên đăng nhập an toàn.", err)
	}
	http.SetCookie(w, s.sessionCookie(credential.Token, s.cfg.Server.SessionLifetimeSeconds, time.Now().Add(s.cfg.Server.SessionLifetime())))
	p.SessionID = credential.ID
	s.audit.Write(r.Context(), p.ID, "auth.login", "session", map[string]any{"newDevice": newDevice})
	return httpx.OK(w, map[string]any{"user": s.userJSON(p), "newDevice": newDevice})
}
func (s *Service) logout(w http.ResponseWriter, r *http.Request) error {
	p, _ := access.PrincipalFrom(r.Context())
	if p.SessionID != "" {
		_, _ = s.pool.Exec(r.Context(), "UPDATE account_sessions SET revoked_at=COALESCE(revoked_at,NOW()) WHERE session_key=$1::uuid AND user_id=$2", p.SessionID, p.ID)
	}
	http.SetCookie(w, s.sessionCookie("", -1, time.Unix(1, 0)))
	s.audit.Write(r.Context(), p.ID, "auth.logout", "session", nil)
	return httpx.OK(w, map[string]any{"ok": true})
}
func (s *Service) me(w http.ResponseWriter, r *http.Request) error {
	p, _ := access.PrincipalFrom(r.Context())
	return httpx.OK(w, map[string]any{"user": s.userJSON(p)})
}
func (s *Service) VerifyPassword(ctx context.Context, userID int64, password string) (bool, error) {
	var valid bool
	err := s.pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM app_users WHERE id=$1 AND active=TRUE AND password_hash=crypt($2,password_hash))`, userID, password).Scan(&valid)
	return valid, err
}
func (s *Service) MarkReauthenticated(ctx context.Context, sessionID string) error {
	_, err := s.pool.Exec(ctx, "UPDATE account_sessions SET reauthenticated_at=NOW() WHERE session_key=$1::uuid AND revoked_at IS NULL AND expires_at>NOW()", sessionID)
	return err
}
func (s *Service) RotateSession(ctx context.Context, tx pgx.Tx, principal access.Principal) (*http.Cookie, error) {
	if principal.SessionID == "" {
		return nil, fmt.Errorf("session id is empty")
	}
	credential, err := newSessionCredential()
	if err != nil {
		return nil, err
	}
	tag, err := tx.Exec(ctx, `
INSERT INTO account_sessions(session_key,token_hash,user_id,ip_address,user_agent,device_name,created_at,last_seen_at,expires_at,reauthenticated_at)
SELECT $2::uuid,$3,user_id,ip_address,user_agent,device_name,created_at,NOW(),expires_at,reauthenticated_at
FROM account_sessions
WHERE session_key=$1::uuid AND user_id=$4 AND revoked_at IS NULL AND expires_at>NOW()`, principal.SessionID, credential.ID, credential.TokenHash, principal.ID)
	if err != nil {
		return nil, err
	}
	if tag.RowsAffected() != 1 {
		return nil, pgx.ErrNoRows
	}
	if _, err := tx.Exec(ctx, `
INSERT INTO share_unlock_sessions(session_key,share_token,unlocked_at,expires_at)
SELECT $2::uuid,share_token,unlocked_at,expires_at
FROM share_unlock_sessions WHERE session_key=$1::uuid AND expires_at>NOW()
ON CONFLICT(session_key,share_token) DO NOTHING`, principal.SessionID, credential.ID); err != nil {
		return nil, err
	}
	if _, err := tx.Exec(ctx, `UPDATE account_sessions SET revoked_at=NOW() WHERE session_key=$1::uuid`, principal.SessionID); err != nil {
		return nil, err
	}
	return s.sessionCookie(credential.Token, s.cfg.Server.SessionLifetimeSeconds, time.Now().Add(s.cfg.Server.SessionLifetime())), nil
}

func DecodeObject(raw string) map[string]any {
	var v map[string]any
	_ = json.Unmarshal([]byte(raw), &v)
	return v
}

package security

import (
	"context"
	"net/http"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/qunv/remotee/internal/auth"
	"github.com/qunv/remotee/internal/platform/httpx"
)

type Auditor interface {
	Write(context.Context, int64, string, string, any)
	Integrity(context.Context) (map[string]any, error)
}

type Service struct {
	pool          *pgxpool.Pool
	auth          *auth.Service
	audit         Auditor
	secretKey     string
	reauthSeconds int
	trustProxy    bool
}

func New(pool *pgxpool.Pool, authService *auth.Service, audit Auditor, secretKey string, reauthSeconds int, trustProxy bool) *Service {
	return &Service{pool: pool, auth: authService, audit: audit, secretKey: secretKey, reauthSeconds: reauthSeconds, trustProxy: trustProxy}
}

func (s *Service) Register(mux *http.ServeMux, authorize func(httpx.Handler, bool) http.Handler) {
	mux.Handle("POST /api/security/reauth", authorize(s.reauthenticate, false))
	mux.Handle("GET /api/security/sessions", authorize(s.listSessions, false))
	mux.Handle("DELETE /api/security/sessions", authorize(s.revokeSession, false))
	mux.Handle("POST /api/security/sessions/revoke-others", authorize(s.revokeOthers, false))
	mux.Handle("GET /api/security/notifications", authorize(s.listNotifications, false))
	mux.Handle("POST /api/security/notifications/read", authorize(s.markNotificationsRead, false))
	mux.Handle("GET /api/security/tokens", authorize(s.listTokens, false))
	mux.Handle("GET /api/security/token-scopes", authorize(s.tokenScopeOptions, false))
	mux.Handle("POST /api/security/tokens", authorize(s.createToken, false))
	mux.Handle("DELETE /api/security/tokens/{id}", authorize(s.revokeToken, false))
	mux.Handle("GET /api/security/allowlist", authorize(s.listAllowlist, true))
	mux.Handle("POST /api/security/allowlist", authorize(s.createAllowlist, true))
	mux.Handle("DELETE /api/security/allowlist/{id}", authorize(s.deleteAllowlist, true))
	mux.Handle("GET /api/security/vault", authorize(s.listVault, true))
	mux.Handle("POST /api/security/vault", authorize(s.upsertVault, true))
	mux.Handle("DELETE /api/security/vault/{id}", authorize(s.deleteVault, true))
	mux.Handle("GET /api/security/audit-integrity", authorize(s.auditIntegrity, true))
}

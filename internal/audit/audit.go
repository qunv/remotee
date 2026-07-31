package audit

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/qunv/remotee/internal/access"
	"github.com/qunv/remotee/internal/platform/httpx"
	platformi18n "github.com/qunv/remotee/internal/platform/i18n"
)

type Event struct {
	ID        int64  `json:"id"`
	Actor     string `json:"actor"`
	Action    string `json:"action"`
	Target    string `json:"target"`
	Details   any    `json:"details,omitempty"`
	CreatedAt string `json:"createdAt"`
}
type Service struct {
	pool   *pgxpool.Pool
	logger *slog.Logger
}

func New(pool *pgxpool.Pool, logger *slog.Logger) *Service {
	return &Service{pool: pool, logger: logger}
}
func (s *Service) Write(ctx context.Context, actorID int64, action, target string, details any) {
	data := []byte(`{}`)
	if details != nil {
		if encoded, err := json.Marshal(details); err == nil {
			data = encoded
		}
	}
	writeCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Second)
	defer cancel()
	if _, err := s.pool.Exec(writeCtx, "SELECT append_audit_log($1,$2,$3,$4::jsonb)", actorID, action, target, string(data)); err != nil {
		s.logger.Warn("write audit failed", "action", action, "error", err)
	}
}
func (s *Service) List(ctx context.Context) ([]Event, error) {
	rows, err := s.pool.Query(ctx, `SELECT audit_logs.id,COALESCE(app_users.username,''),action,target,details::text,audit_logs.created_at::text FROM audit_logs LEFT JOIN app_users ON app_users.id=audit_logs.actor_id ORDER BY audit_logs.created_at DESC LIMIT 20`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := make([]Event, 0)
	for rows.Next() {
		var e Event
		var raw string
		if err := rows.Scan(&e.ID, &e.Actor, &e.Action, &e.Target, &raw, &e.CreatedAt); err != nil {
			return nil, err
		}
		_ = json.Unmarshal([]byte(raw), &e.Details)
		items = append(items, e)
	}
	return items, rows.Err()
}
func (s *Service) Register(mux *http.ServeMux, authorize func(httpx.Handler, bool) http.Handler) {
	mux.Handle("GET /api/audit", authorize(func(w http.ResponseWriter, r *http.Request) error {
		p, _ := access.PrincipalFrom(r.Context())
		if !p.Role.ManageUsers() {
			return httpx.Forbidden(platformi18n.Text(r, "audit.adminOnly"))
		}
		items, err := s.List(r.Context())
		if err != nil {
			return httpx.ServiceUnavailable(platformi18n.Text(r, "audit.readFailed"), err)
		}
		for index := range items {
			if items[index].Actor == "" {
				items[index].Actor = platformi18n.Text(r, "audit.deletedUser")
			}
		}
		return httpx.OK(w, map[string]any{"items": items})
	}, true))
}
func (s *Service) Integrity(ctx context.Context) (map[string]any, error) {
	var valid bool
	var count int64
	var head string
	err := s.pool.QueryRow(ctx, `WITH chained AS (SELECT id,actor_id,action,target,details,created_at,previous_hash,entry_hash,COALESCE(LAG(entry_hash) OVER(ORDER BY id),repeat('0',64)) expected_previous FROM audit_logs) SELECT NOT EXISTS(SELECT 1 FROM chained WHERE previous_hash<>expected_previous OR entry_hash<>encode(digest(expected_previous||'|'||id::text||'|'||COALESCE(actor_id::text,'')||'|'||action||'|'||target||'|'||details::text||'|'||created_at::text,'sha256'),'hex')),COUNT(*)::bigint,COALESCE((SELECT entry_hash FROM audit_logs ORDER BY id DESC LIMIT 1),repeat('0',64)) FROM audit_logs`).Scan(&valid, &count, &head)
	if err != nil {
		return nil, fmt.Errorf("verify audit: %w", err)
	}
	return map[string]any{"valid": valid, "entryCount": count, "headHash": head}, nil
}

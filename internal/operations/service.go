package operations

import (
	"net/http"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/qunv/server-manager/remotee/internal/platform/buildinfo"
	"github.com/qunv/server-manager/remotee/internal/platform/httpx"
	"github.com/qunv/server-manager/remotee/internal/platform/observability"
)

type Service struct {
	pool     *pgxpool.Pool
	registry *observability.Registry
}

func New(pool *pgxpool.Pool, registry *observability.Registry) *Service {
	return &Service{pool: pool, registry: registry}
}

func (s *Service) Register(mux *http.ServeMux, authorize func(httpx.Handler, bool) http.Handler) {
	mux.Handle("GET /api/system/operations", authorize(s.snapshot, true))
}

func (s *Service) snapshot(w http.ResponseWriter, _ *http.Request) error {
	pool := s.pool.Stat()
	return httpx.OK(w, map[string]any{
		"build":   buildinfo.Current(),
		"process": s.registry.Snapshot(),
		"database": map[string]any{
			"maxConnections":          pool.MaxConns(),
			"totalConnections":        pool.TotalConns(),
			"acquiredConnections":     pool.AcquiredConns(),
			"idleConnections":         pool.IdleConns(),
			"constructingConnections": pool.ConstructingConns(),
			"acquireCount":            pool.AcquireCount(),
			"emptyAcquireCount":       pool.EmptyAcquireCount(),
			"canceledAcquireCount":    pool.CanceledAcquireCount(),
			"newConnectionsCount":     pool.NewConnsCount(),
		},
	})
}

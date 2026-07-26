package systemmetrics

import (
	"context"
	"log/slog"
	"net/http"
	"sync"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/qunv/server-manager/remotee/internal/platform/httpx"
	platformmetrics "github.com/qunv/server-manager/remotee/internal/platform/metrics"
)

const (
	sampleInterval = 5 * time.Second
	historyWindow  = 3 * time.Hour
)

type Service struct {
	pool    *pgxpool.Pool
	sampler *platformmetrics.Sampler
	logger  *slog.Logger

	mu     sync.RWMutex
	latest *platformmetrics.Snapshot
}

func New(pool *pgxpool.Pool, sampler *platformmetrics.Sampler, logger *slog.Logger) *Service {
	return &Service{pool: pool, sampler: sampler, logger: logger}
}

func (s *Service) Register(mux *http.ServeMux, authorize func(httpx.Handler, bool) http.Handler) {
	mux.Handle("GET /api/system/metrics", authorize(s.current, false))
	mux.Handle("GET /api/system/metrics/history", authorize(s.history, false))
}

func (s *Service) Start(ctx context.Context) {
	s.collectAndPersist(ctx)
	go func() {
		ticker := time.NewTicker(sampleInterval)
		defer ticker.Stop()
		defer func() {
			if recovered := recover(); recovered != nil {
				s.logger.Error("system metrics worker panic", "panic", recovered)
			}
		}()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				s.collectAndPersist(ctx)
			}
		}
	}()
}

func (s *Service) collectAndPersist(ctx context.Context) {
	snapshot := s.sampler.Collect()
	s.mu.Lock()
	s.latest = &snapshot
	s.mu.Unlock()
	if !snapshot.Available {
		return
	}
	persistCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Second)
	defer cancel()
	const bucketMilliseconds = int64(5000)
	bucket := snapshot.SampledAt / bucketMilliseconds
	_, err := s.pool.Exec(persistCtx, `
WITH pruned AS (
  DELETE FROM system_metric_samples WHERE sampled_at < NOW() - INTERVAL '3 hours'
), saved AS (
  INSERT INTO system_metric_samples
    (sample_bucket,sampled_at,cpu_usage,memory_usage,disk_load,received_bytes_per_second,transmitted_bytes_per_second)
  VALUES ($1,TO_TIMESTAMP($2::double precision / 1000.0),$3,$4,$5,$6,$7)
  ON CONFLICT(sample_bucket) DO UPDATE SET
    sampled_at=EXCLUDED.sampled_at,cpu_usage=EXCLUDED.cpu_usage,
    memory_usage=EXCLUDED.memory_usage,disk_load=EXCLUDED.disk_load,
    received_bytes_per_second=EXCLUDED.received_bytes_per_second,
    transmitted_bytes_per_second=EXCLUDED.transmitted_bytes_per_second
  RETURNING sample_bucket
) SELECT sample_bucket FROM saved`, bucket, snapshot.SampledAt, snapshot.CPU.UsagePercent,
		snapshot.Memory.UsagePercent, snapshot.Disk.LoadPercent,
		snapshot.Network.ReceivedBytesPerSecond, snapshot.Network.TransmittedBytesPerSecond)
	if err != nil {
		s.logger.Warn("persist system metrics failed", "error", err)
	}
}

func (s *Service) current(w http.ResponseWriter, r *http.Request) error {
	s.mu.RLock()
	latest := s.latest
	s.mu.RUnlock()
	if latest == nil {
		snapshot := s.sampler.Collect()
		latest = &snapshot
		s.mu.Lock()
		s.latest = latest
		s.mu.Unlock()
	}
	return httpx.OK(w, latest)
}

type historyItem struct {
	SampledAt       int64   `json:"sampledAt"`
	CPU             float64 `json:"cpu"`
	Memory          float64 `json:"memory"`
	Disk            float64 `json:"disk"`
	ReceivedRate    int64   `json:"receivedRate"`
	TransmittedRate int64   `json:"transmittedRate"`
}

func (s *Service) history(w http.ResponseWriter, r *http.Request) error {
	queryCtx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()
	rows, err := s.pool.Query(queryCtx, `
WITH pruned AS (
  DELETE FROM system_metric_samples WHERE sampled_at < NOW() - INTERVAL '3 hours' RETURNING 1
)
SELECT (EXTRACT(EPOCH FROM sampled_at) * 1000)::bigint,
       cpu_usage,memory_usage,disk_load,received_bytes_per_second,transmitted_bytes_per_second,
       (SELECT COUNT(*) FROM pruned)
FROM system_metric_samples
WHERE sampled_at >= NOW() - INTERVAL '3 hours'
ORDER BY sampled_at`)
	if err != nil {
		return httpx.ServiceUnavailable("Không thể tải lịch sử dữ liệu giám sát.", err)
	}
	defer rows.Close()
	items := make([]historyItem, 0)
	for rows.Next() {
		var item historyItem
		var ignored int64
		if err := rows.Scan(&item.SampledAt, &item.CPU, &item.Memory, &item.Disk, &item.ReceivedRate, &item.TransmittedRate, &ignored); err != nil {
			return httpx.ServiceUnavailable("Không thể tải lịch sử dữ liệu giám sát.", err)
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return httpx.ServiceUnavailable("Không thể tải lịch sử dữ liệu giám sát.", err)
	}
	return httpx.OK(w, map[string]any{"windowSeconds": int(historyWindow.Seconds()), "items": items})
}

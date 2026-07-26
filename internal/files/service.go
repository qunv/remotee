package files

import (
	"context"
	"log/slog"
	"net/http"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/qunv/server-manager/remotee/internal/platform/config"
	"github.com/qunv/server-manager/remotee/internal/platform/httpx"
	"github.com/qunv/server-manager/remotee/internal/privatedrive"
)

//go:generate python3 ../../tools/generate_text_contract.py

type Auditor interface {
	Write(context.Context, int64, string, string, any)
}

type Service struct {
	pool           *pgxpool.Pool
	volumes        *volumeManager
	indexer        *indexer
	drive          *privatedrive.Store
	audit          Auditor
	logger         *slog.Logger
	maxUploadBytes int64
	archives       *archiveManager
}

func New(pool *pgxpool.Pool, cfg config.FilesConfig, logger *slog.Logger, audit Auditor, drive *privatedrive.Store) *Service {
	return &Service{
		pool: pool, volumes: newVolumeManager(cfg.Root, cfg.RemovableRoots),
		indexer: newIndexer(pool, cfg, logger), drive: drive, audit: audit, logger: logger,
		maxUploadBytes: cfg.MaxUploadBytes, archives: newArchiveManager(),
	}
}

func (s *Service) Start(ctx context.Context) {
	s.indexer.start(ctx)
	s.archives.startLifecycle(ctx)
}

func (s *Service) Register(mux *http.ServeMux, authorize func(httpx.Handler, bool) http.Handler) {
	mux.Handle("GET /api/storage/volumes", authorize(s.listVolumes, false))
	mux.Handle("GET /api/files/index/status", authorize(s.indexStatus, false))
	mux.Handle("POST /api/files/index/rebuild", authorize(s.rebuildIndex, false))
	mux.Handle("GET /api/files/search", authorize(s.search, false))
	mux.Handle("GET /api/files", authorize(s.list, false))
	mux.Handle("PUT /api/files", authorize(s.rename, false))
	mux.Handle("DELETE /api/files", authorize(s.delete, false))
	mux.Handle("POST /api/files/move", authorize(s.move, false))
	mux.Handle("POST /api/files/copy", authorize(s.copy, false))
	mux.Handle("POST /api/files/directories", authorize(s.createDirectory, false))
	mux.Handle("POST /api/files/upload", authorize(s.upload, false))
	mux.Handle("GET /api/files/info", authorize(s.info, false))
	mux.Handle("GET /api/files/text", authorize(s.getText, false))
	mux.Handle("PUT /api/files/text", authorize(s.putText, false))
	mux.Handle("GET /api/files/video-progress", authorize(s.getVideoProgress, false))
	mux.Handle("PUT /api/files/video-progress", authorize(s.putVideoProgress, false))
	mux.Handle("GET /api/files/media", authorize(s.media, false))
	mux.Handle("GET /api/files/download", authorize(s.download, false))
	mux.Handle("POST /api/files/archive", authorize(s.startArchive, false))
	mux.Handle("GET /api/files/archive/{id}", authorize(s.archiveStatus, false))
	mux.Handle("DELETE /api/files/archive/{id}", authorize(s.cancelArchive, false))
	mux.Handle("GET /api/files/archive/{id}/download", authorize(s.downloadArchive, false))
	mux.Handle("GET /api/files/drag-download", authorize(s.dragDownload, false))
}

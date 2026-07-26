package files

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"runtime/debug"
	"strings"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/qunv/server-manager/remotee/internal/access"
	"github.com/qunv/server-manager/remotee/internal/platform/config"
	"github.com/qunv/server-manager/remotee/internal/platform/httpx"
)

type fileIndexEntry struct {
	RelativePath string `json:"relative_path"`
	ParentPath   string `json:"parent_path"`
	Name         string `json:"name"`
	Extension    string `json:"extension"`
	MimeGroup    string `json:"mime_group"`
	Directory    bool   `json:"is_directory"`
	Size         int64  `json:"size_bytes"`
	ModifiedAt   int64  `json:"modified_at"`
	DeviceID     int64  `json:"device_id"`
	Inode        int64  `json:"inode"`
}

type indexer struct {
	pool      *pgxpool.Pool
	root      string
	batchSize int
	ignored   map[string]struct{}
	refresh   time.Duration
	logger    *slog.Logger
	requests  chan struct{}
}

func newIndexer(pool *pgxpool.Pool, cfg config.FilesConfig, logger *slog.Logger) *indexer {
	ignored := make(map[string]struct{}, len(cfg.IndexIgnoredNames)+2)
	for _, name := range cfg.IndexIgnoredNames {
		ignored[name] = struct{}{}
	}
	ignored[reservedChatStorage] = struct{}{}
	ignored[reservedDriveStorage] = struct{}{}
	return &indexer{
		pool: pool, root: cfg.Root, batchSize: max(cfg.IndexBatchSize, 1), ignored: ignored,
		refresh: cfg.IndexRefreshInterval(), logger: logger, requests: make(chan struct{}, 1),
	}
}

func (i *indexer) start(ctx context.Context) {
	go i.run(ctx)
}

func (i *indexer) request() {
	select {
	case i.requests <- struct{}{}:
	default:
	}
}

func (i *indexer) run(ctx context.Context) {
	defer func() {
		if recovered := recover(); recovered != nil {
			i.logger.Error("file index worker panic", "panic", recovered, "stack", string(debug.Stack()))
		}
	}()
	startup := time.NewTimer(2 * time.Second)
	defer startup.Stop()
	ticker := time.NewTicker(i.refresh)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-startup.C:
			if !i.indexReady(ctx) {
				i.request()
			}
		case <-ticker.C:
			i.request()
		case <-i.requests:
			i.safeScan(ctx)
		}
	}
}

func (i *indexer) safeScan(ctx context.Context) {
	defer func() {
		if recovered := recover(); recovered != nil {
			i.logger.Error("file index scan panic", "panic", recovered, "stack", string(debug.Stack()))
		}
	}()
	if err := i.scan(ctx); err != nil && !errors.Is(err, context.Canceled) {
		i.logger.Error("file index scan failed", "error", err)
	}
}

func (i *indexer) indexReady(ctx context.Context) bool {
	queryCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	var ready bool
	if err := i.pool.QueryRow(queryCtx, `SELECT COALESCE((SELECT status='ready' FROM file_index_state WHERE volume_id='samba'),FALSE)`).Scan(&ready); err != nil {
		return false
	}
	return ready
}

func (i *indexer) scan(ctx context.Context) error {
	root, err := filepath.Abs(i.root)
	if err != nil {
		return err
	}
	root, err = filepath.EvalSymlinks(filepath.Clean(root))
	if err != nil {
		return fmt.Errorf("resolve index root: %w", err)
	}
	info, err := os.Stat(root)
	if err != nil || !info.IsDir() {
		return fmt.Errorf("index root is unavailable")
	}
	generation := time.Now().UnixMilli()
	if _, err := i.pool.Exec(ctx, `
INSERT INTO file_index_state(volume_id,status,generation,scanned_entries,error_message,started_at,completed_at,updated_at)
VALUES('samba','indexing',$1,0,'',NOW(),NULL,NOW())
ON CONFLICT(volume_id) DO UPDATE SET status='indexing',generation=EXCLUDED.generation,
scanned_entries=0,error_message='',started_at=NOW(),completed_at=NULL,updated_at=NOW()`, generation); err != nil {
		return fmt.Errorf("begin file index scan: %w", err)
	}

	started := time.Now()
	scanned := int64(0)
	batch := make([]fileIndexEntry, 0, i.batchSize)
	walkErr := filepath.WalkDir(root, func(path string, entry os.DirEntry, walkErr error) error {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if walkErr != nil {
			i.logger.Warn("skip unreadable file index path", "path", path, "error", walkErr)
			if entry != nil && entry.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		if path == root {
			return nil
		}
		if _, ignored := i.ignored[entry.Name()]; ignored && entry.IsDir() {
			return filepath.SkipDir
		}
		item, ok := indexEntry(root, path, entry)
		if !ok {
			if entry.Type()&os.ModeSymlink != 0 && entry.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		batch = append(batch, item)
		scanned++
		if len(batch) >= i.batchSize {
			if err := i.writeBatch(ctx, generation, batch); err != nil {
				return err
			}
			batch = batch[:0]
			if scanned%50000 < int64(i.batchSize) {
				i.logger.Info("file index progress", "entries", scanned)
			}
		}
		return nil
	})
	if walkErr != nil {
		if !errors.Is(walkErr, context.Canceled) {
			i.fail(ctx, generation, walkErr)
		}
		return walkErr
	}
	if len(batch) > 0 {
		if err := i.writeBatch(ctx, generation, batch); err != nil {
			i.fail(ctx, generation, err)
			return err
		}
	}
	if err := i.complete(ctx, generation, scanned); err != nil {
		i.fail(ctx, generation, err)
		return err
	}
	i.logger.Info("file index ready", "entries", scanned, "duration_ms", time.Since(started).Milliseconds())
	return nil
}

func indexEntry(root, path string, entry os.DirEntry) (fileIndexEntry, bool) {
	info, err := os.Lstat(path)
	if err != nil || info.Mode()&os.ModeSymlink != 0 || (!info.IsDir() && !info.Mode().IsRegular()) {
		return fileIndexEntry{}, false
	}
	relative, err := filepath.Rel(root, path)
	if err != nil || relative == "." || strings.HasPrefix(relative, ".."+string(filepath.Separator)) {
		return fileIndexEntry{}, false
	}
	metadata, ok := info.Sys().(*syscall.Stat_t)
	if !ok {
		return fileIndexEntry{}, false
	}
	size := int64(0)
	if info.Mode().IsRegular() && info.Size() > 0 {
		size = info.Size()
	}
	extension := ""
	if !info.IsDir() {
		extension = strings.ToLower(filepath.Ext(path))
	}
	parent := filepath.Dir(relative)
	if parent == "." {
		parent = ""
	}
	return fileIndexEntry{
		RelativePath: filepath.ToSlash(relative), ParentPath: filepath.ToSlash(parent),
		Name: entry.Name(), Extension: extension, MimeGroup: indexMimeGroup(extension, info.IsDir()),
		Directory: info.IsDir(), Size: size, ModifiedAt: info.ModTime().Unix(),
		DeviceID: int64(metadata.Dev), Inode: int64(metadata.Ino),
	}, true
}

func (i *indexer) writeBatch(ctx context.Context, generation int64, entries []fileIndexEntry) error {
	data, err := json.Marshal(entries)
	if err != nil {
		return err
	}
	tx, err := i.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if _, err := tx.Exec(ctx, `
WITH incoming AS (
 SELECT * FROM jsonb_to_recordset($3::jsonb) AS item(
 relative_path text,parent_path text,name text,extension text,mime_group text,
 is_directory boolean,size_bytes bigint,modified_at bigint,device_id bigint,inode bigint)
) INSERT INTO file_index(volume_id,relative_path,parent_path,name,extension,mime_group,
is_directory,size_bytes,modified_at,device_id,inode,scan_generation,indexed_at)
SELECT $1,relative_path,parent_path,name,extension,mime_group,is_directory,GREATEST(size_bytes,0),
CASE WHEN modified_at>0 THEN to_timestamp(modified_at) ELSE NULL END,device_id,inode,$2,NOW()
FROM incoming ON CONFLICT(volume_id,relative_path) DO UPDATE SET
parent_path=EXCLUDED.parent_path,name=EXCLUDED.name,extension=EXCLUDED.extension,
mime_group=EXCLUDED.mime_group,is_directory=EXCLUDED.is_directory,size_bytes=EXCLUDED.size_bytes,
modified_at=EXCLUDED.modified_at,device_id=EXCLUDED.device_id,inode=EXCLUDED.inode,
scan_generation=EXCLUDED.scan_generation,indexed_at=NOW()`, "samba", generation, string(data)); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `UPDATE file_index_state SET scanned_entries=scanned_entries+$2,updated_at=NOW() WHERE volume_id=$1 AND generation=$3`, "samba", len(entries), generation); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (i *indexer) complete(ctx context.Context, generation, scanned int64) error {
	tag, err := i.pool.Exec(ctx, `
WITH pruned AS (DELETE FROM file_index WHERE volume_id='samba' AND scan_generation<>$1 RETURNING 1)
UPDATE file_index_state SET status='ready',scanned_entries=$2,error_message='',completed_at=NOW(),updated_at=NOW()
WHERE volume_id='samba' AND generation=$1`, generation, scanned)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return fmt.Errorf("file index generation changed before completion")
	}
	return nil
}

func (i *indexer) fail(ctx context.Context, generation int64, cause error) {
	failureCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 3*time.Second)
	defer cancel()
	_, _ = i.pool.Exec(failureCtx, `UPDATE file_index_state SET status='error',error_message=left($3,1000),completed_at=NOW(),updated_at=NOW() WHERE volume_id=$1 AND generation=$2`, "samba", generation, cause.Error())
}

func indexMimeGroup(extension string, directory bool) string {
	if directory {
		return "folder"
	}
	switch extension {
	case ".pdf":
		return "pdf"
	case ".doc", ".docx", ".odt", ".rtf":
		return "document"
	case ".xls", ".xlsx", ".ods", ".csv":
		return "spreadsheet"
	case ".ppt", ".pptx", ".odp":
		return "presentation"
	case ".mp3", ".wav", ".flac", ".m4a", ".aac", ".ogg":
		return "audio"
	case ".mp4", ".webm", ".mkv", ".mov", ".avi":
		return "video"
	case ".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg":
		return "image"
	case ".zip", ".rar", ".7z", ".tar", ".gz", ".xz":
		return "archive"
	default:
		return "file"
	}
}

func (s *Service) rebuildIndex(w http.ResponseWriter, r *http.Request) error {
	principal, _ := access.PrincipalFrom(r.Context())
	if !principal.Role.ManageFiles() {
		return httpx.Forbidden("Vai trò hiện tại không được xây dựng lại chỉ mục.")
	}
	s.indexer.request()
	return httpx.JSON(w, http.StatusAccepted, map[string]any{"scheduled": true})
}

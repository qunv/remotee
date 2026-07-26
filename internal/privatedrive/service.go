package privatedrive

import (
	"context"
	"fmt"
	"log/slog"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/qunv/server-manager/remotee/internal/access"
	"github.com/qunv/server-manager/remotee/internal/platform/httpx"
	"github.com/qunv/server-manager/remotee/internal/platform/ratelimit"
)

type Auditor interface {
	Write(context.Context, int64, string, string, any)
}

type Service struct {
	store               *Store
	pool                *pgxpool.Pool
	audit               Auditor
	logger              *slog.Logger
	maxUploadBytes      int64
	officePreviewer     *OfficePreviewer
	trustProxy          bool
	fileRequestAttempts *ratelimit.FailureLimiter
}

func NewService(store *Store, pool *pgxpool.Pool, audit Auditor, logger *slog.Logger, maxUploadBytes int64, officeOptions OfficePreviewOptions, trustProxy bool) *Service {
	return &Service{
		store: store, pool: pool, audit: audit, logger: logger, maxUploadBytes: maxUploadBytes,
		officePreviewer: NewOfficePreviewer(store, officeOptions), trustProxy: trustProxy,
		fileRequestAttempts: ratelimit.NewFailureLimiter(10, 15*time.Minute),
	}
}

func (s *Service) Start(ctx context.Context) {
	if s.officePreviewer != nil {
		s.officePreviewer.Start(ctx)
	}
}

func (s *Service) Register(mux *http.ServeMux, authorize func(httpx.Handler, bool) http.Handler) {
	mux.Handle("GET /api/drive/search", authorize(s.search, false))
	mux.Handle("GET /api/drive/directories", authorize(s.directories, false))
	mux.Handle("GET /api/drive/recent", authorize(s.recent, false))
	mux.Handle("GET /api/drive/tags", authorize(s.listTags, false))
	mux.Handle("GET /api/drive/metadata", authorize(s.metadata, false))
	mux.Handle("PUT /api/drive/star", authorize(s.updateStar, false))
	mux.Handle("PUT /api/drive/tags", authorize(s.updateTags, false))
	mux.Handle("GET /api/drive/trash", authorize(s.listTrash, false))
	mux.Handle("POST /api/drive/trash/restore", authorize(s.restoreTrash, false))
	mux.Handle("DELETE /api/drive/trash", authorize(s.purgeTrash, false))
	mux.Handle("GET /api/drive/versions", authorize(s.listVersions, false))
	mux.Handle("POST /api/drive/versions", authorize(s.createVersion, false))
	mux.Handle("POST /api/drive/versions/restore", authorize(s.restoreVersion, false))
	mux.Handle("GET /api/drive/versions/download", authorize(s.downloadVersion, false))
	mux.Handle("GET /api/drive/checksum", authorize(s.checksum, false))
	mux.Handle("GET /api/drive/duplicates", authorize(s.duplicates, false))
	mux.Handle("GET /api/drive/office-preview", authorize(s.officePreview, false))
	mux.Handle("GET /api/drive/file-requests", authorize(s.listFileRequests, false))
	mux.Handle("POST /api/drive/file-requests", authorize(s.createFileRequest, false))
	mux.Handle("DELETE /api/drive/file-requests", authorize(s.deactivateFileRequest, false))
	mux.HandleFunc("GET /request/{token}", httpx.Adapt(s.publicFileRequest))
	mux.HandleFunc("POST /request/{token}/upload", httpx.Adapt(s.uploadFileRequest))
}

func (s *Service) recent(w http.ResponseWriter, r *http.Request) error {
	principal, _ := access.PrincipalFrom(r.Context())
	items, err := s.store.Recent(r.Context(), principal.ID, 100)
	if err != nil {
		return internalError("Không thể đọc hoạt động gần đây của Private Drive.", err)
	}
	return httpx.OK(w, map[string]any{"items": items})
}

func (s *Service) listTags(w http.ResponseWriter, r *http.Request) error {
	items, err := s.store.ListTags(r.Context())
	if err != nil {
		return internalError("Không thể đọc tag Private Drive.", err)
	}
	return httpx.OK(w, map[string]any{"items": items})
}

func (s *Service) metadata(w http.ResponseWriter, r *http.Request) error {
	target, err := s.store.resolvePath(r.URL.Query().Get("path"), false)
	if err != nil {
		return err
	}
	principal, _ := access.PrincipalFrom(r.Context())
	output, err := s.store.Metadata(r.Context(), principal.ID, target)
	if err != nil {
		return internalError("Không thể đọc metadata Private Drive.", err)
	}
	return httpx.OK(w, output)
}

type starInput struct {
	Path    *string `json:"path"`
	Starred *bool   `json:"starred"`
}

func (s *Service) updateStar(w http.ResponseWriter, r *http.Request) error {
	var input starInput
	if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil || input.Path == nil || input.Starred == nil ||
		*input.Path == "" || len(*input.Path) > maxPathLength {
		return httpx.BadRequest("Dữ liệu đánh dấu sao không hợp lệ.")
	}
	target, err := s.store.resolvePath(*input.Path, false)
	if err != nil {
		return err
	}
	principal, _ := access.PrincipalFrom(r.Context())
	if err := s.store.UpdateStar(r.Context(), actorFrom(principal), target, *input.Starred); err != nil {
		return internalError("Không thể cập nhật đánh dấu sao.", err)
	}
	return httpx.OK(w, map[string]any{"ok": true, "starred": *input.Starred})
}

type tagsInput struct {
	Path *string `json:"path"`
	Tags *[]any  `json:"tags"`
}

func (s *Service) updateTags(w http.ResponseWriter, r *http.Request) error {
	var input tagsInput
	if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil || input.Path == nil || input.Tags == nil ||
		*input.Path == "" || len(*input.Path) > maxPathLength {
		return httpx.BadRequest("Dữ liệu tag không hợp lệ.")
	}
	target, err := s.store.resolvePath(*input.Path, false)
	if err != nil {
		return err
	}
	principal, _ := access.PrincipalFrom(r.Context())
	responseTags, err := s.store.UpdateTags(r.Context(), actorFrom(principal), target, *input.Tags)
	if err != nil {
		return internalError("Không thể cập nhật tag.", err)
	}
	return httpx.OK(w, map[string]any{"ok": true, "tags": responseTags})
}

func (s *Service) listVersions(w http.ResponseWriter, r *http.Request) error {
	target, err := s.regularFile(r.URL.Query().Get("path"))
	if err != nil {
		return err
	}
	items, err := s.store.ListVersions(r.Context(), target)
	if err != nil {
		return internalError("Không thể đọc danh sách phiên bản.", err)
	}
	return httpx.OK(w, map[string]any{"items": items})
}

type versionInput struct {
	Path *string `json:"path"`
}

func (s *Service) createVersion(w http.ResponseWriter, r *http.Request) error {
	principal, _ := access.PrincipalFrom(r.Context())
	if !principal.Role.ManageFiles() {
		return httpx.Forbidden("Bạn không có quyền tạo phiên bản.")
	}
	var input versionInput
	if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil || input.Path == nil ||
		*input.Path == "" || len(*input.Path) > maxPathLength {
		return httpx.BadRequest("Đường dẫn tệp không hợp lệ.")
	}
	target, err := s.regularFile(*input.Path)
	if err != nil {
		return err
	}
	version, err := s.store.CreateVersion(r.Context(), actorFrom(principal), target, "manual")
	if err != nil {
		return internalError("Không thể tạo phiên bản.", err)
	}
	s.auditWrite(r.Context(), principal.ID, "files.version.create", target.Relative, version)
	return httpx.JSON(w, http.StatusCreated, map[string]any{"item": version})
}

type restoreVersionInput struct {
	Path      *string `json:"path"`
	VersionID *string `json:"versionId"`
}

func (s *Service) restoreVersion(w http.ResponseWriter, r *http.Request) error {
	principal, _ := access.PrincipalFrom(r.Context())
	if !principal.Role.ManageFiles() {
		return httpx.Forbidden("Bạn không có quyền khôi phục phiên bản.")
	}
	var input restoreVersionInput
	if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil || input.Path == nil || input.VersionID == nil ||
		*input.Path == "" || len(*input.Path) > maxPathLength || *input.VersionID == "" || len(*input.VersionID) > 64 {
		return httpx.BadRequest("Phiên bản không hợp lệ.")
	}
	target, err := s.store.resolvePath(*input.Path, false)
	if err != nil {
		return err
	}
	item, err := s.store.RestoreVersion(r.Context(), actorFrom(principal), target, *input.VersionID)
	if err != nil {
		return httpx.Conflict(err.Error())
	}
	s.auditWrite(r.Context(), principal.ID, "files.version.restore", target.Relative, item)
	return httpx.OK(w, map[string]any{"ok": true, "item": item})
}

func (s *Service) downloadVersion(w http.ResponseWriter, r *http.Request) error {
	target, err := s.store.resolvePath(r.URL.Query().Get("path"), false)
	if err != nil {
		return err
	}
	versionID := r.URL.Query().Get("versionId")
	path, err := s.store.VersionPath(r.Context(), target, versionID)
	if err != nil {
		return httpx.NotFound(err.Error())
	}
	file, err := os.Open(path)
	if err != nil {
		return httpx.NotFound("Dữ liệu phiên bản không còn tồn tại.")
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil {
		return httpx.NotFound("Dữ liệu phiên bản không còn tồn tại.")
	}
	privateHeaders(w)
	contentType := mime.TypeByExtension(strings.ToLower(filepath.Ext(target.Absolute)))
	if contentType == "" {
		contentType = "application/octet-stream"
	}
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=%q", safeDownloadName(filepath.Base(target.Absolute))))
	http.ServeContent(w, r, filepath.Base(target.Absolute), info.ModTime(), file)
	return nil
}

func (s *Service) checksum(w http.ResponseWriter, r *http.Request) error {
	target, err := s.store.resolvePath(r.URL.Query().Get("path"), false)
	if err != nil {
		return err
	}
	checksum, err := Checksum(r.Context(), target.Absolute)
	if err != nil {
		return httpx.BadRequest(err.Error())
	}
	return httpx.OK(w, map[string]any{
		"algorithm": "SHA-256", "checksum": checksum, "path": target.Relative,
	})
}

func (s *Service) duplicates(w http.ResponseWriter, r *http.Request) error {
	groups, err := s.store.Duplicates(r.Context(), 50000)
	if err != nil {
		return internalError("Không thể kiểm tra file trùng lặp.", err)
	}
	return httpx.OK(w, map[string]any{"groups": groups})
}

func (s *Service) regularFile(path string) (resolvedPath, error) {
	target, err := s.store.resolvePath(path, false)
	if err != nil {
		return resolvedPath{}, err
	}
	info, err := os.Lstat(target.Absolute)
	if err != nil || info.Mode()&os.ModeSymlink != 0 || !info.Mode().IsRegular() {
		return resolvedPath{}, httpx.NotFound("Không tìm thấy tệp.")
	}
	return target, nil
}

func actorFrom(principal access.Principal) Actor {
	return Actor{ID: principal.ID, Username: principal.Username, DisplayName: principal.DisplayName}
}

func (s *Service) auditWrite(ctx context.Context, actorID int64, action, target string, details any) {
	if s.audit != nil {
		s.audit.Write(ctx, actorID, action, target, details)
	}
}

func internalError(message string, err error) error {
	return &httpx.Error{Status: http.StatusInternalServerError, Message: message, Cause: err}
}

func privateHeaders(w http.ResponseWriter) {
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("X-Frame-Options", "DENY")
}

func safeDownloadName(value string) string {
	return strings.Map(func(character rune) rune {
		if character < 32 || character == 127 || character == '"' || character == '\\' {
			return '_'
		}
		return character
	}, value)
}

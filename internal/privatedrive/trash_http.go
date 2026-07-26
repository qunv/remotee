package privatedrive

import (
	"net/http"
	"os"

	"github.com/qunv/server-manager/remotee/internal/access"
	"github.com/qunv/server-manager/remotee/internal/platform/httpx"
)

func (s *Service) listTrash(w http.ResponseWriter, r *http.Request) error {
	items, err := s.store.ListTrash(r.Context())
	if err != nil {
		return internalError("Không thể đọc thùng rác Private Drive.", err)
	}
	return httpx.OK(w, map[string]any{"items": items})
}

type restoreTrashInput struct {
	ID              *string `json:"id"`
	DestinationPath *string `json:"destinationPath"`
}

func (s *Service) restoreTrash(w http.ResponseWriter, r *http.Request) error {
	principal, _ := access.PrincipalFrom(r.Context())
	if !principal.Role.ManageFiles() {
		return httpx.Forbidden("Bạn không có quyền khôi phục file.")
	}
	var input restoreTrashInput
	if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil || input.ID == nil || *input.ID == "" || len(*input.ID) > 64 {
		return httpx.BadRequest("Mã thùng rác không hợp lệ.")
	}
	var destination *resolvedPath
	if input.DestinationPath != nil {
		resolved, err := s.store.resolvePath(*input.DestinationPath, true)
		if err != nil {
			return httpx.BadRequest("Thư mục khôi phục không hợp lệ.")
		}
		info, err := os.Lstat(resolved.Absolute)
		if err != nil || info.Mode()&os.ModeSymlink != 0 || !info.IsDir() {
			return httpx.BadRequest("Thư mục khôi phục không hợp lệ.")
		}
		destination = &resolved
	}
	item, err := s.store.RestoreTrash(r.Context(), actorFrom(principal), *input.ID, destination)
	if err != nil {
		return httpx.Conflict(err.Error())
	}
	target, _ := item["restoredPath"].(string)
	s.auditWrite(r.Context(), principal.ID, "files.restore", target, item)
	return httpx.OK(w, map[string]any{"ok": true, "item": item})
}

func (s *Service) purgeTrash(w http.ResponseWriter, r *http.Request) error {
	principal, _ := access.PrincipalFrom(r.Context())
	if !principal.Role.ManageFiles() {
		return httpx.Forbidden("Bạn không có quyền xoá vĩnh viễn.")
	}
	var id *string
	if value := r.URL.Query().Get("id"); value != "" {
		id = &value
	}
	if err := s.store.PurgeTrash(r.Context(), actorFrom(principal), id); err != nil {
		return httpx.NotFound(err.Error())
	}
	return httpx.OK(w, map[string]any{"ok": true})
}

package files

import (
	"net/http"
	"strconv"

	"github.com/qunv/server-manager/remotee/internal/access"
	"github.com/qunv/server-manager/remotee/internal/platform/httpx"
)

func (s *Service) list(w http.ResponseWriter, r *http.Request) error {
	volume, err := s.volumes.find(requestedVolumeID(r))
	if err != nil {
		return err
	}
	directory, err := resolveDirectory(volume, r.URL.Query().Get("path"))
	if err != nil {
		return err
	}
	limit, offset := listPage(r)
	principal, _ := access.PrincipalFrom(r.Context())
	if volume.ID == "samba" {
		status, statusErr := s.loadIndexStatus(r, volume.ID)
		if statusErr == nil && status.Status == "ready" {
			items, hasMore, queryErr := s.listIndexedDirectory(r, directory.Relative, limit, offset)
			if queryErr == nil {
				return httpx.OK(w, map[string]any{
					"root": volume.Label, "volume": volume.ID, "volumeKind": volume.Kind,
					"path": directory.Relative, "canModify": principal.Role.ManageFiles() && volume.Writable,
					"canShare": principal.Role.ManageFiles(), "items": items,
					"offset": offset, "limit": limit, "hasMore": hasMore,
					"source": "index", "indexUpdatedAt": status.UpdatedAt,
				})
			}
		}
	}
	items, err := listDirectory(directory)
	if err != nil {
		return err
	}
	begin := min(offset, len(items))
	finish := min(begin+limit, len(items))
	page := append([]listedFile(nil), items[begin:finish]...)
	return httpx.OK(w, map[string]any{
		"root": volume.Label, "volume": volume.ID, "volumeKind": volume.Kind,
		"path": directory.Relative, "canModify": principal.Role.ManageFiles() && volume.Writable,
		"canShare": volume.ID == "samba" && principal.Role.ManageFiles(), "items": page,
		"offset": offset, "limit": limit, "hasMore": finish < len(items), "source": "filesystem",
	})
}

func (s *Service) listIndexedDirectory(r *http.Request, parent string, limit, offset int) ([]listedFile, bool, error) {
	rows, err := s.pool.Query(r.Context(), `
SELECT relative_path,name,is_directory,size_bytes,COALESCE(modified_at::text,'')
FROM file_index WHERE volume_id='samba' AND parent_path=$1
ORDER BY is_directory DESC,normalized_name,relative_path
LIMIT $2 OFFSET $3`, parent, limit+1, offset)
	if err != nil {
		return nil, false, err
	}
	defer rows.Close()
	items := make([]listedFile, 0, limit+1)
	for rows.Next() {
		var item listedFile
		var size int64
		if err := rows.Scan(&item.Path, &item.Name, &item.Directory, &size, &item.ModifiedAt); err != nil {
			return nil, false, err
		}
		if size > 0 {
			item.Size = uint64(size)
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return nil, false, err
	}
	hasMore := len(items) > limit
	if hasMore {
		items = items[:limit]
	}
	return items, hasMore, nil
}

func listPage(r *http.Request) (int, int) {
	limit, offset := 1000, 0
	if raw := r.URL.Query().Get("limit"); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil {
			limit = min(max(parsed, 50), 5000)
		}
	}
	if raw := r.URL.Query().Get("offset"); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil {
			offset = max(parsed, 0)
		}
	}
	return limit, offset
}

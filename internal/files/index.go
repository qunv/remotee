package files

import (
	"net/http"
	"strconv"
	"strings"

	"github.com/qunv/server-manager/remotee/internal/platform/httpx"
)

type indexStatus struct {
	Volume         string `json:"volume"`
	Status         string `json:"status"`
	Generation     int64  `json:"generation"`
	ScannedEntries int64  `json:"scannedEntries"`
	Error          string `json:"error"`
	StartedAt      string `json:"startedAt"`
	CompletedAt    string `json:"completedAt"`
	UpdatedAt      string `json:"updatedAt"`
}

type indexItem struct {
	Name       string `json:"name"`
	Path       string `json:"path"`
	Directory  bool   `json:"directory"`
	Size       uint64 `json:"size"`
	ModifiedAt string `json:"modifiedAt"`
	Type       string `json:"type,omitempty"`
}

func (s *Service) loadIndexStatus(r *http.Request, volume string) (indexStatus, error) {
	var status indexStatus
	err := s.pool.QueryRow(r.Context(), `
SELECT $1::text,COALESCE(state.status,'pending')::text,
       COALESCE(state.generation,0),COALESCE(state.scanned_entries,0),
       COALESCE(state.error_message,''),COALESCE(state.started_at::text,''),
       COALESCE(state.completed_at::text,''),COALESCE(state.updated_at::text,'')
FROM (SELECT 1) seed LEFT JOIN file_index_state state ON state.volume_id=$1`, volume).Scan(
		&status.Volume, &status.Status, &status.Generation, &status.ScannedEntries,
		&status.Error, &status.StartedAt, &status.CompletedAt, &status.UpdatedAt,
	)
	return status, err
}

func (s *Service) indexStatus(w http.ResponseWriter, r *http.Request) error {
	status, err := s.loadIndexStatus(r, "samba")
	if err != nil {
		return httpx.ServiceUnavailable("Không thể đọc trạng thái chỉ mục file.", err)
	}
	return httpx.OK(w, status)
}

func (s *Service) search(w http.ResponseWriter, r *http.Request) error {
	query := r.URL.Query().Get("q")
	if len(query) < 2 || len(query) > 160 || hasControlCharacter(query) {
		return httpx.BadRequest("Từ khoá tìm tệp phải có từ 2 đến 160 ký tự.")
	}
	limit := 30
	if raw := r.URL.Query().Get("limit"); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil {
			limit = min(max(parsed, 1), 100)
		}
	}
	status, err := s.loadIndexStatus(r, "samba")
	if err != nil {
		return httpx.ServiceUnavailable("Chỉ mục tìm kiếm chưa khả dụng. Hãy thử lại sau ít phút.", err)
	}
	rows, err := s.pool.Query(r.Context(), `
SELECT relative_path,name,mime_group,is_directory,size_bytes,COALESCE(modified_at::text,'')
FROM file_index WHERE volume_id='samba'
  AND (normalized_name LIKE '%'||lower($1)||'%' OR normalized_path LIKE '%'||lower($1)||'%')
ORDER BY CASE WHEN normalized_name=lower($1) THEN 100
              WHEN normalized_name LIKE lower($1)||'%' THEN 82
              WHEN normalized_name LIKE '%'||lower($1)||'%' THEN 65
              WHEN normalized_path LIKE lower($1)||'%' THEN 52 ELSE 40 END
         + CASE WHEN is_directory THEN 2 ELSE 0 END DESC,
         length(name),normalized_name,relative_path LIMIT $2`, query, limit)
	if err != nil {
		return httpx.ServiceUnavailable("Chỉ mục tìm kiếm chưa khả dụng. Hãy thử lại sau ít phút.", err)
	}
	defer rows.Close()
	items := make([]indexItem, 0)
	for rows.Next() {
		var item indexItem
		var size int64
		if err := rows.Scan(&item.Path, &item.Name, &item.Type, &item.Directory, &size, &item.ModifiedAt); err != nil {
			return httpx.ServiceUnavailable("Chỉ mục tìm kiếm chưa khả dụng. Hãy thử lại sau ít phút.", err)
		}
		if size > 0 {
			item.Size = uint64(size)
		}
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return httpx.ServiceUnavailable("Chỉ mục tìm kiếm chưa khả dụng. Hãy thử lại sau ít phút.", err)
	}
	return httpx.OK(w, map[string]any{
		"items": items, "scannedEntries": status.ScannedEntries, "truncated": false,
		"indexStatus": status.Status, "indexUpdatedAt": status.UpdatedAt,
	})
}

func hasControlCharacter(value string) bool {
	return strings.IndexFunc(value, func(character rune) bool { return character < 32 || character == 127 }) >= 0
}

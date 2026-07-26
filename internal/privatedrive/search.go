package privatedrive

import (
	"context"
	"fmt"
	"net/http"
	"sort"
	"strings"
	"unicode/utf8"

	"github.com/qunv/server-manager/remotee/internal/access"
	"github.com/qunv/server-manager/remotee/internal/platform/httpx"
)

type driveIndexItem struct {
	Identity   string   `json:"identity"`
	Name       string   `json:"name"`
	Path       string   `json:"path"`
	Directory  bool     `json:"directory"`
	Type       string   `json:"type"`
	Size       uint64   `json:"size"`
	ModifiedAt string   `json:"modifiedAt"`
	Starred    bool     `json:"starred"`
	Tags       []string `json:"tags"`
}

func (s *Service) search(w http.ResponseWriter, r *http.Request) error {
	principal, _ := access.PrincipalFrom(r.Context())
	query := truncateBytes(r.URL.Query().Get("q"), 200)
	mimeGroup := truncateBytes(r.URL.Query().Get("type"), 40)
	tag := truncateBytes(r.URL.Query().Get("tag"), 40)
	starredOnly := r.URL.Query().Get("starred") == "true"
	identities, err := s.store.SearchIdentities(r.Context(), principal.ID, tag, starredOnly)
	if err != nil {
		return internalError("Không thể đọc bộ lọc Private Drive.", err)
	}
	if (starredOnly || tag != "") && len(identities) == 0 {
		return httpx.OK(w, map[string]any{"items": []driveIndexItem{}, "query": query, "indexStatus": "ready"})
	}
	if s.pool == nil {
		return httpx.ServiceUnavailable("Chỉ mục tìm kiếm chưa khả dụng. Hãy thử lại sau ít phút.", nil)
	}
	var status string
	var scanned int64
	var updatedAt string
	if err := s.pool.QueryRow(r.Context(), `
SELECT COALESCE(state.status,'pending')::text,COALESCE(state.scanned_entries,0),COALESCE(state.updated_at::text,'')
FROM (SELECT 1) seed LEFT JOIN file_index_state state ON state.volume_id='samba'`).Scan(&status, &scanned, &updatedAt); err != nil {
		return httpx.ServiceUnavailable("Chỉ mục tìm kiếm chưa khả dụng. Hãy thử lại sau ít phút.", err)
	}
	rows, err := s.pool.Query(r.Context(), `
SELECT relative_path,name,mime_group,identity,is_directory,size_bytes,COALESCE(modified_at::text,''),
       CASE WHEN normalized_name=lower($1) THEN 100
            WHEN normalized_name LIKE lower($1)||'%' THEN 82
            WHEN normalized_name LIKE '%'||lower($1)||'%' THEN 65
            WHEN normalized_path LIKE lower($1)||'%' THEN 52 ELSE 40 END
       + CASE WHEN is_directory THEN 2 ELSE 0 END AS score
FROM file_index WHERE volume_id='samba'
  AND ($1='' OR normalized_name LIKE '%'||lower($1)||'%' OR normalized_path LIKE '%'||lower($1)||'%')
  AND ($2='' OR $2='all' OR mime_group=$2)
  AND (cardinality($3::text[])=0 OR identity=ANY($3::text[]))
ORDER BY score DESC,length(name),normalized_name,relative_path LIMIT 500`, query, mimeGroup, identities)
	if err != nil {
		return httpx.ServiceUnavailable("Chỉ mục tìm kiếm chưa khả dụng. Hãy thử lại sau ít phút.", err)
	}
	defer rows.Close()
	items := make([]driveIndexItem, 0)
	for rows.Next() {
		var item driveIndexItem
		var size int64
		var score int
		if err := rows.Scan(&item.Path, &item.Name, &item.Type, &item.Identity, &item.Directory, &size, &item.ModifiedAt, &score); err != nil {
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
	if err := s.store.DecorateItems(r.Context(), principal.ID, items); err != nil {
		return internalError("Không thể trang trí kết quả Private Drive.", err)
	}
	return httpx.OK(w, map[string]any{
		"items": items, "query": query, "indexStatus": status,
		"indexedEntries": scanned, "indexUpdatedAt": updatedAt,
	})
}

func (s *Store) SearchIdentities(ctx context.Context, userID int64, tag string, starredOnly bool) ([]string, error) {
	selected := map[string]struct{}{}
	initialized := false
	err := s.WithState(ctx, false, func(state *State) error {
		if starredOnly {
			for _, identity := range state.Stars[fmt.Sprintf("%d", userID)] {
				selected[identity] = struct{}{}
			}
			initialized = true
		}
		if tag != "" {
			tagged := map[string]struct{}{}
			normalized := strings.ToLower(tag)
			for identity, tags := range state.Tags {
				for _, item := range tags {
					if strings.ToLower(item) == normalized {
						tagged[identity] = struct{}{}
						break
					}
				}
			}
			if !initialized {
				selected = tagged
			} else {
				for identity := range selected {
					if _, exists := tagged[identity]; !exists {
						delete(selected, identity)
					}
				}
			}
			initialized = true
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	if !initialized {
		return []string{}, nil
	}
	items := make([]string, 0, len(selected))
	for identity := range selected {
		items = append(items, identity)
	}
	sort.Strings(items)
	return items, nil
}

func (s *Store) DecorateItems(ctx context.Context, userID int64, items []driveIndexItem) error {
	return s.WithState(ctx, false, func(state *State) error {
		stars := stringSet(state.Stars[fmt.Sprintf("%d", userID)])
		for index := range items {
			_, items[index].Starred = stars[items[index].Identity]
			items[index].Tags = append([]string(nil), state.Tags[items[index].Identity]...)
		}
		return nil
	})
}

func truncateBytes(value string, maximum int) string {
	if len(value) <= maximum {
		return value
	}
	value = value[:maximum]
	for len(value) > 0 && !utf8.ValidString(value) {
		value = value[:len(value)-1]
	}
	return value
}

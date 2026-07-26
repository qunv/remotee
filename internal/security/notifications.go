package security

import (
	"encoding/json"
	"net/http"

	"github.com/qunv/server-manager/remotee/internal/access"
	"github.com/qunv/server-manager/remotee/internal/platform/httpx"
)

type notification struct {
	ID        int64  `json:"id"`
	Kind      string `json:"kind"`
	Title     string `json:"title"`
	Message   string `json:"message"`
	Details   any    `json:"details,omitempty"`
	Read      bool   `json:"read"`
	CreatedAt string `json:"createdAt"`
}

func (s *Service) listNotifications(w http.ResponseWriter, r *http.Request) error {
	p, _ := access.PrincipalFrom(r.Context())
	rows, err := s.pool.Query(r.Context(), `SELECT id,kind,title,message,details::text,read_at IS NOT NULL,created_at::text FROM security_notifications WHERE user_id=$1 AND ($2=FALSE OR read_at IS NULL) ORDER BY created_at DESC LIMIT 100`, p.ID, r.URL.Query().Get("unread") == "1")
	if err != nil {
		return httpx.ServiceUnavailable("Không thể đọc thông báo bảo mật.", err)
	}
	defer rows.Close()
	items := make([]notification, 0)
	for rows.Next() {
		var v notification
		var raw string
		if err := rows.Scan(&v.ID, &v.Kind, &v.Title, &v.Message, &raw, &v.Read, &v.CreatedAt); err != nil {
			return err
		}
		_ = json.Unmarshal([]byte(raw), &v.Details)
		items = append(items, v)
	}
	return httpx.OK(w, map[string]any{"items": items})
}
func (s *Service) markNotificationsRead(w http.ResponseWriter, r *http.Request) error {
	p, _ := access.PrincipalFrom(r.Context())
	if _, err := s.pool.Exec(r.Context(), `UPDATE security_notifications SET read_at=COALESCE(read_at,NOW()) WHERE user_id=$1 AND read_at IS NULL`, p.ID); err != nil {
		return httpx.ServiceUnavailable("Không thể cập nhật thông báo bảo mật.", err)
	}
	return httpx.OK(w, map[string]any{"ok": true})
}

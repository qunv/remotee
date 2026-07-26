package security

import (
	"net/http"
	"strings"

	"github.com/qunv/server-manager/remotee/internal/access"
	"github.com/qunv/server-manager/remotee/internal/platform/httpx"
)

type reauthInput struct {
	Password string `json:"password"`
}

func (s *Service) reauthenticate(w http.ResponseWriter, r *http.Request) error {
	var input reauthInput
	if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil || strings.TrimSpace(input.Password) == "" || len(input.Password) > 256 {
		return httpx.BadRequest("Vui lòng nhập mật khẩu hiện tại.")
	}
	p, _ := access.PrincipalFrom(r.Context())
	valid, err := s.auth.VerifyPassword(r.Context(), p.ID, input.Password)
	if err != nil {
		return httpx.ServiceUnavailable("Không thể xác minh mật khẩu.", err)
	}
	if !valid {
		return httpx.Unauthorized("Mật khẩu không đúng.")
	}
	if p.SessionID == "" {
		return httpx.BadRequest("API token không thể tạo trạng thái xác thực lại.")
	}
	if err := s.auth.MarkReauthenticated(r.Context(), p.SessionID); err != nil {
		return httpx.ServiceUnavailable("Không thể cập nhật trạng thái xác thực.", err)
	}
	s.audit.Write(r.Context(), p.ID, "security.reauthenticate", "session", nil)
	return httpx.OK(w, map[string]any{"ok": true, "validForSeconds": s.reauthSeconds})
}

type accountSession struct {
	SessionID  string `json:"sessionId"`
	IPAddress  string `json:"ipAddress"`
	UserAgent  string `json:"userAgent"`
	DeviceName string `json:"deviceName"`
	Current    bool   `json:"current"`
	CreatedAt  string `json:"createdAt"`
	LastSeenAt string `json:"lastSeenAt"`
	ExpiresAt  string `json:"expiresAt"`
	RevokedAt  string `json:"revokedAt"`
	Active     bool   `json:"active"`
}

func (s *Service) listSessions(w http.ResponseWriter, r *http.Request) error {
	p, _ := access.PrincipalFrom(r.Context())
	rows, err := s.pool.Query(r.Context(), `SELECT session_key::text,ip_address::text,user_agent,device_name,created_at::text,last_seen_at::text,expires_at::text,COALESCE(revoked_at::text,'') FROM account_sessions WHERE user_id=$1 ORDER BY (revoked_at IS NULL AND expires_at>NOW()) DESC,last_seen_at DESC LIMIT 100`, p.ID)
	if err != nil {
		return httpx.ServiceUnavailable("Không thể đọc danh sách phiên đăng nhập.", err)
	}
	defer rows.Close()
	items := make([]accountSession, 0)
	for rows.Next() {
		var v accountSession
		if err := rows.Scan(&v.SessionID, &v.IPAddress, &v.UserAgent, &v.DeviceName, &v.CreatedAt, &v.LastSeenAt, &v.ExpiresAt, &v.RevokedAt); err != nil {
			return err
		}
		v.Current = v.SessionID == p.SessionID
		v.Active = v.RevokedAt == ""
		items = append(items, v)
	}
	return httpx.OK(w, map[string]any{"items": items})
}

func (s *Service) revokeSession(w http.ResponseWriter, r *http.Request) error {
	p, _ := access.PrincipalFrom(r.Context())
	sessionID := strings.TrimSpace(r.URL.Query().Get("sessionId"))
	if !validSessionID(sessionID) || sessionID == p.SessionID {
		return httpx.BadRequest("Không thể thu hồi phiên hiện tại tại đây. Hãy dùng Đăng xuất.")
	}
	tag, err := s.pool.Exec(r.Context(), `UPDATE account_sessions SET revoked_at=COALESCE(revoked_at,NOW()) WHERE session_key=$1::uuid AND user_id=$2 AND revoked_at IS NULL`, sessionID, p.ID)
	if err != nil {
		return httpx.ServiceUnavailable("Không thể thu hồi phiên đăng nhập.", err)
	}
	if tag.RowsAffected() == 0 {
		return httpx.NotFound("Không tìm thấy phiên.")
	}
	s.audit.Write(r.Context(), p.ID, "security.session.revoke", sessionID, nil)
	return httpx.OK(w, map[string]any{"ok": true})
}

func validSessionID(value string) bool {
	if len(value) != 36 {
		return false
	}
	for index, character := range value {
		if index == 8 || index == 13 || index == 18 || index == 23 {
			if character != '-' {
				return false
			}
			continue
		}
		if !((character >= '0' && character <= '9') || (character >= 'a' && character <= 'f') || (character >= 'A' && character <= 'F')) {
			return false
		}
	}
	return true
}

func (s *Service) revokeOthers(w http.ResponseWriter, r *http.Request) error {
	p, _ := access.PrincipalFrom(r.Context())
	tag, err := s.pool.Exec(r.Context(), `UPDATE account_sessions SET revoked_at=NOW() WHERE user_id=$1 AND session_key<>$2::uuid AND revoked_at IS NULL AND expires_at>NOW()`, p.ID, p.SessionID)
	if err != nil {
		return httpx.ServiceUnavailable("Không thể thu hồi các phiên khác.", err)
	}
	count := tag.RowsAffected()
	s.audit.Write(r.Context(), p.ID, "security.sessions.revoke_others", "sessions", map[string]any{"count": count})
	return httpx.OK(w, map[string]any{"ok": true, "revokedCount": count})
}

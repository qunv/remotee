package chat

import (
	"net/http"
	"strconv"

	"github.com/qunv/server-manager/remotee/internal/access"
	"github.com/qunv/server-manager/remotee/internal/platform/httpx"
)

type chatUser struct {
	ID          int64  `json:"id"`
	Username    string `json:"username"`
	DisplayName string `json:"displayName"`
}

type chatFriend struct {
	ID          int64  `json:"id"`
	Username    string `json:"username"`
	DisplayName string `json:"displayName"`
	Online      bool   `json:"online"`
	LastSeenAt  string `json:"lastSeenAt"`
}

type friendRequest struct {
	ID          int64  `json:"id"`
	UserID      int64  `json:"userId"`
	Username    string `json:"username"`
	DisplayName string `json:"displayName"`
	CreatedAt   string `json:"createdAt"`
}

type friendAcceptance struct {
	ID          int64  `json:"id"`
	UserID      int64  `json:"userId"`
	Username    string `json:"username"`
	DisplayName string `json:"displayName"`
	AcceptedAt  string `json:"acceptedAt"`
	Read        bool   `json:"read"`
}

func (s *Service) listUsers(w http.ResponseWriter, r *http.Request) error {
	principal, _ := access.PrincipalFrom(r.Context())
	rows, err := s.pool.Query(r.Context(), `SELECT id,username,display_name FROM app_users WHERE active=TRUE AND id<>$1 ORDER BY lower(display_name),id`, principal.ID)
	if err != nil {
		return httpx.ServiceUnavailable("Không thể tải danh sách người dùng.", err)
	}
	defer rows.Close()
	users := make([]chatUser, 0)
	for rows.Next() {
		var user chatUser
		if err := rows.Scan(&user.ID, &user.Username, &user.DisplayName); err != nil {
			return httpx.ServiceUnavailable("Không thể tải danh sách người dùng.", err)
		}
		users = append(users, user)
	}
	if err := rows.Err(); err != nil {
		return httpx.ServiceUnavailable("Không thể tải danh sách người dùng.", err)
	}
	return httpx.OK(w, map[string]any{"users": users})
}

func (s *Service) listFriends(w http.ResponseWriter, r *http.Request) error {
	principal, _ := access.PrincipalFrom(r.Context())
	rows, err := s.pool.Query(r.Context(), `
WITH current_presence AS (
  INSERT INTO chat_user_presence(user_id,last_seen_at) VALUES($1,NOW())
  ON CONFLICT(user_id) DO UPDATE SET last_seen_at=NOW()
  RETURNING activity_visible
), items AS (
  SELECT 'friend'::text AS kind, friendship.id AS relationship_id, users.id AS user_id,
         users.username, users.display_name,
         COALESCE(presence.activity_visible,TRUE) AND
         COALESCE(presence.last_seen_at>=NOW()-INTERVAL '15 seconds',FALSE) AS online,
         CASE WHEN COALESCE(presence.activity_visible,TRUE) THEN presence.last_seen_at ELSE NULL END AS last_seen_at,
         friendship.accepted_at::text AS occurred_at, TRUE AS item_read
  FROM user_friendships friendship
  JOIN app_users users ON users.id=CASE WHEN friendship.requester_id=$1 THEN friendship.addressee_id ELSE friendship.requester_id END
                      AND users.active=TRUE
  LEFT JOIN chat_user_presence presence ON presence.user_id=users.id
  WHERE friendship.status='accepted' AND $1 IN(friendship.requester_id,friendship.addressee_id)
  UNION ALL
  SELECT 'incoming',friendship.id,users.id,users.username,users.display_name,FALSE,NULL::TIMESTAMPTZ,
         friendship.created_at::text,FALSE
  FROM user_friendships friendship
  JOIN app_users users ON users.id=friendship.requester_id AND users.active=TRUE
  WHERE friendship.status='pending' AND friendship.addressee_id=$1
  UNION ALL
  SELECT 'accepted',friendship.id,users.id,users.username,users.display_name,FALSE,NULL::TIMESTAMPTZ,
         friendship.accepted_at::text,friendship.requester_seen_at IS NOT NULL
  FROM user_friendships friendship
  JOIN app_users users ON users.id=friendship.addressee_id AND users.active=TRUE
  WHERE friendship.status='accepted' AND friendship.requester_id=$1
    AND friendship.requester_dismissed_at IS NULL
    AND friendship.accepted_at>=NOW()-INTERVAL '2 hours'
)
SELECT current_presence.activity_visible,COALESCE(items.kind,''),COALESCE(items.relationship_id,0),
       COALESCE(items.user_id,0),COALESCE(items.username,''),COALESCE(items.display_name,''),
       COALESCE(items.online,FALSE),COALESCE(items.last_seen_at::text,''),
       COALESCE(items.occurred_at,''),COALESCE(items.item_read,TRUE)
FROM current_presence LEFT JOIN items ON TRUE
ORDER BY CASE items.kind WHEN 'incoming' THEN 0 WHEN 'accepted' THEN 1 ELSE 2 END,
         items.online DESC,items.last_seen_at DESC NULLS LAST,items.occurred_at DESC,
         lower(items.display_name),items.user_id`, principal.ID)
	if err != nil {
		return httpx.ServiceUnavailable("Không thể tải trạng thái bạn bè. Hãy chạy migration mới nhất.", err)
	}
	defer rows.Close()
	activityVisible := true
	friends := make([]chatFriend, 0)
	incoming := make([]friendRequest, 0)
	accepted := make([]friendAcceptance, 0)
	unread := 0
	for rows.Next() {
		var kind, username, displayName, lastSeenAt, occurredAt string
		var relationshipID, userID int64
		var online, itemRead bool
		if err := rows.Scan(&activityVisible, &kind, &relationshipID, &userID, &username, &displayName, &online, &lastSeenAt, &occurredAt, &itemRead); err != nil {
			return httpx.ServiceUnavailable("Không thể tải trạng thái bạn bè. Hãy chạy migration mới nhất.", err)
		}
		if userID == 0 {
			continue
		}
		switch kind {
		case "friend":
			friends = append(friends, chatFriend{ID: userID, Username: username, DisplayName: displayName, Online: online, LastSeenAt: lastSeenAt})
		case "incoming":
			incoming = append(incoming, friendRequest{ID: relationshipID, UserID: userID, Username: username, DisplayName: displayName, CreatedAt: occurredAt})
			unread++
		case "accepted":
			accepted = append(accepted, friendAcceptance{ID: relationshipID, UserID: userID, Username: username, DisplayName: displayName, AcceptedAt: occurredAt, Read: itemRead})
			if !itemRead {
				unread++
			}
		}
	}
	if err := rows.Err(); err != nil {
		return httpx.ServiceUnavailable("Không thể tải trạng thái bạn bè. Hãy chạy migration mới nhất.", err)
	}
	return httpx.OK(w, map[string]any{
		"activityVisible": activityVisible,
		"friends":         friends, "incomingRequests": incoming,
		"acceptedNotifications": accepted, "unreadCount": unread,
	})
}

type createFriendRequestInput struct {
	UserID int64 `json:"userId"`
}

func (s *Service) createFriendRequest(w http.ResponseWriter, r *http.Request) error {
	principal, _ := access.PrincipalFrom(r.Context())
	var input createFriendRequestInput
	if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil {
		return httpx.BadRequest("Thành viên nhận lời mời không hợp lệ.")
	}
	if input.UserID <= 0 || input.UserID == principal.ID {
		return httpx.BadRequest("Không thể gửi lời mời kết bạn này.")
	}
	var result string
	if err := s.pool.QueryRow(r.Context(), `
WITH target AS (
  SELECT id FROM app_users WHERE id=$2 AND active=TRUE AND id<>$1
), inserted AS (
  INSERT INTO user_friendships(requester_id,addressee_id)
  SELECT $1,id FROM target ON CONFLICT DO NOTHING RETURNING id
)
SELECT CASE
  WHEN NOT EXISTS(SELECT 1 FROM target) THEN 'target_unavailable'
  WHEN EXISTS(SELECT 1 FROM inserted) THEN 'created'
  WHEN EXISTS(SELECT 1 FROM user_friendships friendship
              WHERE friendship.status='accepted'
                AND LEAST(friendship.requester_id,friendship.addressee_id)=LEAST($1,$2)
                AND GREATEST(friendship.requester_id,friendship.addressee_id)=GREATEST($1,$2))
       THEN 'already_friends'
  ELSE 'already_pending' END`, principal.ID, input.UserID).Scan(&result); err != nil {
		return httpx.ServiceUnavailable("Không thể gửi lời mời kết bạn. Hãy chạy migration mới nhất.", err)
	}
	switch result {
	case "target_unavailable":
		return httpx.NotFound("Không tìm thấy thành viên đang hoạt động.")
	case "already_friends":
		return httpx.Conflict("Hai bạn đã là bạn bè.")
	case "already_pending":
		return httpx.Conflict("Giữa hai bạn đã có một lời mời đang chờ xử lý.")
	default:
		return httpx.JSON(w, http.StatusCreated, map[string]any{"created": true})
	}
}

func (s *Service) acceptFriendRequest(w http.ResponseWriter, r *http.Request) error {
	requestID, err := positivePathID(r)
	if err != nil {
		return httpx.BadRequest("Lời mời kết bạn không hợp lệ.")
	}
	principal, _ := access.PrincipalFrom(r.Context())
	tag, err := s.pool.Exec(r.Context(), `UPDATE user_friendships SET status='accepted',accepted_at=NOW(),requester_seen_at=NULL,requester_dismissed_at=NULL WHERE id=$1 AND addressee_id=$2 AND status='pending'`, requestID, principal.ID)
	if err != nil {
		return httpx.ServiceUnavailable("Không thể chấp nhận lời mời kết bạn.", err)
	}
	if tag.RowsAffected() == 0 {
		return httpx.NotFound("Lời mời không còn tồn tại hoặc đã được xử lý.")
	}
	return httpx.OK(w, map[string]any{"accepted": true})
}

func (s *Service) deleteFriendRequest(w http.ResponseWriter, r *http.Request) error {
	requestID, err := positivePathID(r)
	if err != nil {
		return httpx.BadRequest("Lời mời kết bạn không hợp lệ.")
	}
	principal, _ := access.PrincipalFrom(r.Context())
	tag, err := s.pool.Exec(r.Context(), `DELETE FROM user_friendships WHERE id=$1 AND status='pending' AND $2 IN(requester_id,addressee_id)`, requestID, principal.ID)
	if err != nil {
		return httpx.ServiceUnavailable("Không thể xoá lời mời kết bạn.", err)
	}
	if tag.RowsAffected() == 0 {
		return httpx.NotFound("Lời mời không còn tồn tại hoặc đã được xử lý.")
	}
	return httpx.OK(w, map[string]any{"deleted": true})
}

func (s *Service) markFriendNotificationsRead(w http.ResponseWriter, r *http.Request) error {
	principal, _ := access.PrincipalFrom(r.Context())
	if _, err := s.pool.Exec(r.Context(), `UPDATE user_friendships SET requester_seen_at=COALESCE(requester_seen_at,NOW()) WHERE requester_id=$1 AND status='accepted' AND requester_seen_at IS NULL`, principal.ID); err != nil {
		return httpx.ServiceUnavailable("Không thể cập nhật thông báo kết bạn.", err)
	}
	return httpx.OK(w, map[string]any{"read": true})
}

func (s *Service) dismissFriendNotification(w http.ResponseWriter, r *http.Request) error {
	notificationID, err := positivePathID(r)
	if err != nil {
		return httpx.BadRequest("Thông báo không hợp lệ.")
	}
	principal, _ := access.PrincipalFrom(r.Context())
	tag, err := s.pool.Exec(r.Context(), `UPDATE user_friendships SET requester_dismissed_at=COALESCE(requester_dismissed_at,NOW()),requester_seen_at=COALESCE(requester_seen_at,NOW()) WHERE id=$1 AND requester_id=$2 AND status='accepted'`, notificationID, principal.ID)
	if err != nil {
		return httpx.ServiceUnavailable("Không thể xoá thông báo kết bạn.", err)
	}
	if tag.RowsAffected() == 0 {
		return httpx.NotFound("Thông báo không còn tồn tại.")
	}
	return httpx.OK(w, map[string]any{"deleted": true})
}

type presenceInput struct {
	ActivityVisible *bool `json:"activityVisible"`
}

func (s *Service) updatePresence(w http.ResponseWriter, r *http.Request) error {
	var input presenceInput
	if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil || input.ActivityVisible == nil {
		return httpx.BadRequest("Trạng thái hoạt động không hợp lệ.")
	}
	principal, _ := access.PrincipalFrom(r.Context())
	var activityVisible bool
	if err := s.pool.QueryRow(r.Context(), `INSERT INTO chat_user_presence(user_id,activity_visible,last_seen_at) VALUES($1,$2,NOW()) ON CONFLICT(user_id) DO UPDATE SET activity_visible=EXCLUDED.activity_visible,last_seen_at=NOW() RETURNING activity_visible`, principal.ID, *input.ActivityVisible).Scan(&activityVisible); err != nil {
		return httpx.ServiceUnavailable("Không thể cập nhật trạng thái hoạt động.", err)
	}
	return httpx.OK(w, map[string]any{"activityVisible": activityVisible})
}

func positivePathID(r *http.Request) (int64, error) {
	value, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || value <= 0 {
		return 0, httpx.BadRequest("ID không hợp lệ.")
	}
	return value, nil
}

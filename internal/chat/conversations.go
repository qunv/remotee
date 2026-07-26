package chat

import (
	"net/http"
	"sort"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/qunv/server-manager/remotee/internal/access"
	"github.com/qunv/server-manager/remotee/internal/platform/httpx"
)

type conversation struct {
	ID             int64        `json:"id"`
	Name           string       `json:"name"`
	Group          bool         `json:"group"`
	Owner          bool         `json:"owner"`
	MemberCount    int          `json:"memberCount"`
	MemberNames    string       `json:"memberNames"`
	LastMessage    string       `json:"lastMessage"`
	LastMessageAt  string       `json:"lastMessageAt"`
	LastMessageID  int64        `json:"lastMessageId"`
	LastSenderID   int64        `json:"lastSenderId"`
	LastSenderName string       `json:"lastSenderName"`
	UnreadCount    int          `json:"unreadCount"`
	TypingUsers    []typingUser `json:"typingUsers"`
}

func (s *Service) listConversations(w http.ResponseWriter, r *http.Request) error {
	principal, _ := access.PrincipalFrom(r.Context())
	rows, err := s.pool.Query(r.Context(), `
SELECT c.id,c.is_group,cm.member_role='owner',
       CASE WHEN c.is_group THEN COALESCE(NULLIF(c.name,''),'Nhóm trò chuyện')
            ELSE COALESCE((SELECT u.display_name FROM chat_members other
                           JOIN app_users u ON u.id=other.user_id
                           WHERE other.conversation_id=c.id AND other.user_id<>$1 LIMIT 1),'Cuộc trò chuyện') END,
       (SELECT COUNT(*)::integer FROM chat_members members WHERE members.conversation_id=c.id),
       COALESCE((SELECT string_agg(u.display_name,', ' ORDER BY lower(u.display_name))
                 FROM chat_members members JOIN app_users u ON u.id=members.user_id
                 WHERE members.conversation_id=c.id),''),
       CASE WHEN last_message.id IS NULL THEN ''
            WHEN last_message.revoked_at IS NOT NULL THEN 'Tin nhắn đã thu hồi'
            WHEN last_message.content<>'' THEN last_message.content
            WHEN last_message.attachment_name<>'' THEN 'Đã gửi '||last_message.attachment_name
            ELSE 'Đã gửi tệp đính kèm' END,
       COALESCE(last_message.created_at::text,''),COALESCE(last_message.id,0),
       COALESCE(last_message.sender_id,0),COALESCE(last_message.sender_name,''),
       (SELECT COUNT(*)::integer FROM chat_messages unread
        WHERE unread.conversation_id=c.id AND unread.id>COALESCE(cm.last_read_message_id,0)
          AND unread.sender_id IS DISTINCT FROM $1 AND unread.revoked_at IS NULL
          AND NOT EXISTS(SELECT 1 FROM chat_message_hidden hidden
                         WHERE hidden.message_id=unread.id AND hidden.user_id=$1))
FROM chat_members cm JOIN chat_conversations c ON c.id=cm.conversation_id
LEFT JOIN LATERAL (
  SELECT message.id,message.content,message.revoked_at,message.created_at,message.sender_id,
         COALESCE(sender.display_name,'Người dùng đã xoá'),
         COALESCE((SELECT attachment.original_name FROM chat_attachments attachment
                   WHERE attachment.message_id=message.id ORDER BY attachment.id LIMIT 1),'')
  FROM chat_messages message LEFT JOIN app_users sender ON sender.id=message.sender_id
  WHERE message.conversation_id=c.id
    AND NOT EXISTS(SELECT 1 FROM chat_message_hidden hidden
                   WHERE hidden.message_id=message.id AND hidden.user_id=$1)
  ORDER BY message.id DESC LIMIT 1
) last_message(id,content,revoked_at,created_at,sender_id,sender_name,attachment_name) ON TRUE
WHERE cm.user_id=$1
ORDER BY last_message.created_at DESC NULLS LAST,c.updated_at DESC,c.id DESC`, principal.ID)
	if err != nil {
		return httpx.ServiceUnavailable("Không thể tải danh sách cuộc trò chuyện.", err)
	}
	defer rows.Close()
	items := make([]conversation, 0)
	unread := 0
	for rows.Next() {
		var item conversation
		if err := rows.Scan(
			&item.ID, &item.Group, &item.Owner, &item.Name, &item.MemberCount,
			&item.MemberNames, &item.LastMessage, &item.LastMessageAt,
			&item.LastMessageID, &item.LastSenderID, &item.LastSenderName, &item.UnreadCount,
		); err != nil {
			return httpx.ServiceUnavailable("Không thể tải danh sách cuộc trò chuyện.", err)
		}
		item.TypingUsers = s.typing.users(item.ID, principal.ID)
		unread += item.UnreadCount
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return httpx.ServiceUnavailable("Không thể tải danh sách cuộc trò chuyện.", err)
	}
	return httpx.OK(w, map[string]any{"conversations": items, "unreadCount": unread})
}

type typingInput struct {
	Typing *bool `json:"typing"`
}

func (s *Service) updateTyping(w http.ResponseWriter, r *http.Request) error {
	conversationID, err := positivePathID(r)
	if err != nil {
		return httpx.BadRequest("Cuộc trò chuyện không hợp lệ.")
	}
	var input typingInput
	if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil || input.Typing == nil {
		return httpx.BadRequest("Trạng thái nhập tin nhắn không hợp lệ.")
	}
	principal, _ := access.PrincipalFrom(r.Context())
	var member bool
	if err := s.pool.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM chat_members WHERE conversation_id=$1 AND user_id=$2)`, conversationID, principal.ID).Scan(&member); err != nil {
		return httpx.ServiceUnavailable("Không thể cập nhật trạng thái nhập tin nhắn.", err)
	}
	if !member {
		return httpx.NotFound("Không tìm thấy cuộc trò chuyện.")
	}
	s.typing.update(conversationID, principal.ID, principal.DisplayName, *input.Typing)
	return httpx.OK(w, map[string]any{"typing": *input.Typing})
}

type createConversationInput struct {
	MemberIDs []int64 `json:"memberIds"`
	Name      string  `json:"name"`
}

func (s *Service) createConversation(w http.ResponseWriter, r *http.Request) error {
	var input createConversationInput
	if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil {
		return httpx.BadRequest("Hãy chọn người tham gia cuộc trò chuyện.")
	}
	unique := make(map[int64]struct{}, len(input.MemberIDs))
	for _, memberID := range input.MemberIDs {
		if memberID <= 0 {
			return httpx.BadRequest("Danh sách người tham gia không hợp lệ.")
		}
		unique[memberID] = struct{}{}
	}
	memberIDs := make([]int64, 0, len(unique))
	for memberID := range unique {
		memberIDs = append(memberIDs, memberID)
	}
	sort.Slice(memberIDs, func(i, j int) bool { return memberIDs[i] < memberIDs[j] })
	if len(memberIDs) == 0 || len(memberIDs) > 99 {
		return httpx.BadRequest("Hãy chọn từ 1 đến 99 người tham gia.")
	}
	group := len(memberIDs) > 1
	if len(input.Name) > 100 {
		return httpx.BadRequest("Tên nhóm không hợp lệ.")
	}
	if group && strings.TrimSpace(input.Name) == "" {
		return httpx.BadRequest("Vui lòng đặt tên cho nhóm trò chuyện.")
	}

	principal, _ := access.PrincipalFrom(r.Context())
	filtered := memberIDs[:0]
	for _, memberID := range memberIDs {
		if memberID != principal.ID {
			filtered = append(filtered, memberID)
		}
	}
	memberIDs = filtered
	totalMembers := len(memberIDs) + 1
	directKey := ""
	if !group && len(memberIDs) == 1 {
		left, right := principal.ID, memberIDs[0]
		if left > right {
			left, right = right, left
		}
		directKey = strconv.FormatInt(left, 10) + ":" + strconv.FormatInt(right, 10)
	}
	joined := make([]string, len(memberIDs))
	for index, memberID := range memberIDs {
		joined[index] = strconv.FormatInt(memberID, 10)
	}

	var conversationID int64
	err := s.pool.QueryRow(r.Context(), `
WITH requested AS (
  SELECT DISTINCT value::bigint AS user_id FROM unnest(string_to_array($3,',')) input(value)
  UNION SELECT $1::bigint
), validation AS (
  SELECT COUNT(*)::integer AS requested_count,COUNT(users.id)::integer AS valid_count
  FROM requested LEFT JOIN app_users users ON users.id=requested.user_id AND users.active=TRUE
), existing AS (
  SELECT id FROM chat_conversations WHERE $4=FALSE AND direct_key=$5
), created AS (
  INSERT INTO chat_conversations(name,is_group,direct_key,created_by)
  SELECT NULLIF($2,''),$4,NULLIF($5,''),$1 FROM validation
  WHERE validation.requested_count=$6 AND validation.valid_count=$6
    AND (($4=TRUE AND $6>=3) OR ($4=FALSE AND $6=2))
    AND NOT EXISTS(SELECT 1 FROM existing) RETURNING id
), selected AS (
  SELECT id FROM existing UNION ALL SELECT id FROM created
), members AS (
  INSERT INTO chat_members(conversation_id,user_id,member_role)
  SELECT selected.id,requested.user_id,CASE WHEN requested.user_id=$1 THEN 'owner' ELSE 'member' END
  FROM selected CROSS JOIN requested ON CONFLICT(conversation_id,user_id) DO NOTHING
)
SELECT id FROM selected LIMIT 1`, principal.ID, input.Name, strings.Join(joined, ","), group, directKey, totalMembers).Scan(&conversationID)
	if err == pgx.ErrNoRows {
		return httpx.BadRequest("Một hoặc nhiều người dùng không còn khả dụng.")
	}
	if err != nil {
		return httpx.ServiceUnavailable("Không thể tạo cuộc trò chuyện. Hãy kiểm tra migration database.", err)
	}
	return httpx.JSON(w, http.StatusCreated, map[string]any{"id": conversationID})
}

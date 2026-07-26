package chat

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/qunv/server-manager/remotee/internal/access"
	"github.com/qunv/server-manager/remotee/internal/platform/filesystem"
	"github.com/qunv/server-manager/remotee/internal/platform/httpx"
)

type attachment struct {
	ID          int64  `json:"id"`
	Source      string `json:"source"`
	Name        string `json:"name"`
	MimeType    string `json:"mimeType"`
	Size        uint64 `json:"size"`
	URL         string `json:"url"`
	DownloadURL string `json:"downloadUrl"`
}

type message struct {
	ID             int64        `json:"id"`
	ConversationID int64        `json:"conversationId"`
	SenderID       int64        `json:"senderId"`
	SenderName     string       `json:"senderName"`
	Content        string       `json:"content"`
	Edited         bool         `json:"edited"`
	Revoked        bool         `json:"revoked"`
	CreatedAt      string       `json:"createdAt"`
	UpdatedAt      string       `json:"updatedAt"`
	Attachments    []attachment `json:"attachments"`
}

func (s *Service) listMessages(w http.ResponseWriter, r *http.Request) error {
	conversationID, err := positivePathID(r)
	if err != nil {
		return httpx.BadRequest("Cuộc trò chuyện không hợp lệ.")
	}
	principal, _ := access.PrincipalFrom(r.Context())
	rows, err := s.pool.Query(r.Context(), `
WITH permitted AS (
  SELECT conversation_id FROM chat_members WHERE conversation_id=$1 AND user_id=$2
), picked AS (
  SELECT message.* FROM chat_messages message JOIN permitted USING(conversation_id)
  WHERE NOT EXISTS(SELECT 1 FROM chat_message_hidden hidden
                   WHERE hidden.message_id=message.id AND hidden.user_id=$2)
  ORDER BY message.id DESC LIMIT 100
), marked AS (
  UPDATE chat_members SET last_read_message_id=GREATEST(COALESCE(last_read_message_id,0),
    COALESCE((SELECT MAX(id) FROM picked),0))
  WHERE conversation_id=$1 AND user_id=$2 RETURNING conversation_id
)
SELECT COALESCE(message.id,0),COALESCE(message.conversation_id,$1),COALESCE(message.sender_id,0),
       COALESCE(users.display_name,'Người dùng đã xoá'),COALESCE(message.content,''),
       message.edited_at IS NOT NULL,message.revoked_at IS NOT NULL,
       COALESCE(message.created_at::text,''),COALESCE(message.updated_at::text,''),
       COALESCE(attachment.id,0),COALESCE(attachment.source,''),
       COALESCE(attachment.original_name,''),COALESCE(attachment.mime_type,''),
       COALESCE(attachment.file_size,0)
FROM permitted LEFT JOIN picked message ON TRUE
LEFT JOIN app_users users ON users.id=message.sender_id
LEFT JOIN chat_attachments attachment ON attachment.message_id=message.id
  AND message.revoked_at IS NULL
ORDER BY message.id,attachment.id`, conversationID, principal.ID)
	if err != nil {
		return httpx.ServiceUnavailable("Không thể tải tin nhắn.", err)
	}
	defer rows.Close()
	messages := make([]message, 0)
	for rows.Next() {
		var messageID, rowConversationID, senderID, attachmentID int64
		var senderName, content, createdAt, updatedAt, source, name, mimeType string
		var edited, revoked bool
		var size int64
		if err := rows.Scan(&messageID, &rowConversationID, &senderID, &senderName, &content,
			&edited, &revoked, &createdAt, &updatedAt, &attachmentID, &source, &name, &mimeType, &size); err != nil {
			return httpx.ServiceUnavailable("Không thể tải tin nhắn.", err)
		}
		if messageID == 0 {
			continue
		}
		if len(messages) == 0 || messages[len(messages)-1].ID != messageID {
			messages = append(messages, message{
				ID: messageID, ConversationID: rowConversationID, SenderID: senderID,
				SenderName: senderName, Content: content, Edited: edited, Revoked: revoked,
				CreatedAt: createdAt, UpdatedAt: updatedAt, Attachments: []attachment{},
			})
		}
		if attachmentID != 0 {
			url := "/api/chat/attachments/" + strconv.FormatInt(attachmentID, 10)
			messages[len(messages)-1].Attachments = append(messages[len(messages)-1].Attachments, attachment{
				ID: attachmentID, Source: source, Name: name, MimeType: mimeType, Size: uint64(max(size, 0)),
				URL: url, DownloadURL: url + "?download=1",
			})
		}
	}
	if err := rows.Err(); err != nil {
		return httpx.ServiceUnavailable("Không thể tải tin nhắn.", err)
	}
	if len(messages) == 0 {
		var member bool
		if err := s.pool.QueryRow(r.Context(), `SELECT EXISTS(SELECT 1 FROM chat_members WHERE conversation_id=$1 AND user_id=$2)`, conversationID, principal.ID).Scan(&member); err != nil {
			return httpx.ServiceUnavailable("Không thể tải tin nhắn.", err)
		}
		if !member {
			return httpx.NotFound("Không tìm thấy cuộc trò chuyện.")
		}
	}
	return httpx.OK(w, map[string]any{"messages": messages})
}

type createMessageInput struct {
	Content    string   `json:"content"`
	SambaPaths []string `json:"sambaPaths"`
}

type attachmentInput struct {
	Source       string `json:"source"`
	StoragePath  string `json:"storage_path"`
	OriginalName string `json:"original_name"`
	MimeType     string `json:"mime_type"`
	FileSize     int64  `json:"file_size"`
}

func (s *Service) createMessage(w http.ResponseWriter, r *http.Request) error {
	conversationID, err := positivePathID(r)
	if err != nil {
		return httpx.BadRequest("Cuộc trò chuyện không hợp lệ.")
	}
	var input createMessageInput
	if err := httpx.DecodeJSON(r, 2<<20, &input); err != nil {
		return httpx.BadRequest("Dữ liệu tin nhắn không hợp lệ.")
	}
	if len(input.Content) > maxMessageLength {
		return httpx.BadRequest("Nội dung tin nhắn vượt quá 4000 ký tự.")
	}
	if len(input.SambaPaths) > maxChatAttachments {
		return httpx.BadRequest("Danh sách tệp Samba không hợp lệ.")
	}
	if strings.TrimSpace(input.Content) == "" && len(input.SambaPaths) == 0 {
		return httpx.BadRequest("Hãy nhập nội dung hoặc chọn tệp đính kèm.")
	}
	attachments, err := s.sambaAttachments(input.SambaPaths)
	if err != nil {
		return httpx.BadRequest(err.Error())
	}
	principal, _ := access.PrincipalFrom(r.Context())
	s.typing.update(conversationID, principal.ID, principal.DisplayName, false)
	messageID, err := s.insertMessage(r.Context(), conversationID, principal.ID, input.Content, attachments)
	if err == pgx.ErrNoRows {
		return httpx.NotFound("Không tìm thấy cuộc trò chuyện hoặc bạn không còn là thành viên.")
	}
	if err != nil {
		return httpx.ServiceUnavailable("Không thể gửi tin nhắn. Hãy kiểm tra migration database.", err)
	}
	return httpx.JSON(w, http.StatusCreated, map[string]any{"id": messageID})
}

func (s *Service) insertMessage(ctx context.Context, conversationID, senderID int64, content string, attachments []attachmentInput) (int64, error) {
	attachmentJSON, err := json.Marshal(attachments)
	if err != nil {
		return 0, err
	}
	var messageID int64
	err = s.pool.QueryRow(ctx, `
WITH permitted AS (
  SELECT conversation_id FROM chat_members WHERE conversation_id=$1 AND user_id=$2
), inserted AS (
  INSERT INTO chat_messages(conversation_id,sender_id,content)
  SELECT conversation_id,$2,$3::text FROM permitted
  WHERE $3::text<>'' OR jsonb_array_length($4::jsonb)>0 RETURNING id,conversation_id
), added_attachments AS (
  INSERT INTO chat_attachments(message_id,source,storage_path,original_name,mime_type,file_size)
  SELECT inserted.id,item.source,item.storage_path,item.original_name,item.mime_type,item.file_size
  FROM inserted CROSS JOIN jsonb_to_recordset($4::jsonb)
  AS item(source text,storage_path text,original_name text,mime_type text,file_size bigint)
), touched AS (
  UPDATE chat_conversations SET updated_at=NOW() FROM inserted
  WHERE chat_conversations.id=inserted.conversation_id RETURNING chat_conversations.id
)
SELECT id FROM inserted`, conversationID, senderID, content, string(attachmentJSON)).Scan(&messageID)
	return messageID, err
}

func (s *Service) sambaAttachments(paths []string) ([]attachmentInput, error) {
	attachments := make([]attachmentInput, 0, len(paths))
	for _, relativePath := range paths {
		if relativePath == "" || len(relativePath) > maxManagedPathLength {
			return nil, errors.New("Danh sách tệp Samba không hợp lệ.")
		}
		clean, err := filesystem.CleanRelative(relativePath)
		if err != nil || clean == "" || strings.HasPrefix(filepath.ToSlash(clean), ".server-manager-chat/") || filepath.ToSlash(clean) == ".server-manager-chat" {
			return nil, errors.New("Đường dẫn tệp không hợp lệ.")
		}
		resolved, err := s.files.ResolveNoSymlinks(clean)
		if err != nil {
			return nil, errors.New("Không thể truy cập tệp đính kèm.")
		}
		info, err := os.Stat(resolved)
		if err != nil || !info.Mode().IsRegular() {
			return nil, errors.New("Tệp đính kèm không còn tồn tại.")
		}
		attachments = append(attachments, attachmentInput{
			Source: "samba", StoragePath: filepath.ToSlash(clean), OriginalName: filepath.Base(resolved),
			MimeType: mimeTypeForName(resolved), FileSize: info.Size(),
		})
	}
	return attachments, nil
}

type editMessageInput struct {
	Content string `json:"content"`
}

func (s *Service) editMessage(w http.ResponseWriter, r *http.Request) error {
	messageID, err := positivePathID(r)
	if err != nil {
		return httpx.BadRequest("Nội dung chỉnh sửa không hợp lệ.")
	}
	var input editMessageInput
	if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil || len(input.Content) > maxMessageLength || strings.TrimSpace(input.Content) == "" {
		return httpx.BadRequest("Nội dung chỉnh sửa không hợp lệ.")
	}
	principal, _ := access.PrincipalFrom(r.Context())
	tag, err := s.pool.Exec(r.Context(), `UPDATE chat_messages SET content=$1,edited_at=NOW() WHERE id=$2 AND sender_id=$3 AND revoked_at IS NULL`, input.Content, messageID, principal.ID)
	if err != nil {
		return httpx.ServiceUnavailable("Không thể sửa tin nhắn.", err)
	}
	if tag.RowsAffected() == 0 {
		return httpx.NotFound("Không thể sửa tin nhắn này.")
	}
	return httpx.OK(w, map[string]any{"ok": true})
}

func (s *Service) hideMessage(w http.ResponseWriter, r *http.Request) error {
	messageID, err := positivePathID(r)
	if err != nil {
		return httpx.BadRequest("Tin nhắn không hợp lệ.")
	}
	principal, _ := access.PrincipalFrom(r.Context())
	tag, err := s.pool.Exec(r.Context(), `INSERT INTO chat_message_hidden(message_id,user_id) SELECT message.id,$2 FROM chat_messages message JOIN chat_members member ON member.conversation_id=message.conversation_id WHERE message.id=$1 AND member.user_id=$2 ON CONFLICT(message_id,user_id) DO NOTHING`, messageID, principal.ID)
	if err != nil {
		return httpx.ServiceUnavailable("Không thể xoá tin nhắn.", err)
	}
	if tag.RowsAffected() == 0 {
		return httpx.NotFound("Không tìm thấy tin nhắn.")
	}
	return httpx.OK(w, map[string]any{"ok": true})
}

func (s *Service) revokeMessage(w http.ResponseWriter, r *http.Request) error {
	messageID, err := positivePathID(r)
	if err != nil {
		return httpx.BadRequest("Tin nhắn không hợp lệ.")
	}
	principal, _ := access.PrincipalFrom(r.Context())
	tag, err := s.pool.Exec(r.Context(), `UPDATE chat_messages SET content='',revoked_at=NOW() WHERE id=$1 AND sender_id=$2 AND revoked_at IS NULL`, messageID, principal.ID)
	if err != nil {
		return httpx.ServiceUnavailable("Không thể thu hồi tin nhắn.", err)
	}
	if tag.RowsAffected() == 0 {
		return httpx.NotFound("Bạn chỉ có thể thu hồi tin nhắn của mình.")
	}
	return httpx.OK(w, map[string]any{"ok": true})
}

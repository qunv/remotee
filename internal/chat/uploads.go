package chat

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"mime/multipart"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/qunv/remotee/internal/access"
	cryptox "github.com/qunv/remotee/internal/platform/crypto"
	"github.com/qunv/remotee/internal/platform/filesystem"
	"github.com/qunv/remotee/internal/platform/httpx"
)

const (
	chatStorageDirectory       = ".remotee-chat"
	legacyChatStorageDirectory = ".server-manager-chat"
)

func (s *Service) uploadMessage(w http.ResponseWriter, r *http.Request) error {
	conversationID, err := positivePathID(r)
	if err != nil {
		return httpx.BadRequest("Cuộc trò chuyện không hợp lệ.")
	}
	principal, _ := access.PrincipalFrom(r.Context())
	member, err := s.isConversationMember(r.Context(), conversationID, principal.ID)
	if err != nil {
		return httpx.ServiceUnavailable("Không thể kiểm tra cuộc trò chuyện.", err)
	}
	if !member {
		return httpx.NotFound("Không tìm thấy cuộc trò chuyện hoặc bạn không còn là thành viên.")
	}

	bodyLimit := s.maxUploadBytes + (2 << 20)
	if bodyLimit < s.maxUploadBytes {
		bodyLimit = s.maxUploadBytes
	}
	r.Body = http.MaxBytesReader(w, r.Body, bodyLimit)
	reader, err := r.MultipartReader()
	if err != nil {
		return httpx.BadRequest("Dữ liệu tệp đính kèm không hợp lệ.")
	}

	var content string
	var sambaJSON string
	var uploaded []attachmentInput
	var uploadedPaths []string
	var totalBytes int64
	cleanup := true
	defer func() {
		if cleanup {
			s.removeUploadedPaths(uploadedPaths)
		}
	}()

	for {
		part, nextErr := reader.NextPart()
		if errors.Is(nextErr, io.EOF) {
			break
		}
		if nextErr != nil {
			return httpx.BadRequest("Dữ liệu tệp đính kèm không hợp lệ.")
		}
		if err := func() error {
			defer part.Close()
			if part.FileName() == "" {
				value, err := readMultipartField(part, 64<<10)
				if err != nil {
					return httpx.BadRequest("Dữ liệu tệp đính kèm không hợp lệ.")
				}
				switch part.FormName() {
				case "content":
					if len(value) > maxMessageLength {
						return httpx.BadRequest("Nội dung tin nhắn vượt quá 4000 ký tự.")
					}
					content = value
				case "sambaPaths":
					sambaJSON = value
				}
				return nil
			}

			if part.FormName() != "files" || len(uploaded) >= maxChatAttachments {
				return httpx.BadRequest("Có thể gửi tối đa 10 tệp trong một tin nhắn.")
			}
			originalName := multipartFileName(part)
			if !validUploadName(originalName) {
				return httpx.BadRequest("Tên hoặc dung lượng tệp tải lên không hợp lệ.")
			}
			remaining := s.maxUploadBytes - totalBytes
			if remaining <= 0 {
				return httpx.BadRequest("Tên hoặc dung lượng tệp tải lên không hợp lệ.")
			}
			_, err := s.files.MkdirAllNoSymlinks(
				filepath.ToSlash(filepath.Join(chatStorageDirectory, fmt.Sprintf("%d", conversationID))), 0o750,
			)
			if err != nil {
				return httpx.ServiceUnavailable("Không thể tạo vùng lưu tệp trò chuyện.", err)
			}
			storedName, err := cryptox.UUIDString()
			if err != nil {
				return httpx.ServiceUnavailable("Không thể tạo tên tệp an toàn.", err)
			}
			storagePath := filepath.ToSlash(filepath.Join(chatStorageDirectory, fmt.Sprintf("%d", conversationID), storedName))
			counter := &countingReader{reader: part}
			if err := s.files.AtomicWrite(storagePath, 0o640, remaining, counter); err != nil {
				if errors.Is(err, filesystem.ErrTooLarge) {
					return httpx.BadRequest("Tên hoặc dung lượng tệp tải lên không hợp lệ.")
				}
				return httpx.ServiceUnavailable("Không thể lưu tệp đính kèm.", err)
			}
			totalBytes += counter.count
			uploadedPaths = append(uploadedPaths, storagePath)
			uploaded = append(uploaded, attachmentInput{
				Source:       "upload",
				StoragePath:  storagePath,
				OriginalName: originalName,
				MimeType:     mimeTypeForName(originalName),
				FileSize:     counter.count,
			})
			return nil
		}(); err != nil {
			return err
		}
	}

	var sambaPaths []string
	if strings.TrimSpace(sambaJSON) != "" {
		if err := json.Unmarshal([]byte(sambaJSON), &sambaPaths); err != nil {
			return httpx.BadRequest("Danh sách tệp từ Storage không hợp lệ.")
		}
	}
	if len(sambaPaths)+len(uploaded) > maxChatAttachments ||
		(strings.TrimSpace(content) == "" && len(sambaPaths) == 0 && len(uploaded) == 0) {
		return httpx.BadRequest("Có thể gửi tối đa 10 tệp trong một tin nhắn.")
	}
	sambaAttachments, err := s.sambaAttachments(sambaPaths)
	if err != nil {
		return httpx.BadRequest(err.Error())
	}
	attachments := append(sambaAttachments, uploaded...)
	s.typing.update(conversationID, principal.ID, principal.DisplayName, false)
	messageID, err := s.insertMessage(r.Context(), conversationID, principal.ID, content, attachments)
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound("Không tìm thấy cuộc trò chuyện hoặc bạn không còn là thành viên.")
	}
	if err != nil {
		return httpx.ServiceUnavailable("Không thể gửi tin nhắn. Hãy kiểm tra migration database.", err)
	}
	cleanup = false
	return httpx.JSON(w, http.StatusCreated, map[string]any{"id": messageID})
}

func (s *Service) getAttachment(w http.ResponseWriter, r *http.Request) error {
	attachmentID, err := positivePathID(r)
	if err != nil {
		return httpx.BadRequest("Tệp đính kèm không hợp lệ.")
	}
	principal, _ := access.PrincipalFrom(r.Context())
	var source, storagePath, originalName, mimeType string
	var fileSize int64
	err = s.pool.QueryRow(r.Context(), `
SELECT attachment.source,attachment.storage_path,attachment.original_name,
       attachment.mime_type,attachment.file_size
FROM chat_attachments attachment
JOIN chat_messages message ON message.id=attachment.message_id
JOIN chat_members member ON member.conversation_id=message.conversation_id
WHERE attachment.id=$1 AND member.user_id=$2 AND message.revoked_at IS NULL
  AND NOT EXISTS(SELECT 1 FROM chat_message_hidden hidden
                 WHERE hidden.message_id=message.id AND hidden.user_id=$2)`, attachmentID, principal.ID).Scan(
		&source, &storagePath, &originalName, &mimeType, &fileSize,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound("Không tìm thấy tệp đính kèm.")
	}
	if err != nil {
		return httpx.ServiceUnavailable("Không thể mở tệp đính kèm.", err)
	}
	resolved, err := s.resolveAttachmentPath(source, storagePath)
	if err != nil {
		return httpx.NotFound(err.Error())
	}
	if fileSize < 0 {
		return httpx.NotFound("Tệp đính kèm không hợp lệ.")
	}
	file, err := s.files.Open(resolved)
	if err != nil {
		return httpx.NotFound("Tệp đính kèm không còn tồn tại.")
	}
	defer file.Close()
	return serveAttachmentFile(w, r, file, originalName, mimeType)
}

func serveAttachmentFile(w http.ResponseWriter, r *http.Request, file *os.File, originalName, mimeType string) error {
	info, err := file.Stat()
	if err != nil || !info.Mode().IsRegular() {
		return httpx.NotFound("Tệp đính kèm không còn tồn tại.")
	}
	if mimeType == "" {
		mimeType = mimeTypeForName(originalName)
	}
	w.Header().Set("Content-Type", mimeType)
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; media-src 'self'")
	if r.URL.Query().Get("download") == "1" {
		w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": safeDownloadName(originalName)}))
	}
	http.ServeContent(w, r, originalName, info.ModTime(), file)
	return nil
}

func (s *Service) isConversationMember(ctx context.Context, conversationID, userID int64) (bool, error) {
	var member bool
	err := s.pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM chat_members WHERE conversation_id=$1 AND user_id=$2)`, conversationID, userID).Scan(&member)
	return member, err
}

func (s *Service) resolveAttachmentPath(source, storagePath string) (string, error) {
	clean, err := filesystem.CleanRelative(storagePath)
	if err != nil || clean == "" {
		return "", errors.New("Đường dẫn tệp không hợp lệ.")
	}
	generic := filepath.ToSlash(clean)
	internal := isChatStoragePath(generic)
	if source == "upload" && !internal {
		return "", errors.New("Vùng lưu tệp trò chuyện không hợp lệ.")
	}
	if source == "samba" && internal {
		return "", errors.New("Đường dẫn tệp không hợp lệ.")
	}
	if source != "upload" && source != "samba" {
		return "", errors.New("Tệp đính kèm không hợp lệ.")
	}
	if _, err := s.files.Stat(clean); err != nil {
		return "", errors.New("Không thể truy cập tệp đính kèm.")
	}
	return filepath.ToSlash(clean), nil
}

func isChatStoragePath(path string) bool {
	for _, directory := range []string{chatStorageDirectory, legacyChatStorageDirectory} {
		if path == directory || strings.HasPrefix(path, directory+"/") {
			return true
		}
	}
	return false
}

func multipartFileName(part *multipart.Part) string {
	_, parameters, err := mime.ParseMediaType(part.Header.Get("Content-Disposition"))
	if err != nil {
		return ""
	}
	return parameters["filename"]
}

func validUploadName(name string) bool {
	if name == "" || len(name) > 255 || !utf8.ValidString(name) || name == "." || name == ".." ||
		strings.ContainsAny(name, "/\\\x00") {
		return false
	}
	for _, character := range name {
		if character < 32 || character == 127 {
			return false
		}
	}
	return true
}

func safeDownloadName(name string) string {
	var output strings.Builder
	for _, character := range name {
		if character < 32 || character == 127 || character == '"' || character == '\\' || character == '/' {
			output.WriteRune('_')
		} else {
			output.WriteRune(character)
		}
	}
	if output.Len() == 0 {
		return "attachment"
	}
	return output.String()
}

func readMultipartField(reader io.Reader, maximum int64) (string, error) {
	data, err := io.ReadAll(io.LimitReader(reader, maximum+1))
	if err != nil {
		return "", err
	}
	if int64(len(data)) > maximum {
		return "", errors.New("multipart field exceeds maximum size")
	}
	return string(data), nil
}

type countingReader struct {
	reader io.Reader
	count  int64
}

func (r *countingReader) Read(buffer []byte) (int, error) {
	read, err := r.reader.Read(buffer)
	r.count += int64(read)
	return read, err
}

func (s *Service) removeUploadedPaths(paths []string) {
	for _, path := range paths {
		_ = s.files.Remove(path, false)
	}
}

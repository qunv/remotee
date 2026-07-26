package chat

import (
	"net/http"
	"path/filepath"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/qunv/server-manager/remotee/internal/platform/filesystem"
	"github.com/qunv/server-manager/remotee/internal/platform/httpx"
)

const (
	maxMessageLength     = 4000
	maxChatAttachments   = 10
	maxManagedPathLength = 1024
)

type Service struct {
	pool           *pgxpool.Pool
	files          *filesystem.Root
	typing         *typingStore
	maxUploadBytes int64
}

func New(pool *pgxpool.Pool, fileRoot string, maxUploadBytes int64) (*Service, error) {
	root, err := filesystem.OpenRoot(fileRoot)
	if err != nil {
		return nil, err
	}
	return &Service{pool: pool, files: root, typing: newTypingStore(), maxUploadBytes: maxUploadBytes}, nil
}

func (s *Service) Register(mux *http.ServeMux, authorize func(httpx.Handler, bool) http.Handler) {
	mux.Handle("GET /api/chat/users", authorize(s.listUsers, false))
	mux.Handle("GET /api/chat/friends", authorize(s.listFriends, false))
	mux.Handle("POST /api/friends/requests", authorize(s.createFriendRequest, false))
	mux.Handle("POST /api/friends/requests/{id}/accept", authorize(s.acceptFriendRequest, false))
	mux.Handle("DELETE /api/friends/requests/{id}", authorize(s.deleteFriendRequest, false))
	mux.Handle("POST /api/friends/notifications/read", authorize(s.markFriendNotificationsRead, false))
	mux.Handle("DELETE /api/friends/notifications/{id}", authorize(s.dismissFriendNotification, false))
	mux.Handle("PUT /api/chat/presence", authorize(s.updatePresence, false))
	mux.Handle("GET /api/chat/conversations", authorize(s.listConversations, false))
	mux.Handle("POST /api/chat/conversations", authorize(s.createConversation, false))
	mux.Handle("PUT /api/chat/conversations/{id}/typing", authorize(s.updateTyping, false))
	mux.Handle("GET /api/chat/conversations/{id}/messages", authorize(s.listMessages, false))
	mux.Handle("POST /api/chat/conversations/{id}/messages", authorize(s.createMessage, false))
	mux.Handle("POST /api/chat/conversations/{id}/uploads", authorize(s.uploadMessage, false))
	mux.Handle("GET /api/chat/attachments/{id}", authorize(s.getAttachment, false))
	mux.Handle("PUT /api/chat/messages/{id}", authorize(s.editMessage, false))
	mux.Handle("DELETE /api/chat/messages/{id}", authorize(s.hideMessage, false))
	mux.Handle("POST /api/chat/messages/{id}/revoke", authorize(s.revokeMessage, false))
}

func mimeTypeForName(name string) string {
	switch lowerExtension(name) {
	case ".jpg", ".jpeg":
		return "image/jpeg"
	case ".png":
		return "image/png"
	case ".gif":
		return "image/gif"
	case ".webp":
		return "image/webp"
	case ".svg":
		return "image/svg+xml"
	case ".mp4":
		return "video/mp4"
	case ".webm":
		return "video/webm"
	case ".mov":
		return "video/quicktime"
	case ".mkv":
		return "video/x-matroska"
	case ".mp3":
		return "audio/mpeg"
	case ".wav":
		return "audio/wav"
	case ".ogg":
		return "audio/ogg"
	case ".pdf":
		return "application/pdf"
	case ".txt", ".log":
		return "text/plain; charset=utf-8"
	case ".csv":
		return "text/csv; charset=utf-8"
	case ".json":
		return "application/json"
	case ".zip":
		return "application/zip"
	default:
		return "application/octet-stream"
	}
}

func lowerExtension(name string) string {
	return strings.ToLower(filepath.Ext(name))
}

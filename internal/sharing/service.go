package sharing

import (
	"context"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/qunv/server-manager/remotee/internal/access"
	"github.com/qunv/server-manager/remotee/internal/platform/httpx"
	"github.com/qunv/server-manager/remotee/internal/privatedrive"
)

const unlockCookieName = "SM_SHARE_UNLOCK"

type Authenticator interface {
	OptionalPrincipal(*http.Request) (access.Principal, bool, error)
}

type Auditor interface {
	Write(context.Context, int64, string, string, any)
}

type Service struct {
	repo           ShareRepository
	drive          *privatedrive.Store
	auth           Authenticator
	audit          Auditor
	logger         *slog.Logger
	maxUploadBytes int64
	trustProxy     bool
	secureCookies  bool
	unlockAttempts *unlockAttemptLimiter
}

func NewService(repo ShareRepository, drive *privatedrive.Store, auth Authenticator, audit Auditor, logger *slog.Logger, maxUploadBytes int64, trustProxy, secureCookies bool) *Service {
	if logger == nil {
		logger = slog.Default()
	}
	return &Service{
		repo: repo, drive: drive, auth: auth, audit: audit, logger: logger,
		maxUploadBytes: maxUploadBytes, trustProxy: trustProxy, secureCookies: secureCookies,
		unlockAttempts: newUnlockAttemptLimiter(10, 15*time.Minute),
	}
}

func (s *Service) Register(mux *http.ServeMux, authorize func(httpx.Handler, bool) http.Handler) {
	mux.Handle("GET /api/file-shares", authorize(s.listShares, false))
	mux.Handle("POST /api/file-shares", authorize(s.createShare, false))
	mux.Handle("DELETE /api/file-shares", authorize(s.revokeShare, false))
	mux.Handle("GET /api/drive/share-options", authorize(s.getShareOptions, false))
	mux.Handle("PUT /api/drive/share-options", authorize(s.putShareOptions, false))
	mux.Handle("GET /api/drive/share-qr", authorize(s.shareQR, false))

	mux.HandleFunc("GET /share/{token}", httpx.Adapt(s.publicShare))
	mux.HandleFunc("POST /share/{token}/unlock", httpx.Adapt(s.unlockShare))
	mux.HandleFunc("POST /share/{token}/upload", httpx.Adapt(s.uploadToShare))
	mux.HandleFunc("GET /share/{token}/download", httpx.Adapt(s.downloadShare))
}

func (s *Service) Start(ctx context.Context) {
	s.repo.CleanupUnlocks(ctx)
	s.repo.CleanupDownloadReservations(ctx)
	go func() {
		ticker := time.NewTicker(time.Hour)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				s.repo.CleanupUnlocks(ctx)
				s.repo.CleanupDownloadReservations(ctx)
				s.unlockAttempts.cleanup(time.Now())
			}
		}
	}()
}

func (s *Service) auditWrite(ctx context.Context, actorID int64, action, target string, details any) {
	if s.audit != nil && actorID > 0 {
		s.audit.Write(ctx, actorID, action, target, details)
	}
}

func actorFromPrincipal(principal access.Principal, authenticated bool, publicName string) privatedrive.Actor {
	if authenticated {
		return privatedrive.Actor{ID: principal.ID, Username: principal.Username, DisplayName: principal.DisplayName}
	}
	return privatedrive.Actor{ID: 0, Username: "public-link", DisplayName: publicName}
}

func validShareToken(token string) bool {
	if len(token) == 36 {
		for _, character := range token {
			if !((character >= 'a' && character <= 'z') || (character >= 'A' && character <= 'Z') ||
				(character >= '0' && character <= '9') || character == '-') {
				return false
			}
		}
		return true
	}
	if len(token) == 64 {
		for _, character := range token {
			if !((character >= '0' && character <= '9') || (character >= 'a' && character <= 'f') ||
				(character >= 'A' && character <= 'F')) {
				return false
			}
		}
		return true
	}
	return false
}

func isFirmwareToken(token string) bool { return len(token) == 64 && validShareToken(token) }

func validUUID(value string) bool {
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

func queryEscape(value string) string { return url.QueryEscape(value) }

func requestScheme(r *http.Request, trustProxy bool) string {
	if trustProxy {
		forwarded := strings.ToLower(strings.TrimSpace(strings.Split(r.Header.Get("X-Forwarded-Proto"), ",")[0]))
		if forwarded == "http" || forwarded == "https" {
			return forwarded
		}
	}
	if r.TLS != nil {
		return "https"
	}
	return "http"
}

type attemptEntry struct {
	failures int
	resetAt  time.Time
}

type unlockAttemptLimiter struct {
	mu      sync.Mutex
	entries map[string]attemptEntry
	limit   int
	window  time.Duration
}

func newUnlockAttemptLimiter(limit int, window time.Duration) *unlockAttemptLimiter {
	return &unlockAttemptLimiter{entries: map[string]attemptEntry{}, limit: limit, window: window}
}

func (l *unlockAttemptLimiter) Allowed(key string, now time.Time) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	entry, ok := l.entries[key]
	if !ok || !now.Before(entry.resetAt) {
		delete(l.entries, key)
		return true
	}
	return entry.failures < l.limit
}

func (l *unlockAttemptLimiter) Failed(key string, now time.Time) {
	l.mu.Lock()
	defer l.mu.Unlock()
	entry, ok := l.entries[key]
	if !ok || !now.Before(entry.resetAt) {
		entry = attemptEntry{resetAt: now.Add(l.window)}
	}
	entry.failures++
	l.entries[key] = entry
}

func (l *unlockAttemptLimiter) Clear(key string) {
	l.mu.Lock()
	delete(l.entries, key)
	l.mu.Unlock()
}

func (l *unlockAttemptLimiter) cleanup(now time.Time) {
	l.mu.Lock()
	for key, entry := range l.entries {
		if !now.Before(entry.resetAt) {
			delete(l.entries, key)
		}
	}
	l.mu.Unlock()
}

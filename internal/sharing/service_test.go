package sharing

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"reflect"
	"sort"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/qunv/server-manager/remotee/internal/access"
	"github.com/qunv/server-manager/remotee/internal/platform/httpx"
	"github.com/qunv/server-manager/remotee/internal/privatedrive"
)

const testToken = "11111111-1111-4111-8111-111111111111"

type fakeRepository struct {
	mu                 sync.Mutex
	shares             map[string]Share
	unlocks            map[string]map[string]time.Time
	allowed            map[int64]bool
	reservations       map[string]string
	reservationCounter int
	increments         int
}

func newFakeRepository() *fakeRepository {
	return &fakeRepository{
		shares: map[string]Share{}, unlocks: map[string]map[string]time.Time{}, allowed: map[int64]bool{},
		reservations: map[string]string{},
	}
}

func (f *fakeRepository) ListByCreator(_ context.Context, creatorID int64) ([]Share, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	items := make([]Share, 0)
	for _, share := range f.shares {
		if share.CreatedBy == creatorID {
			items = append(items, share)
		}
	}
	sort.Slice(items, func(i, j int) bool { return items[i].Token < items[j].Token })
	return items, nil
}

func (f *fakeRepository) Find(_ context.Context, token string) (Share, bool, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	share, ok := f.shares[token]
	return share, ok, nil
}

func (f *fakeRepository) Create(_ context.Context, token, relativePath, identity string, creatorID int64, lifetimeHours int, accessScope string, recipients []int64) (Share, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	share := Share{
		Token: token, RelativePath: relativePath, FileIdentity: identity, CreatedBy: creatorID,
		CreatedByName: "Operator", AccessScope: accessScope, RecipientCount: int64(len(recipients)),
		CreatedAt: time.Now().UTC().Format(time.RFC3339), ExpiresAt: time.Now().Add(time.Duration(lifetimeHours) * time.Hour).UTC().Format(time.RFC3339), Status: "active",
	}
	if len(recipients) > 0 {
		share.RecipientNames = "Recipient"
	}
	f.shares[token] = share
	return share, nil
}

func (f *fakeRepository) Revoke(_ context.Context, token string, actorID int64, admin bool) (bool, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	share, ok := f.shares[token]
	if !ok || share.Status != "active" || (!admin && share.CreatedBy != actorID) {
		return false, nil
	}
	share.Status = "revoked"
	share.RevokedAt = time.Now().UTC().Format(time.RFC3339)
	f.shares[token] = share
	return true, nil
}

func (f *fakeRepository) ReserveDownload(_ context.Context, token string, maximum int) (string, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	share, ok := f.shares[token]
	if !ok || share.Status != "active" {
		return "", ErrShareInactive
	}
	active := int64(0)
	for _, reservedToken := range f.reservations {
		if reservedToken == token {
			active++
		}
	}
	if maximum > 0 && share.DownloadCount+active >= int64(maximum) {
		return "", ErrDownloadLimit
	}
	f.reservationCounter++
	id := fmt.Sprintf("00000000-0000-4000-8000-%012d", f.reservationCounter)
	f.reservations[id] = token
	return id, nil
}

func (f *fakeRepository) CommitDownload(_ context.Context, reservationID string) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	token, ok := f.reservations[reservationID]
	if !ok {
		return ErrDownloadReservationMissing
	}
	delete(f.reservations, reservationID)
	share, ok := f.shares[token]
	if !ok {
		return ErrShareInactive
	}
	share.DownloadCount++
	share.LastDownloadedAt = time.Now().UTC().Format(time.RFC3339)
	f.shares[token] = share
	f.increments++
	return nil
}

func (f *fakeRepository) ReleaseDownload(_ context.Context, reservationID string) error {
	f.mu.Lock()
	delete(f.reservations, reservationID)
	f.mu.Unlock()
	return nil
}

func (f *fakeRepository) downloadState() (increments, reservations int) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.increments, len(f.reservations)
}

func (f *fakeRepository) CanAccess(_ context.Context, share Share, userID int64, authenticated bool) (bool, error) {
	if share.AccessScope == "public" {
		return true, nil
	}
	if !authenticated {
		return false, nil
	}
	if share.CreatedBy == userID {
		return true, nil
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.allowed[userID], nil
}

func (f *fakeRepository) EnsureUnlockKey(_ context.Context, key, token string, expiry time.Time) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	if f.unlocks[key] == nil {
		f.unlocks[key] = map[string]time.Time{}
	}
	f.unlocks[key][token] = expiry
	return nil
}

func (f *fakeRepository) IsUnlocked(_ context.Context, key, token string) (bool, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	expiry, ok := f.unlocks[key][token]
	return ok && expiry.After(time.Now()), nil
}

func (f *fakeRepository) CleanupDownloadReservations(_ context.Context) {}

func (f *fakeRepository) CleanupUnlocks(_ context.Context) {
	f.mu.Lock()
	defer f.mu.Unlock()
	now := time.Now()
	for key, tokens := range f.unlocks {
		for token, expiry := range tokens {
			if !expiry.After(now) {
				delete(tokens, token)
			}
		}
		if len(tokens) == 0 {
			delete(f.unlocks, key)
		}
	}
}

type fakeAuthenticator struct {
	principal     access.Principal
	authenticated bool
	err           error
}

func (f *fakeAuthenticator) OptionalPrincipal(_ *http.Request) (access.Principal, bool, error) {
	return f.principal, f.authenticated, f.err
}

type auditEvent struct {
	actorID int64
	action  string
	target  string
	details any
}

type fakeAuditor struct {
	mu     sync.Mutex
	events []auditEvent
}

func (f *fakeAuditor) Write(_ context.Context, actorID int64, action, target string, details any) {
	f.mu.Lock()
	f.events = append(f.events, auditEvent{actorID: actorID, action: action, target: target, details: details})
	f.mu.Unlock()
}

func sharingTestService(t *testing.T, maxUploadBytes int64) (*Service, *fakeRepository, *privatedrive.Store, string, *fakeAuthenticator, *fakeAuditor) {
	t.Helper()
	root := t.TempDir()
	drive, err := privatedrive.New(root)
	if err != nil {
		t.Fatal(err)
	}
	repo := newFakeRepository()
	auth := &fakeAuthenticator{}
	audit := &fakeAuditor{}
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	service := NewService(repo, drive, auth, audit, logger, maxUploadBytes, false, false)
	return service, repo, drive, root, auth, audit
}

func registerTestService(service *Service) *http.ServeMux {
	mux := http.NewServeMux()
	authorize := func(handler httpx.Handler, _ bool) http.Handler { return httpx.Adapt(handler) }
	service.Register(mux, authorize)
	return mux
}

func addTestShare(t *testing.T, repo *fakeRepository, root, relative string, directory bool, accessScope string) Share {
	t.Helper()
	absolute := filepath.Join(root, filepath.FromSlash(relative))
	if directory {
		if err := os.MkdirAll(absolute, 0o755); err != nil {
			t.Fatal(err)
		}
	} else {
		if err := os.MkdirAll(filepath.Dir(absolute), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(absolute, []byte("shared contents"), 0o640); err != nil {
			t.Fatal(err)
		}
	}
	identity, err := privatedrive.IdentityForPath(absolute)
	if err != nil {
		t.Fatal(err)
	}
	share := Share{
		Token: testToken, RelativePath: filepath.ToSlash(relative), FileIdentity: identity,
		CreatedBy: 7, CreatedByName: "Operator", AccessScope: accessScope,
		CreatedAt: time.Now().Add(-time.Hour).UTC().Format(time.RFC3339),
		ExpiresAt: time.Now().Add(24 * time.Hour).UTC().Format(time.RFC3339), Status: "active",
	}
	repo.shares[testToken] = share
	return share
}

func TestPublicFilePageAndDownloadHeaders(t *testing.T) {
	service, repo, _, root, _, _ := sharingTestService(t, 1<<20)
	addTestShare(t, repo, root, "notes.txt", false, "public")
	mux := registerTestService(service)

	page := httptest.NewRecorder()
	mux.ServeHTTP(page, httptest.NewRequest(http.MethodGet, "/share/"+testToken, nil))
	if page.Code != http.StatusOK || !strings.Contains(page.Body.String(), "notes.txt") {
		t.Fatalf("page status/body = %d %q", page.Code, page.Body.String())
	}
	if page.Header().Get("Cache-Control") != "private, no-store" || !strings.Contains(page.Header().Get("Content-Security-Policy"), "frame-ancestors 'none'") {
		t.Fatalf("missing private share headers: %#v", page.Header())
	}

	download := httptest.NewRecorder()
	mux.ServeHTTP(download, httptest.NewRequest(http.MethodGet, "/share/"+testToken+"/download", nil))
	if download.Code != http.StatusOK || download.Body.String() != "shared contents" {
		t.Fatalf("download status/body = %d %q", download.Code, download.Body.String())
	}
	if !strings.Contains(download.Header().Get("Content-Disposition"), "notes.txt") || repo.increments != 1 {
		t.Fatalf("download headers/increments = %#v %d", download.Header(), repo.increments)
	}
}

func TestPasswordUnlockCookieAndRateLimit(t *testing.T) {
	service, repo, drive, root, _, _ := sharingTestService(t, 1<<20)
	service.secureCookies = true
	share := addTestShare(t, repo, root, "secret.txt", false, "public")
	if err := drive.SaveShareOptions(t.Context(), testToken, "open-sesame", privatedrive.ShareOptions{PasswordProtected: true, Title: "Secret"}); err != nil {
		t.Fatal(err)
	}
	mux := registerTestService(service)

	locked := httptest.NewRecorder()
	mux.ServeHTTP(locked, httptest.NewRequest(http.MethodGet, "/share/"+testToken, nil))
	if locked.Code != http.StatusOK || !strings.Contains(locked.Body.String(), "PASSWORD PROTECTED") {
		t.Fatalf("locked page = %d %q", locked.Code, locked.Body.String())
	}

	wrong := httptest.NewRecorder()
	wrongRequest := httptest.NewRequest(http.MethodPost, "/share/"+testToken+"/unlock", strings.NewReader(url.Values{"password": {"wrong"}}.Encode()))
	wrongRequest.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	mux.ServeHTTP(wrong, wrongRequest)
	if wrong.Code != http.StatusUnauthorized || !strings.Contains(wrong.Body.String(), "Mật khẩu không đúng") {
		t.Fatalf("wrong password = %d %q", wrong.Code, wrong.Body.String())
	}

	unlocked := httptest.NewRecorder()
	unlockRequest := httptest.NewRequest(http.MethodPost, "/share/"+testToken+"/unlock", strings.NewReader(url.Values{"password": {"open-sesame"}}.Encode()))
	unlockRequest.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	mux.ServeHTTP(unlocked, unlockRequest)
	if unlocked.Code != http.StatusSeeOther {
		t.Fatalf("unlock status = %d body=%q", unlocked.Code, unlocked.Body.String())
	}
	cookies := unlocked.Result().Cookies()
	if len(cookies) != 1 || cookies[0].Name != unlockCookieName || cookies[0].Path != "/share/"+testToken || !cookies[0].Secure {
		t.Fatalf("unlock cookies = %#v", cookies)
	}
	pageRequest := httptest.NewRequest(http.MethodGet, "/share/"+testToken, nil)
	pageRequest.AddCookie(cookies[0])
	page := httptest.NewRecorder()
	mux.ServeHTTP(page, pageRequest)
	if page.Code != http.StatusOK || strings.Contains(page.Body.String(), "PASSWORD PROTECTED") || !strings.Contains(page.Body.String(), filepath.Base(share.RelativePath)) {
		t.Fatalf("unlocked page = %d %q", page.Code, page.Body.String())
	}

	service.unlockAttempts = newUnlockAttemptLimiter(1, time.Hour)
	first := httptest.NewRecorder()
	firstRequest := httptest.NewRequest(http.MethodPost, "/share/"+testToken+"/unlock", strings.NewReader("password=wrong"))
	firstRequest.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	mux.ServeHTTP(first, firstRequest)
	limited := httptest.NewRecorder()
	limitedRequest := httptest.NewRequest(http.MethodPost, "/share/"+testToken+"/unlock", strings.NewReader("password=wrong"))
	limitedRequest.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	mux.ServeHTTP(limited, limitedRequest)
	if limited.Code != http.StatusTooManyRequests {
		t.Fatalf("rate limit status = %d", limited.Code)
	}
}

func TestPrivateShareRedirectsAndRejectsUnauthorizedAccount(t *testing.T) {
	service, repo, _, root, auth, _ := sharingTestService(t, 1<<20)
	addTestShare(t, repo, root, "private.txt", false, "users")
	mux := registerTestService(service)

	redirect := httptest.NewRecorder()
	mux.ServeHTTP(redirect, httptest.NewRequest(http.MethodGet, "/share/"+testToken+"?path=child", nil))
	if redirect.Code != http.StatusFound || !strings.HasPrefix(redirect.Header().Get("Location"), "/login?next=") {
		t.Fatalf("redirect = %d %q", redirect.Code, redirect.Header().Get("Location"))
	}

	auth.authenticated = true
	auth.principal = access.Principal{ID: 99, Username: "blocked", DisplayName: "Blocked", Role: access.RoleViewer}
	denied := httptest.NewRecorder()
	mux.ServeHTTP(denied, httptest.NewRequest(http.MethodGet, "/share/"+testToken, nil))
	if denied.Code != http.StatusForbidden || !strings.Contains(denied.Body.String(), "không được cấp quyền") {
		t.Fatalf("denied = %d %q", denied.Code, denied.Body.String())
	}
}

func TestSharedDirectoryRejectsTraversalAndSymlink(t *testing.T) {
	service, repo, _, root, _, _ := sharingTestService(t, 1<<20)
	addTestShare(t, repo, root, "folder", true, "public")
	outside := filepath.Join(t.TempDir(), "outside.txt")
	if err := os.WriteFile(outside, []byte("outside"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outside, filepath.Join(root, "folder", "link.txt")); err != nil {
		t.Skipf("symlink unavailable: %v", err)
	}
	mux := registerTestService(service)

	for _, target := range []string{"../outside.txt", "link.txt"} {
		response := httptest.NewRecorder()
		mux.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/share/"+testToken+"/download?path="+url.QueryEscape(target), nil))
		if response.Code != http.StatusNotFound {
			t.Fatalf("target %q status = %d body=%q", target, response.Code, response.Body.String())
		}
	}
}

func TestDownloadReservationsPreventConcurrentQuotaOverrun(t *testing.T) {
	repo := newFakeRepository()
	repo.shares[testToken] = Share{Token: testToken, Status: "active"}
	first, err := repo.ReserveDownload(t.Context(), testToken, 1)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := repo.ReserveDownload(t.Context(), testToken, 1); !errors.Is(err, ErrDownloadLimit) {
		t.Fatalf("second reservation error = %v", err)
	}
	if err := repo.ReleaseDownload(t.Context(), first); err != nil {
		t.Fatal(err)
	}
	second, err := repo.ReserveDownload(t.Context(), testToken, 1)
	if err != nil {
		t.Fatal(err)
	}
	if err := repo.CommitDownload(t.Context(), second); err != nil {
		t.Fatal(err)
	}
	if _, err := repo.ReserveDownload(t.Context(), testToken, 1); !errors.Is(err, ErrDownloadLimit) {
		t.Fatalf("reservation after committed download error = %v", err)
	}
}

func TestConditionalDownloadReleasesReservation(t *testing.T) {
	service, repo, drive, root, _, _ := sharingTestService(t, 1<<20)
	addTestShare(t, repo, root, "conditional.txt", false, "public")
	if err := drive.SaveShareOptions(t.Context(), testToken, "", privatedrive.ShareOptions{MaxDownloads: 1}); err != nil {
		t.Fatal(err)
	}
	mux := registerTestService(service)

	conditional := httptest.NewRecorder()
	conditionalRequest := httptest.NewRequest(http.MethodGet, "/share/"+testToken+"/download", nil)
	conditionalRequest.Header.Set("If-Modified-Since", time.Now().Add(24*time.Hour).UTC().Format(http.TimeFormat))
	mux.ServeHTTP(conditional, conditionalRequest)
	if conditional.Code != http.StatusNotModified || repo.increments != 0 || len(repo.reservations) != 0 {
		t.Fatalf("conditional download status=%d increments=%d reservations=%d", conditional.Code, repo.increments, len(repo.reservations))
	}

	download := httptest.NewRecorder()
	mux.ServeHTTP(download, httptest.NewRequest(http.MethodGet, "/share/"+testToken+"/download", nil))
	if download.Code != http.StatusOK || repo.increments != 1 || len(repo.reservations) != 0 {
		t.Fatalf("download after 304 status=%d increments=%d reservations=%d", download.Code, repo.increments, len(repo.reservations))
	}
}

func TestDownloadLimitAndRangeCounting(t *testing.T) {
	service, repo, drive, root, _, _ := sharingTestService(t, 1<<20)
	addTestShare(t, repo, root, "limit.txt", false, "public")
	if err := drive.SaveShareOptions(t.Context(), testToken, "", privatedrive.ShareOptions{MaxDownloads: 1}); err != nil {
		t.Fatal(err)
	}
	mux := registerTestService(service)

	head := httptest.NewRecorder()
	mux.ServeHTTP(head, httptest.NewRequest(http.MethodHead, "/share/"+testToken+"/download", nil))
	if head.Code != http.StatusOK || head.Body.Len() != 0 || repo.increments != 0 {
		t.Fatalf("head status/body/increments = %d/%d/%d", head.Code, head.Body.Len(), repo.increments)
	}

	partial := httptest.NewRecorder()
	partialRequest := httptest.NewRequest(http.MethodGet, "/share/"+testToken+"/download", nil)
	partialRequest.Header.Set("Range", "bytes=1-")
	mux.ServeHTTP(partial, partialRequest)
	if partial.Code != http.StatusPartialContent || repo.increments != 0 {
		t.Fatalf("partial status/increments = %d/%d", partial.Code, repo.increments)
	}

	first := httptest.NewRecorder()
	mux.ServeHTTP(first, httptest.NewRequest(http.MethodGet, "/share/"+testToken+"/download", nil))
	if first.Code != http.StatusOK || repo.increments != 1 {
		t.Fatalf("first download = %d increments=%d", first.Code, repo.increments)
	}
	second := httptest.NewRecorder()
	mux.ServeHTTP(second, httptest.NewRequest(http.MethodGet, "/share/"+testToken+"/download", nil))
	if second.Code != http.StatusTooManyRequests || !strings.Contains(second.Body.String(), "giới hạn") {
		t.Fatalf("second download = %d %q", second.Code, second.Body.String())
	}
}

type blockingResponseWriter struct {
	*httptest.ResponseRecorder
	started chan struct{}
	release chan struct{}
	once    sync.Once
}

func (w *blockingResponseWriter) Write(data []byte) (int, error) {
	w.once.Do(func() { close(w.started) })
	<-w.release
	return w.ResponseRecorder.Write(data)
}

type partialFailureResponseWriter struct {
	*httptest.ResponseRecorder
}

func (w *partialFailureResponseWriter) Write(data []byte) (int, error) {
	if len(data) == 0 {
		return 0, fmt.Errorf("simulated stream failure")
	}
	written := min(3, len(data))
	_, _ = w.ResponseRecorder.Write(data[:written])
	return written, fmt.Errorf("simulated stream failure")
}

func TestConcurrentDownloadReservationEnforcesLimit(t *testing.T) {
	service, repo, drive, root, _, _ := sharingTestService(t, 1<<20)
	addTestShare(t, repo, root, "concurrent.txt", false, "public")
	if err := drive.SaveShareOptions(t.Context(), testToken, "", privatedrive.ShareOptions{MaxDownloads: 1}); err != nil {
		t.Fatal(err)
	}
	mux := registerTestService(service)
	first := &blockingResponseWriter{
		ResponseRecorder: httptest.NewRecorder(),
		started:          make(chan struct{}),
		release:          make(chan struct{}),
	}
	done := make(chan struct{})
	go func() {
		mux.ServeHTTP(first, httptest.NewRequest(http.MethodGet, "/share/"+testToken+"/download", nil))
		close(done)
	}()
	select {
	case <-first.started:
	case <-time.After(2 * time.Second):
		t.Fatal("first download did not begin streaming")
	}
	increments, reservations := repo.downloadState()
	if increments != 0 || reservations != 1 {
		t.Fatalf("in-flight download state = increments %d reservations %d", increments, reservations)
	}
	second := httptest.NewRecorder()
	mux.ServeHTTP(second, httptest.NewRequest(http.MethodGet, "/share/"+testToken+"/download", nil))
	if second.Code != http.StatusTooManyRequests {
		t.Fatalf("concurrent second download status = %d body=%q", second.Code, second.Body.String())
	}
	close(first.release)
	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("first download did not finish")
	}
	increments, reservations = repo.downloadState()
	if first.Code != http.StatusOK || increments != 1 || reservations != 0 {
		t.Fatalf("completed download state = status %d increments %d reservations %d", first.Code, increments, reservations)
	}
}

func TestFailedDownloadStreamReleasesReservation(t *testing.T) {
	service, repo, drive, root, _, _ := sharingTestService(t, 1<<20)
	addTestShare(t, repo, root, "failure.txt", false, "public")
	if err := drive.SaveShareOptions(t.Context(), testToken, "", privatedrive.ShareOptions{MaxDownloads: 1}); err != nil {
		t.Fatal(err)
	}
	mux := registerTestService(service)
	failed := &partialFailureResponseWriter{ResponseRecorder: httptest.NewRecorder()}
	mux.ServeHTTP(failed, httptest.NewRequest(http.MethodGet, "/share/"+testToken+"/download", nil))
	increments, reservations := repo.downloadState()
	if increments != 0 || reservations != 0 {
		t.Fatalf("failed stream state = increments %d reservations %d", increments, reservations)
	}

	retry := httptest.NewRecorder()
	mux.ServeHTTP(retry, httptest.NewRequest(http.MethodGet, "/share/"+testToken+"/download", nil))
	if retry.Code != http.StatusOK {
		t.Fatalf("retry status = %d body=%q", retry.Code, retry.Body.String())
	}
	increments, reservations = repo.downloadState()
	if increments != 1 || reservations != 0 {
		t.Fatalf("retry state = increments %d reservations %d", increments, reservations)
	}
}

func multipartRequest(t *testing.T, targetPath string, files map[string][]byte) *http.Request {
	t.Helper()
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	if targetPath != "" {
		if err := writer.WriteField("path", targetPath); err != nil {
			t.Fatal(err)
		}
	}
	for name, contents := range files {
		part, err := writer.CreateFormFile("files", name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := part.Write(contents); err != nil {
			t.Fatal(err)
		}
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}
	request := httptest.NewRequest(http.MethodPost, "/share/"+testToken+"/upload", &body)
	request.Header.Set("Content-Type", writer.FormDataContentType())
	return request
}

func TestPublicUploadIsConfinedUniqueAndSizeLimited(t *testing.T) {
	service, repo, drive, root, _, _ := sharingTestService(t, 32)
	addTestShare(t, repo, root, "inbox", true, "public")
	if err := drive.SaveShareOptions(t.Context(), testToken, "", privatedrive.ShareOptions{AllowUpload: true}); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "inbox", "report.txt"), []byte("existing"), 0o600); err != nil {
		t.Fatal(err)
	}
	mux := registerTestService(service)

	upload := httptest.NewRecorder()
	mux.ServeHTTP(upload, multipartRequest(t, "", map[string][]byte{"report.txt": []byte("new report")}))
	if upload.Code != http.StatusSeeOther {
		t.Fatalf("upload status = %d body=%q", upload.Code, upload.Body.String())
	}
	entries, err := os.ReadDir(filepath.Join(root, "inbox"))
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 2 || entries[0].Name() == entries[1].Name() {
		t.Fatalf("upload entries = %#v", entries)
	}
	var uploadedName string
	for _, entry := range entries {
		if entry.Name() != "report.txt" {
			uploadedName = entry.Name()
		}
	}
	if !strings.HasPrefix(uploadedName, "report - ") || !strings.HasSuffix(uploadedName, ".txt") {
		t.Fatalf("unique upload name = %q", uploadedName)
	}

	traversal := httptest.NewRecorder()
	mux.ServeHTTP(traversal, multipartRequest(t, "../", map[string][]byte{"safe.txt": []byte("safe")}))
	if traversal.Code != http.StatusBadRequest {
		t.Fatalf("traversal status = %d", traversal.Code)
	}

	tooLarge := httptest.NewRecorder()
	mux.ServeHTTP(tooLarge, multipartRequest(t, "", map[string][]byte{"large.bin": bytes.Repeat([]byte{'x'}, 33)}))
	if tooLarge.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("large upload status = %d body=%q", tooLarge.Code, tooLarge.Body.String())
	}
	if _, err := os.Stat(filepath.Join(root, "inbox", "large.bin")); !os.IsNotExist(err) {
		t.Fatalf("oversized upload left target: %v", err)
	}
}

func TestAdminCreateContractAuditAndQR(t *testing.T) {
	service, repo, _, root, _, audit := sharingTestService(t, 1<<20)
	if err := os.WriteFile(filepath.Join(root, "managed.txt"), []byte("managed"), 0o600); err != nil {
		t.Fatal(err)
	}
	principal := access.Principal{ID: 7, Username: "operator", DisplayName: "Operator", Role: access.RoleOperator}
	payload := []byte(`{"path":"managed.txt","expiresInHours":24,"accessScope":"public"}`)
	request := httptest.NewRequest(http.MethodPost, "/api/file-shares?volume=samba", bytes.NewReader(payload))
	request = request.WithContext(access.WithPrincipal(request.Context(), principal))
	response := httptest.NewRecorder()
	if err := service.createShare(response, request); err != nil {
		t.Fatal(err)
	}
	if response.Code != http.StatusCreated {
		t.Fatalf("create status = %d body=%q", response.Code, response.Body.String())
	}
	var body map[string]any
	if err := json.Unmarshal(response.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	assertMapKeys(t, body, []string{"token", "path", "sharePath", "accessScope", "recipientNames", "recipientCount", "expiresAt"})
	if len(audit.events) != 1 || audit.events[0].action != "files.share.create" {
		t.Fatalf("audit events = %#v", audit.events)
	}
	token, _ := body["token"].(string)
	share := repo.shares[token]
	qrRequest := httptest.NewRequest(http.MethodGet, "/api/drive/share-qr?token="+token, nil)
	qrRequest.Host = "example.test"
	qrRequest = qrRequest.WithContext(access.WithPrincipal(qrRequest.Context(), principal))
	qrResponse := httptest.NewRecorder()
	if err := service.shareQR(qrResponse, qrRequest); err != nil {
		t.Fatal(err)
	}
	if qrResponse.Code != http.StatusOK || !strings.Contains(qrResponse.Body.String(), "<svg") || qrResponse.Header().Get("Content-Type") != "image/svg+xml; charset=utf-8" {
		t.Fatalf("qr response = %d %#v %q share=%#v", qrResponse.Code, qrResponse.Header(), qrResponse.Body.String(), share)
	}
}

func assertMapKeys(t *testing.T, value map[string]any, expected []string) {
	t.Helper()
	actual := make([]string, 0, len(value))
	for key := range value {
		actual = append(actual, key)
	}
	sort.Strings(actual)
	sortedExpected := append([]string(nil), expected...)
	sort.Strings(sortedExpected)
	if !reflect.DeepEqual(actual, sortedExpected) {
		t.Fatalf("keys = %v, want %v", actual, sortedExpected)
	}
}

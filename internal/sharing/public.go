package sharing

import (
	"context"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/qunv/server-manager/remotee/internal/access"
	cryptox "github.com/qunv/server-manager/remotee/internal/platform/crypto"
	"github.com/qunv/server-manager/remotee/internal/platform/httpx"
	"github.com/qunv/server-manager/remotee/internal/privatedrive"
)

type shareAccess struct {
	Share         Share
	Options       privatedrive.ShareOptions
	Principal     access.Principal
	Authenticated bool
}

func (s *Service) accessibleShare(w http.ResponseWriter, r *http.Request, token string) (shareAccess, bool, error) {
	if !validShareToken(token) {
		return shareAccess{}, true, writeUnavailablePage(w, "invalid", nil)
	}
	share, found, err := s.repo.Find(r.Context(), token)
	if err != nil {
		return shareAccess{}, false, httpx.ServiceUnavailable("Không thể xác thực link chia sẻ.", err)
	}
	if !found {
		return shareAccess{}, true, writeUnavailablePage(w, "missing", nil)
	}
	if share.Status != "active" {
		return shareAccess{}, true, writeUnavailablePage(w, share.Status, &share)
	}
	options, err := s.drive.ShareOptions(r.Context(), token)
	if err != nil {
		return shareAccess{}, false, httpx.ServiceUnavailable("Không thể đọc tuỳ chọn link chia sẻ.", err)
	}
	if options.PasswordProtected {
		unlocked, err := s.isUnlocked(r, token)
		if err != nil {
			return shareAccess{}, false, httpx.ServiceUnavailable("Không thể xác thực mật khẩu link.", err)
		}
		if !unlocked {
			return shareAccess{}, true, writePasswordPage(
				w, http.StatusOK, token, share, options.Accent, options.CompanyName,
				options.LogoURL, options.Title, options.Message, "",
			)
		}
	}
	principal, authenticated, err := s.auth.OptionalPrincipal(r)
	if err != nil {
		return shareAccess{}, false, err
	}
	if share.AccessScope != "public" && !authenticated {
		next := r.URL.RequestURI()
		http.Redirect(w, r, "/login?next="+queryEscape(next), http.StatusFound)
		return shareAccess{}, true, nil
	}
	allowed, err := s.repo.CanAccess(r.Context(), share, principal.ID, authenticated)
	if err != nil {
		return shareAccess{}, false, httpx.ServiceUnavailable("Không thể kiểm tra quyền truy cập link chia sẻ.", err)
	}
	if !allowed {
		return shareAccess{}, false, httpx.Forbidden("Tài khoản của bạn không được cấp quyền truy cập link chia sẻ này.")
	}
	return shareAccess{Share: share, Options: options, Principal: principal, Authenticated: authenticated}, false, nil
}

func (s *Service) isUnlocked(r *http.Request, token string) (bool, error) {
	cookie, err := r.Cookie(unlockCookieName)
	if err != nil || !validUUID(cookie.Value) {
		return false, nil
	}
	return s.repo.IsUnlocked(r.Context(), cookie.Value, token)
}

func (s *Service) unlockShare(w http.ResponseWriter, r *http.Request) error {
	token := r.PathValue("token")
	if !validShareToken(token) {
		return writeUnavailablePage(w, "invalid", nil)
	}
	share, found, err := s.repo.Find(r.Context(), token)
	if err != nil {
		return httpx.ServiceUnavailable("Không thể xác thực mật khẩu link.", err)
	}
	if !found {
		return writeUnavailablePage(w, "missing", nil)
	}
	if share.Status != "active" {
		return writeUnavailablePage(w, share.Status, &share)
	}
	options, err := s.drive.ShareOptions(r.Context(), token)
	if err != nil {
		return httpx.ServiceUnavailable("Không thể đọc tuỳ chọn link chia sẻ.", err)
	}
	if !options.PasswordProtected {
		http.Redirect(w, r, "/share/"+token, http.StatusSeeOther)
		return nil
	}
	key := token + "|" + httpx.ClientIP(r, s.trustProxy)
	now := time.Now()
	if !s.unlockAttempts.Allowed(key, now) {
		return writePasswordPage(w, http.StatusTooManyRequests, token, share, options.Accent, options.CompanyName,
			options.LogoURL, options.Title, options.Message, "Bạn đã thử quá nhiều lần. Vui lòng thử lại sau.")
	}
	r.Body = http.MaxBytesReader(w, r.Body, 4096)
	if err := r.ParseForm(); err != nil {
		return httpx.BadRequest("Dữ liệu mật khẩu không hợp lệ.")
	}
	password := r.Form.Get("password")
	valid, err := s.drive.VerifySharePassword(r.Context(), token, password)
	if err != nil {
		return httpx.ServiceUnavailable("Không thể xác thực mật khẩu link.", err)
	}
	if !valid {
		s.unlockAttempts.Failed(key, now)
		return writePasswordPage(w, http.StatusUnauthorized, token, share, options.Accent, options.CompanyName,
			options.LogoURL, options.Title, options.Message, "Mật khẩu không đúng. Vui lòng thử lại.")
	}
	s.unlockAttempts.Clear(key)
	unlockKey, err := cryptox.UUIDString()
	if err != nil {
		return &httpx.Error{Status: http.StatusInternalServerError, Message: "Không thể tạo phiên mở khoá.", Cause: err}
	}
	expiresAt := unlockExpiry(share.ExpiresAt, now)
	if err := s.repo.EnsureUnlockKey(r.Context(), unlockKey, token, expiresAt); err != nil {
		return httpx.ServiceUnavailable("Không thể lưu phiên mở khoá.", err)
	}
	http.SetCookie(w, &http.Cookie{
		Name: unlockCookieName, Value: unlockKey, Path: "/share/" + token,
		HttpOnly: true, Secure: s.secureCookies || requestScheme(r, s.trustProxy) == "https",
		SameSite: http.SameSiteLaxMode, Expires: expiresAt, MaxAge: max(1, int(time.Until(expiresAt).Seconds())),
	})
	http.Redirect(w, r, "/share/"+token, http.StatusSeeOther)
	return nil
}

func unlockExpiry(databaseValue string, now time.Time) time.Time {
	shareExpiry, ok := parseDatabaseTime(databaseValue)
	fallback := now.Add(12 * time.Hour)
	if !ok || shareExpiry.After(fallback) {
		return fallback
	}
	if !shareExpiry.After(now) {
		return now.Add(time.Minute)
	}
	return shareExpiry
}

func parseDatabaseTime(value string) (time.Time, bool) {
	value = strings.TrimSpace(value)
	if value == "" {
		return time.Time{}, false
	}
	normalized := strings.Replace(value, " ", "T", 1)
	if len(normalized) >= 3 {
		tail := normalized[len(normalized)-3:]
		if (tail[0] == '+' || tail[0] == '-') && tail[1] >= '0' && tail[1] <= '9' && tail[2] >= '0' && tail[2] <= '9' {
			normalized += ":00"
		}
	}
	for _, layout := range []string{time.RFC3339Nano, "2006-01-02T15:04:05.999999999Z07:00", "2006-01-02T15:04:05Z07:00"} {
		parsed, err := time.Parse(layout, normalized)
		if err == nil {
			return parsed, true
		}
	}
	return time.Time{}, false
}

func (s *Service) publicShare(w http.ResponseWriter, r *http.Request) error {
	token := r.PathValue("token")
	accessResult, handled, err := s.accessibleShare(w, r, token)
	if err != nil || handled {
		return err
	}
	root, info, err := resolveShareTarget(s.drive, accessResult.Share)
	if err != nil {
		return err
	}
	options := accessResult.Options
	if info.Mode().IsRegular() {
		if options.UploadOnly {
			return httpx.BadRequest("Link upload-only phải trỏ tới một thư mục.")
		}
		return writeFilePage(w, token, accessResult.Share, options.Accent, options.CompanyName,
			options.LogoURL, options.Title, options.Message, filepath.Base(root.Absolute), info.Size())
	}
	child, err := resolveSharedChild(root, r.URL.Query().Get("path"), true)
	if err != nil {
		return err
	}
	childInfo, err := os.Lstat(child.Absolute)
	if err != nil || !childInfo.IsDir() || childInfo.Mode()&os.ModeSymlink != 0 {
		return httpx.NotFound("Không tìm thấy thư mục được chia sẻ.")
	}
	items := []directoryItem{}
	if !options.UploadOnly {
		items, err = listSharedDirectory(root, child, token)
		if err != nil {
			return err
		}
	}
	return writeDirectoryPage(w, token, accessResult.Share, options.Accent, options.CompanyName,
		options.LogoURL, options.Title, options.Message, items, child.Relative, !options.UploadOnly, options.AllowUpload)
}

type stagedUpload struct {
	temporary string
	target    string
	name      string
}

func (s *Service) uploadToShare(w http.ResponseWriter, r *http.Request) error {
	token := r.PathValue("token")
	accessResult, handled, err := s.accessibleShare(w, r, token)
	if err != nil || handled {
		return err
	}
	if !accessResult.Options.AllowUpload {
		return httpx.Forbidden("Link này không cho phép upload ngược.")
	}
	sharedRoot, info, err := resolveShareTarget(s.drive, accessResult.Share)
	if err != nil {
		return err
	}
	if !info.IsDir() {
		return httpx.NotFound("Thư mục được chia sẻ không còn tồn tại.")
	}
	limit := s.maxUploadBytes
	if limit <= 0 {
		limit = 256 << 20
	}
	r.Body = http.MaxBytesReader(w, r.Body, limit+(2<<20))
	if err := r.ParseMultipartForm(8 << 20); err != nil {
		var maxBytesError *http.MaxBytesError
		if errors.As(err, &maxBytesError) {
			return &httpx.Error{Status: http.StatusRequestEntityTooLarge, Message: "Tổng dung lượng upload vượt quá giới hạn cho phép.", Cause: err}
		}
		return httpx.BadRequest("Dữ liệu upload không hợp lệ.")
	}
	if r.MultipartForm == nil {
		return httpx.BadRequest("Dữ liệu upload không hợp lệ.")
	}
	defer r.MultipartForm.RemoveAll()
	files := r.MultipartForm.File["files"]
	if len(files) == 0 || len(files) > 100 {
		return httpx.BadRequest("Hãy chọn từ 1 đến 100 file.")
	}
	destination, err := resolveSharedChild(sharedRoot, r.FormValue("path"), true)
	if err != nil {
		return httpx.BadRequest("Thư mục upload không hợp lệ.")
	}
	destinationInfo, err := os.Lstat(destination.Absolute)
	if err != nil || !destinationInfo.IsDir() || destinationInfo.Mode()&os.ModeSymlink != 0 {
		return httpx.BadRequest("Thư mục upload không hợp lệ.")
	}
	staged := make([]stagedUpload, 0, len(files))
	cleanup := func() {
		for _, item := range staged {
			_ = os.Remove(item.temporary)
		}
	}
	defer cleanup()
	reserved := map[string]struct{}{}
	var total int64
	for _, header := range files {
		name := header.Filename
		if !validUploadName(name) || filepath.Base(name) != name {
			return httpx.BadRequest("Tên hoặc dung lượng file upload không hợp lệ.")
		}
		if header.Size > limit || header.Size > limit-total {
			return &httpx.Error{Status: http.StatusRequestEntityTooLarge, Message: "Tổng dung lượng upload vượt quá giới hạn cho phép."}
		}
		source, err := header.Open()
		if err != nil {
			return &httpx.Error{Status: http.StatusInternalServerError, Message: "Không thể đọc file upload.", Cause: err}
		}
		temporary, err := os.CreateTemp(destination.Absolute, ".private-drive-share-upload-*")
		if err != nil {
			_ = source.Close()
			return &httpx.Error{Status: http.StatusInternalServerError, Message: "Không thể ghi file upload.", Cause: err}
		}
		temporaryPath := temporary.Name()
		if err := temporary.Chmod(0o644); err != nil {
			_ = source.Close()
			_ = temporary.Close()
			_ = os.Remove(temporaryPath)
			return &httpx.Error{Status: http.StatusInternalServerError, Message: "Không thể ghi file upload.", Cause: err}
		}
		written, copyErr := io.Copy(temporary, io.LimitReader(source, limit-total+1))
		closeSourceErr := source.Close()
		syncErr := temporary.Sync()
		closeErr := temporary.Close()
		if copyErr != nil || closeSourceErr != nil || syncErr != nil || closeErr != nil {
			_ = os.Remove(temporaryPath)
			return &httpx.Error{Status: http.StatusInternalServerError, Message: "Không thể ghi file upload.", Cause: errors.Join(copyErr, closeSourceErr, syncErr, closeErr)}
		}
		if written > limit-total {
			_ = os.Remove(temporaryPath)
			return &httpx.Error{Status: http.StatusRequestEntityTooLarge, Message: "Tổng dung lượng upload vượt quá giới hạn cho phép."}
		}
		total += written
		target, err := uniqueUploadTarget(destination.Absolute, name, reserved, cryptox.UUIDString)
		if err != nil {
			_ = os.Remove(temporaryPath)
			return &httpx.Error{Status: http.StatusInternalServerError, Message: "Không thể chuẩn bị tên file upload.", Cause: err}
		}
		staged = append(staged, stagedUpload{temporary: temporaryPath, target: target, name: filepath.Base(target)})
	}
	committed := make([]string, 0, len(staged))
	for _, item := range staged {
		if err := commitStagedUpload(item.temporary, item.target); err != nil {
			for _, path := range committed {
				_ = os.Remove(path)
			}
			return &httpx.Error{Status: http.StatusInternalServerError, Message: "Không thể hoàn tất upload ngược.", Cause: err}
		}
		committed = append(committed, item.target)
	}
	staged = nil
	details := map[string]any{"token": token, "fileCount": len(committed), "public": !accessResult.Authenticated}
	actor := actorFromPrincipal(accessResult.Principal, accessResult.Authenticated, "Người nhận công khai")
	if err := s.drive.RecordActivity(r.Context(), actor, sharedRoot.Absolute, accessResult.Share.RelativePath, "files.share.upload", details); err != nil {
		s.logger.Warn("record public share upload activity failed", "token", token, "error", err)
	}
	if accessResult.Authenticated {
		s.auditWrite(r.Context(), accessResult.Principal.ID, "files.share.upload", accessResult.Share.RelativePath, details)
	}
	redirect := "/share/" + token
	if destination.Relative != "" {
		redirect += "?path=" + queryEscape(destination.Relative)
	}
	http.Redirect(w, r, redirect, http.StatusSeeOther)
	return nil
}

func commitStagedUpload(temporary, target string) error {
	if err := os.Link(temporary, target); err == nil {
		return os.Remove(temporary)
	} else if errors.Is(err, os.ErrExist) {
		return err
	}
	input, err := os.Open(temporary)
	if err != nil {
		return err
	}
	defer input.Close()
	output, err := os.OpenFile(target, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o644)
	if err != nil {
		return err
	}
	ok := false
	defer func() {
		_ = output.Close()
		if !ok {
			_ = os.Remove(target)
		}
	}()
	if _, err := io.Copy(output, input); err != nil {
		return err
	}
	if err := output.Sync(); err != nil {
		return err
	}
	if err := output.Close(); err != nil {
		return err
	}
	ok = true
	return os.Remove(temporary)
}

func (s *Service) downloadShare(w http.ResponseWriter, r *http.Request) error {
	token := r.PathValue("token")
	accessResult, handled, err := s.accessibleShare(w, r, token)
	if err != nil || handled {
		return err
	}
	if accessResult.Options.UploadOnly {
		return httpx.Forbidden("Link upload-only không cho phép tải nội dung.")
	}
	sharedRoot, info, err := resolveShareTarget(s.drive, accessResult.Share)
	if err != nil {
		return err
	}
	downloadFile := sharedRoot.Absolute
	if info.IsDir() {
		child, err := resolveSharedChild(sharedRoot, r.URL.Query().Get("path"), false)
		if err != nil {
			return httpx.NotFound("Không tìm thấy tệp được chia sẻ.")
		}
		childInfo, err := os.Lstat(child.Absolute)
		if err != nil || childInfo.Mode()&os.ModeSymlink != 0 || !childInfo.Mode().IsRegular() {
			return httpx.NotFound("Không tìm thấy tệp được chia sẻ.")
		}
		downloadFile = child.Absolute
	} else if r.URL.Query().Get("path") != "" {
		return httpx.BadRequest("Link tải tệp không nhận đường dẫn con.")
	}
	file, err := os.Open(downloadFile)
	if err != nil {
		return httpx.NotFound("Nội dung được chia sẻ không còn tồn tại.")
	}
	defer file.Close()
	fileInfo, err := file.Stat()
	if err != nil || !fileInfo.Mode().IsRegular() {
		return httpx.NotFound("Nội dung được chia sẻ không còn tồn tại.")
	}
	countDownload := shouldCountSharedDownload(r)
	reservationID := ""
	reservationFinalized := false
	if countDownload {
		reservationID, err = s.repo.ReserveDownload(r.Context(), token, accessResult.Options.MaxDownloads)
		if errors.Is(err, ErrDownloadLimit) {
			return &httpx.Error{Status: http.StatusTooManyRequests, Message: "Link đã đạt giới hạn lượt tải.", Cause: err}
		}
		if errors.Is(err, ErrShareInactive) {
			return &httpx.Error{Status: http.StatusGone, Message: "Link chia sẻ không còn hiệu lực.", Cause: err}
		}
		if err != nil {
			return httpx.ServiceUnavailable("Không thể giữ lượt tải cho link chia sẻ.", err)
		}
		defer func() {
			if reservationFinalized {
				return
			}
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			if releaseErr := s.repo.ReleaseDownload(ctx, reservationID); releaseErr != nil {
				s.logger.Warn("release abandoned share download reservation failed", "token", token, "reservation", reservationID, "error", releaseErr)
			}
		}()
	}
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("X-Frame-Options", "DENY")
	contentType := mime.TypeByExtension(strings.ToLower(filepath.Ext(downloadFile)))
	if contentType == "" {
		contentType = "application/octet-stream"
	}
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Content-Disposition", fmt.Sprintf("attachment; filename=%q", safeDownloadName(filepath.Base(downloadFile))))
	response := &downloadResponseWriter{ResponseWriter: w}
	target := http.ResponseWriter(w)
	if countDownload {
		target = response
	}
	http.ServeContent(target, r, filepath.Base(downloadFile), fileInfo.ModTime(), file)
	counted := false
	if countDownload {
		delivered := response.complete(fileInfo.Size())
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if delivered {
			reservationFinalized = true
			if commitErr := s.repo.CommitDownload(ctx, reservationID); commitErr != nil {
				s.logger.Warn("commit share download reservation failed", "token", token, "reservation", reservationID, "error", commitErr)
			} else {
				counted = true
			}
		} else {
			if releaseErr := s.repo.ReleaseDownload(ctx, reservationID); releaseErr != nil {
				s.logger.Warn("release unused share download reservation failed", "token", token, "reservation", reservationID, "error", releaseErr)
			} else {
				reservationFinalized = true
			}
		}
	}
	if counted {
		activityCtx, activityCancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer activityCancel()
		relative := accessResult.Share.RelativePath
		if value, relativeErr := filepath.Rel(s.drive.Root().Path(), downloadFile); relativeErr == nil {
			relative = filepath.ToSlash(value)
		}
		details := map[string]any{
			"token": token, "accessScope": accessResult.Share.AccessScope,
			"public": !accessResult.Authenticated,
		}
		actor := actorFromPrincipal(accessResult.Principal, accessResult.Authenticated, "Truy cập công khai")
		if activityErr := s.drive.RecordActivity(activityCtx, actor, downloadFile, relative, "files.share.download", details); activityErr != nil {
			s.logger.Warn("record public share download activity failed", "token", token, "error", activityErr)
		}
		if accessResult.Authenticated {
			s.auditWrite(activityCtx, accessResult.Principal.ID, "files.share.download", relative, details)
		}
	}
	return nil
}

type downloadResponseWriter struct {
	http.ResponseWriter
	status   int
	bytes    int64
	writeErr error
}

func (w *downloadResponseWriter) WriteHeader(status int) {
	if w.status != 0 {
		return
	}
	w.status = status
	w.ResponseWriter.WriteHeader(status)
}

func (w *downloadResponseWriter) Write(data []byte) (int, error) {
	if w.status == 0 {
		w.WriteHeader(http.StatusOK)
	}
	n, err := w.ResponseWriter.Write(data)
	w.bytes += int64(n)
	if err != nil && w.writeErr == nil {
		w.writeErr = err
	}
	return n, err
}

func (w *downloadResponseWriter) complete(fileSize int64) bool {
	if w.writeErr != nil || w.status < http.StatusOK || w.status >= http.StatusMultipleChoices {
		return false
	}
	expected := fileSize
	if value := w.Header().Get("Content-Length"); value != "" {
		parsed, err := strconv.ParseInt(value, 10, 64)
		if err != nil || parsed < 0 {
			return false
		}
		expected = parsed
	}
	return w.bytes == expected
}

func (w *downloadResponseWriter) Unwrap() http.ResponseWriter { return w.ResponseWriter }

func shouldCountSharedDownload(r *http.Request) bool {
	if r.Method != http.MethodGet {
		return false
	}
	rangeHeader := strings.TrimSpace(r.Header.Get("Range"))
	return rangeHeader == "" || strings.HasPrefix(rangeHeader, "bytes=0-")
}

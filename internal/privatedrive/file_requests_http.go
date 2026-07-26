package privatedrive

import (
	"errors"
	"fmt"
	"html/template"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/qunv/server-manager/remotee/internal/access"
	"github.com/qunv/server-manager/remotee/internal/platform/httpx"
)

var fileRequestPage = template.Must(template.New("file-request").Parse(`<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>{{.Title}}</title><style>:root{--accent:{{.Accent}};color-scheme:light dark}*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:20px;background:#f4f7fb;color:#172033;font:14px system-ui,sans-serif}.card{width:min(620px,100%);padding:30px;border:1px solid #dce5f1;border-radius:22px;background:#fff;box-shadow:0 24px 70px #1d31551f}.brand{display:flex;align-items:center;gap:10px;font-weight:850}.brand img{width:36px;height:36px;object-fit:contain}h1{margin:28px 0 10px;font-size:30px}.summary{color:#6f7d92;line-height:1.7}.meta{margin:18px 0;padding:14px;border-radius:12px;background:#f7f9fd;color:#64748b}label{display:grid;gap:7px;margin-top:14px;font-weight:750}input{min-height:45px;padding:10px 12px;border:1px solid #cbd7e6;border-radius:9px}button{min-height:46px;margin-top:18px;padding:0 18px;border:0;border-radius:10px;background:var(--accent);color:#fff;font-weight:850}@media(prefers-color-scheme:dark){body{background:#0b1220;color:#edf3ff}.card{background:#121d30;border-color:#2b3b54}.summary,.meta{color:#9cabc1}.meta{background:#101a2c}input{background:#0e192a;color:#edf3ff;border-color:#3a4c68}}</style></head><body><main class="card"><div class="brand"><img src="{{.LogoURL}}" alt=""><span>{{.Company}}</span></div><h1>{{.Title}}</h1><p class="summary">{{.Description}}</p><div class="meta">{{.Rules}}</div><form method="post" enctype="multipart/form-data" action="/request/{{.Token}}/upload">{{if .PasswordProtected}}<label>Mật khẩu<input type="password" name="password" maxlength="128" required></label>{{end}}{{if .RequireSender}}<label>Họ tên<input name="senderName" maxlength="120" required></label><label>Email<input type="email" name="senderEmail" maxlength="254" required></label>{{end}}<label>Chọn file<input type="file" name="files" multiple required></label><button type="submit">Gửi file</button></form></main></body></html>`))

func (s *Service) listFileRequests(w http.ResponseWriter, r *http.Request) error {
	principal, _ := access.PrincipalFrom(r.Context())
	items, err := s.store.ListFileRequests(r.Context(), principal.ID, principal.Role == access.RoleAdmin)
	if err != nil {
		return internalError("Không thể đọc danh sách File Request.", err)
	}
	return httpx.OK(w, map[string]any{"items": items})
}

type fileRequestInput struct {
	DestinationPath   string `json:"destinationPath"`
	Title             string `json:"title"`
	Description       string `json:"description"`
	AllowedExtensions string `json:"allowedExtensions"`
	MaxFileSize       uint64 `json:"maxFileSize"`
	MaxTotalSize      uint64 `json:"maxTotalSize"`
	MaxFiles          int    `json:"maxFiles"`
	RequireSender     bool   `json:"requireSender"`
	ExpiresAt         string `json:"expiresAt"`
	Accent            string `json:"accent"`
	CompanyName       string `json:"companyName"`
	LogoURL           string `json:"logoUrl"`
	Password          string `json:"password"`
}

func (s *Service) createFileRequest(w http.ResponseWriter, r *http.Request) error {
	principal, _ := access.PrincipalFrom(r.Context())
	if !principal.Role.ManageFiles() {
		return httpx.Forbidden("Bạn không có quyền tạo File Request.")
	}
	var input fileRequestInput
	if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil {
		return err
	}
	target, err := s.store.ResolvePath(input.DestinationPath, true)
	if err != nil {
		return httpx.BadRequest("Thư mục nhận file không hợp lệ.")
	}
	info, err := os.Lstat(target.Absolute)
	if err != nil || !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
		return httpx.BadRequest("Thư mục nhận file không hợp lệ.")
	}
	created, err := s.store.CreateFileRequest(r.Context(), FileRequest{
		DestinationPath: target.Relative, Title: input.Title, Description: input.Description,
		AllowedExtensions: input.AllowedExtensions, MaxFileSize: input.MaxFileSize,
		MaxTotalSize: input.MaxTotalSize, MaxFiles: input.MaxFiles, RequireSender: input.RequireSender,
		ExpiresAt: input.ExpiresAt, CreatedBy: principal.ID, Accent: input.Accent,
		CompanyName: input.CompanyName, LogoURL: input.LogoURL,
	}, input.Password)
	if err != nil {
		return httpx.BadRequest(err.Error())
	}
	s.auditWrite(r.Context(), principal.ID, "files.request.create", created.Token, map[string]any{"token": created.Token, "destinationPath": created.DestinationPath})
	return httpx.JSON(w, http.StatusCreated, map[string]any{"token": created.Token, "path": "/request/" + created.Token})
}

func (s *Service) deactivateFileRequest(w http.ResponseWriter, r *http.Request) error {
	principal, _ := access.PrincipalFrom(r.Context())
	token := strings.TrimSpace(r.URL.Query().Get("token"))
	if !validRequestToken(token) {
		return httpx.BadRequest("Token không hợp lệ.")
	}
	ok, err := s.store.DeactivateFileRequest(r.Context(), token, principal.ID, principal.Role == access.RoleAdmin)
	if err != nil {
		return internalError("Không thể tắt File Request.", err)
	}
	if !ok {
		return httpx.NotFound("Không tìm thấy File Request hoặc bạn không có quyền.")
	}
	s.auditWrite(r.Context(), principal.ID, "files.request.deactivate", token, map[string]any{"token": token})
	return httpx.OK(w, map[string]any{"ok": true})
}

func (s *Service) publicFileRequest(w http.ResponseWriter, r *http.Request) error {
	token := r.PathValue("token")
	if !validRequestToken(token) {
		return httpx.NotFound("File Request không hợp lệ.")
	}
	item, found, err := s.store.FindFileRequest(r.Context(), token)
	if err != nil {
		return internalError("Không thể đọc File Request.", err)
	}
	if !found {
		return httpx.NotFound("File Request đã hết hạn hoặc bị tắt.")
	}
	company := item.CompanyName
	if company == "" {
		company = "Server Manager Private Drive"
	}
	logo := item.LogoURL
	if logo == "" {
		logo = "/assets/symbol/favicon.svg"
	}
	rules := []string{}
	if item.AllowedExtensions != "" {
		rules = append(rules, "Định dạng: "+item.AllowedExtensions)
	}
	if item.MaxFiles > 0 {
		rules = append(rules, fmt.Sprintf("Tối đa %d file", item.MaxFiles))
	}
	if item.MaxFileSize > 0 {
		rules = append(rules, fmt.Sprintf("Mỗi file tối đa %d MB", item.MaxFileSize/(1<<20)))
	}
	setFileRequestHeaders(w)
	return fileRequestPage.Execute(w, map[string]any{
		"Token": token, "Title": item.Title, "Description": item.Description,
		"Accent": safeRequestAccent(item.Accent), "Company": company, "LogoURL": logo,
		"Rules": strings.Join(rules, " · "), "PasswordProtected": item.PasswordProtected,
		"RequireSender": item.RequireSender,
	})
}

func (s *Service) uploadFileRequest(w http.ResponseWriter, r *http.Request) error {
	token := r.PathValue("token")
	if !validRequestToken(token) {
		return httpx.NotFound("File Request không hợp lệ.")
	}
	item, found, err := s.store.FindFileRequest(r.Context(), token)
	if err != nil {
		return internalError("Không thể đọc File Request.", err)
	}
	if !found {
		return httpx.NotFound("File Request đã hết hạn hoặc bị tắt.")
	}
	attemptKey := token + "|" + httpx.ClientIP(r, s.trustProxy)
	if item.PasswordProtected && s.fileRequestAttempts != nil {
		allowed, retryAfter := s.fileRequestAttempts.Allowed(time.Now(), attemptKey)
		if !allowed {
			seconds := max(1, int((retryAfter+time.Second-1)/time.Second))
			w.Header().Set("Retry-After", strconv.Itoa(seconds))
			return &httpx.Error{Status: http.StatusTooManyRequests, Message: "Bạn đã thử mật khẩu File Request quá nhiều lần. Vui lòng thử lại sau.", Code: "rate_limited"}
		}
	}
	limit := int64(item.MaxTotalSize)
	if limit <= 0 || (s.maxUploadBytes > 0 && limit > s.maxUploadBytes) {
		limit = s.maxUploadBytes
	}
	if limit <= 0 {
		limit = 256 << 20
	}
	r.Body = http.MaxBytesReader(w, r.Body, limit+(2<<20))
	if err := r.ParseMultipartForm(8 << 20); err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			return &httpx.Error{Status: http.StatusRequestEntityTooLarge, Message: "Tổng dung lượng vượt quá giới hạn.", Cause: err}
		}
		return httpx.BadRequest("Dữ liệu upload không hợp lệ.")
	}
	defer r.MultipartForm.RemoveAll()
	if item.PasswordProtected {
		ok, err := s.store.VerifyFileRequestPassword(r.Context(), token, r.FormValue("password"))
		if err != nil {
			return internalError("Không thể xác thực mật khẩu File Request.", err)
		}
		if !ok {
			if s.fileRequestAttempts != nil {
				s.fileRequestAttempts.Failed(time.Now(), attemptKey)
			}
			return httpx.Forbidden("Mật khẩu File Request không đúng.")
		}
		if s.fileRequestAttempts != nil {
			s.fileRequestAttempts.Clear(attemptKey)
		}
	}
	senderName, senderEmail := strings.TrimSpace(r.FormValue("senderName")), strings.TrimSpace(r.FormValue("senderEmail"))
	if item.RequireSender && (senderName == "" || senderEmail == "") {
		return httpx.BadRequest("Hãy nhập họ tên và email người gửi.")
	}
	files := r.MultipartForm.File["files"]
	if len(files) == 0 || (item.MaxFiles > 0 && len(files) > item.MaxFiles) {
		return httpx.BadRequest("Số lượng file không hợp lệ.")
	}
	destination, err := s.store.ResolvePath(item.DestinationPath, true)
	if err != nil {
		return httpx.Conflict("Thư mục nhận file không còn tồn tại.")
	}
	info, err := os.Lstat(destination.Absolute)
	if err != nil || !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
		return httpx.Conflict("Thư mục nhận file không còn tồn tại.")
	}
	staging, err := os.MkdirTemp(filepath.Join(s.store.Root().Path(), storageName), "request-upload-")
	if err != nil {
		return internalError("Không thể tạo vùng upload tạm.", err)
	}
	defer os.RemoveAll(staging)
	stored := []string{}
	var total uint64
	for _, header := range files {
		name := filepath.Base(header.Filename)
		if name != header.Filename || !validRequestFileName(name) || !extensionAllowedRequest(item.AllowedExtensions, name) {
			return &httpx.Error{Status: http.StatusUnsupportedMediaType, Message: "Có file không đúng định dạng cho phép."}
		}
		if item.MaxFileSize > 0 && uint64(header.Size) > item.MaxFileSize {
			return &httpx.Error{Status: http.StatusRequestEntityTooLarge, Message: "Có file vượt quá dung lượng cho phép."}
		}
		if header.Size < 0 || uint64(header.Size) > uint64(limit)-total {
			return &httpx.Error{Status: http.StatusRequestEntityTooLarge, Message: "Tổng dung lượng vượt quá giới hạn."}
		}
		source, err := header.Open()
		if err != nil {
			return internalError("Không thể đọc file upload.", err)
		}
		tmp := filepath.Join(staging, name)
		out, err := os.OpenFile(tmp, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
		if err != nil {
			source.Close()
			return internalError("Không thể ghi file upload.", err)
		}
		copyLimit := limit - int64(total)
		if item.MaxFileSize > 0 && int64(item.MaxFileSize) < copyLimit {
			copyLimit = int64(item.MaxFileSize)
		}
		written, copyErr := io.Copy(out, io.LimitReader(source, copyLimit+1))
		source.Close()
		syncErr := out.Sync()
		closeErr := out.Close()
		if copyErr != nil || syncErr != nil || closeErr != nil {
			return internalError("Không thể ghi file upload.", errors.Join(copyErr, syncErr, closeErr))
		}
		if written > copyLimit {
			message := "Tổng dung lượng vượt quá giới hạn."
			if item.MaxFileSize > 0 && uint64(written) > item.MaxFileSize {
				message = "Có file vượt quá dung lượng cho phép."
			}
			return &httpx.Error{Status: http.StatusRequestEntityTooLarge, Message: message}
		}
		total += uint64(written)
		target, err := commitRequestUpload(tmp, destination.Absolute, name)
		if err != nil {
			return internalError("Không thể hoàn tất upload.", err)
		}
		stored = append(stored, filepath.Base(target))
	}
	if err := s.store.RecordFileRequestSubmission(r.Context(), FileRequestSubmission{Token: token, SenderName: senderName, SenderEmail: senderEmail, Files: stored, TotalSize: total}); err != nil {
		return internalError("Không thể ghi nhận lượt gửi file.", err)
	}
	setFileRequestHeaders(w)
	return fileRequestPage.Execute(w, map[string]any{"Token": token, "Title": "Đã gửi file thành công", "Description": "Chủ sở hữu đã nhận được file của bạn.", "Accent": safeRequestAccent(item.Accent), "Company": item.CompanyName, "LogoURL": item.LogoURL, "Rules": strings.Join(stored, ", ")})
}

func commitRequestUpload(temporary, directory, originalName string) (string, error) {
	extension := filepath.Ext(originalName)
	stem := strings.TrimSuffix(originalName, extension)
	for attempt := 0; attempt < 100; attempt++ {
		name := originalName
		if attempt > 0 {
			name = fmt.Sprintf("%s - %d%s", stem, attempt, extension)
		}
		target := filepath.Join(directory, name)
		if err := os.Link(temporary, target); err == nil {
			if removeErr := os.Remove(temporary); removeErr != nil {
				_ = os.Remove(target)
				return "", removeErr
			}
			return target, nil
		} else if errors.Is(err, os.ErrExist) {
			continue
		} else {
			return "", err
		}
	}
	return "", fmt.Errorf("cannot allocate unique upload name")
}

func validRequestToken(token string) bool { return len(token) == 36 && strings.Count(token, "-") == 4 }
func validRequestFileName(name string) bool {
	return name != "" && name != "." && name != ".." && len(name) <= 255 && !strings.ContainsAny(name, "/\\\x00")
}
func extensionAllowedRequest(allowed, name string) bool {
	allowed = strings.TrimSpace(strings.ToLower(allowed))
	if allowed == "" {
		return true
	}
	ext := strings.TrimPrefix(strings.ToLower(filepath.Ext(name)), ".")
	for _, part := range strings.FieldsFunc(allowed, func(r rune) bool { return r == ',' || r == ';' || r == ' ' }) {
		if strings.TrimPrefix(part, ".") == ext {
			return true
		}
	}
	return false
}
func safeRequestAccent(value string) template.CSS {
	if (len(value) == 4 || len(value) == 7) && strings.HasPrefix(value, "#") {
		for _, character := range value[1:] {
			if !((character >= '0' && character <= '9') || (character >= 'a' && character <= 'f') || (character >= 'A' && character <= 'F')) {
				return template.CSS("#3d6df2")
			}
		}
		return template.CSS(value)
	}
	return template.CSS("#3d6df2")
}

func setFileRequestHeaders(w http.ResponseWriter) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("Content-Security-Policy", "default-src 'none'; img-src 'self' data: https:; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("X-Frame-Options", "DENY")
}

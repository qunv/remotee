package sharing

import (
	"context"
	"net/http"
	"os"
	"strings"

	"github.com/qunv/server-manager/remotee/internal/access"
	cryptox "github.com/qunv/server-manager/remotee/internal/platform/crypto"
	"github.com/qunv/server-manager/remotee/internal/platform/httpx"
	"github.com/qunv/server-manager/remotee/internal/privatedrive"
)

func (s *Service) listShares(w http.ResponseWriter, r *http.Request) error {
	principal, _ := access.PrincipalFrom(r.Context())
	shares, err := s.repo.ListByCreator(r.Context(), principal.ID)
	if err != nil {
		return httpx.ServiceUnavailable("Không thể đọc lịch sử link chia sẻ.", err)
	}
	items := make([]map[string]any, 0, len(shares))
	activeCount := 0
	for _, share := range shares {
		source := "private-drive"
		if isFirmwareToken(share.Token) {
			source = "firmware"
		}
		if share.Status == "active" {
			activeCount++
		}
		items = append(items, map[string]any{
			"token": share.Token, "path": share.RelativePath, "sharePath": "/share/" + share.Token,
			"source": source, "status": share.Status, "accessScope": share.AccessScope,
			"recipientNames": share.RecipientNames, "recipientCount": share.RecipientCount,
			"createdAt": share.CreatedAt, "expiresAt": share.ExpiresAt, "revokedAt": share.RevokedAt,
			"downloadCount": share.DownloadCount, "lastDownloadedAt": share.LastDownloadedAt,
			"canRevoke": share.Status == "active",
		})
	}
	return httpx.OK(w, map[string]any{"shares": items, "activeCount": activeCount, "totalCount": len(items)})
}

type createShareInput struct {
	Path             *string  `json:"path"`
	ExpiresInHours   *int     `json:"expiresInHours"`
	AccessScope      *string  `json:"accessScope"`
	RecipientUserIDs *[]int64 `json:"recipientUserIds"`
}

func (s *Service) createShare(w http.ResponseWriter, r *http.Request) error {
	principal, _ := access.PrincipalFrom(r.Context())
	if !principal.Role.ManageFiles() {
		return httpx.Forbidden("Vai trò hiện tại chỉ có quyền xem và tải tệp.")
	}
	if volume := strings.TrimSpace(r.URL.Query().Get("volume")); volume != "" && volume != "samba" {
		return httpx.BadRequest("Link chia sẻ công khai hiện chỉ hỗ trợ Samba Workspace.")
	}
	var input createShareInput
	if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil {
		return err
	}
	if input.Path == nil || input.ExpiresInHours == nil {
		return invalidCreateShare()
	}
	path := strings.TrimSpace(*input.Path)
	if path == "" || len(path) > maxSharePathLength || *input.ExpiresInHours < 1 || *input.ExpiresInHours > 720 {
		return invalidCreateShare()
	}
	accessScope := "public"
	if input.AccessScope != nil {
		accessScope = strings.TrimSpace(*input.AccessScope)
	}
	if accessScope != "public" && accessScope != "users" {
		return invalidCreateShare()
	}
	recipients, ok := normalizeRecipients(input.RecipientUserIDs, accessScope)
	if !ok {
		return invalidCreateShare()
	}
	target, err := s.drive.ResolvePath(path, false)
	if err != nil {
		return err
	}
	info, err := os.Lstat(target.Absolute)
	if err != nil {
		return httpx.NotFound("Không tìm thấy tệp hoặc thư mục.")
	}
	if info.Mode()&os.ModeSymlink != 0 || (!info.Mode().IsRegular() && !info.IsDir()) {
		return httpx.BadRequest("Chỉ có thể tạo link chia sẻ cho tệp hoặc thư mục thông thường.")
	}
	identity, err := privatedrive.IdentityForPath(target.Absolute)
	if err != nil {
		return &httpx.Error{Status: http.StatusInternalServerError, Message: "Không thể xác định tệp để chia sẻ.", Cause: err}
	}
	token, err := cryptox.UUIDString()
	if err != nil {
		return &httpx.Error{Status: http.StatusInternalServerError, Message: "Không thể tạo token chia sẻ.", Cause: err}
	}
	share, err := s.repo.Create(r.Context(), token, target.Relative, identity, principal.ID, *input.ExpiresInHours, accessScope, recipients)
	if err != nil {
		return httpx.ServiceUnavailable("Không thể lưu link chia sẻ. Hãy kiểm tra migration database.", err)
	}
	details := map[string]any{
		"path": target.Relative, "expiresInHours": *input.ExpiresInHours,
		"accessScope": accessScope, "recipientCount": len(recipients),
	}
	s.auditWrite(r.Context(), principal.ID, "files.share.create", target.Relative, details)
	if err := s.drive.RecordActivity(r.Context(), actorFromPrincipal(principal, true, ""), target.Absolute, target.Relative, "files.share.create", details); err != nil {
		s.logger.Warn("record share creation activity failed", "token", token, "error", err)
	}
	return httpx.JSON(w, http.StatusCreated, map[string]any{
		"token": token, "path": target.Relative, "sharePath": "/share/" + token,
		"accessScope": share.AccessScope, "recipientNames": share.RecipientNames,
		"recipientCount": share.RecipientCount, "expiresAt": share.ExpiresAt,
	})
}

func invalidCreateShare() error {
	return httpx.BadRequest("Tệp, thời hạn hoặc phạm vi chia sẻ không hợp lệ. Link riêng tư phải có ít nhất một người nhận.")
}

func normalizeRecipients(input *[]int64, accessScope string) ([]int64, bool) {
	if accessScope == "public" {
		return []int64{}, true
	}
	if input == nil || len(*input) == 0 || len(*input) > 100 {
		return nil, false
	}
	seen := make(map[int64]struct{}, len(*input))
	output := make([]int64, 0, len(*input))
	for _, id := range *input {
		if id <= 0 {
			return nil, false
		}
		if _, exists := seen[id]; exists {
			continue
		}
		seen[id] = struct{}{}
		output = append(output, id)
	}
	return output, len(output) > 0
}

func (s *Service) revokeShare(w http.ResponseWriter, r *http.Request) error {
	principal, _ := access.PrincipalFrom(r.Context())
	token := strings.TrimSpace(r.URL.Query().Get("token"))
	if !validShareToken(token) {
		return httpx.BadRequest("Link chia sẻ không hợp lệ.")
	}
	revoked, err := s.repo.Revoke(r.Context(), token, principal.ID, principal.Role == access.RoleAdmin)
	if err != nil {
		return httpx.ServiceUnavailable("Không thể thu hồi link chia sẻ.", err)
	}
	if !revoked {
		return httpx.NotFound("Không tìm thấy link chia sẻ hoặc bạn không có quyền thu hồi.")
	}
	source := "private-drive"
	action := "files.share.revoke"
	if isFirmwareToken(token) {
		source = "firmware"
		action = "firmware-release.share-revoke"
	} else if err := s.drive.RemoveShareOptions(r.Context(), token); err != nil {
		s.logger.Warn("remove revoked share options failed", "token", token, "error", err)
	}
	details := map[string]any{"token": token, "source": source}
	s.auditWrite(r.Context(), principal.ID, action, token, details)
	return httpx.OK(w, map[string]any{"ok": true})
}

func (s *Service) ownedShare(ctx context.Context, token string, principal access.Principal, notFoundMessage string) (Share, error) {
	share, found, err := s.repo.Find(ctx, token)
	if err != nil {
		return Share{}, httpx.ServiceUnavailable("Không thể đọc link chia sẻ.", err)
	}
	if !found || (share.CreatedBy != principal.ID && principal.Role != access.RoleAdmin) {
		return Share{}, httpx.NotFound(notFoundMessage)
	}
	return share, nil
}

func (s *Service) getShareOptions(w http.ResponseWriter, r *http.Request) error {
	principal, _ := access.PrincipalFrom(r.Context())
	token := strings.TrimSpace(r.URL.Query().Get("token"))
	if !validShareToken(token) {
		return httpx.BadRequest("Token không hợp lệ.")
	}
	if _, err := s.ownedShare(r.Context(), token, principal, "Không tìm thấy link hoặc bạn không có quyền."); err != nil {
		return err
	}
	options, err := s.drive.ShareOptions(r.Context(), token)
	if err != nil {
		return httpx.ServiceUnavailable("Không thể đọc tuỳ chọn link chia sẻ.", err)
	}
	return httpx.OK(w, map[string]any{
		"maxDownloads": options.MaxDownloads, "allowUpload": options.AllowUpload,
		"uploadOnly": options.UploadOnly, "passwordProtected": options.PasswordProtected,
		"title": options.Title, "message": options.Message, "accent": options.Accent,
		"companyName": options.CompanyName, "logoUrl": options.LogoURL,
	})
}

type shareOptionsInput struct {
	Token             *string `json:"token"`
	MaxDownloads      int     `json:"maxDownloads"`
	AllowUpload       bool    `json:"allowUpload"`
	UploadOnly        bool    `json:"uploadOnly"`
	PasswordProtected bool    `json:"passwordProtected"`
	Password          string  `json:"password"`
	Title             string  `json:"title"`
	Message           string  `json:"message"`
	Accent            string  `json:"accent"`
	CompanyName       string  `json:"companyName"`
	LogoURL           string  `json:"logoUrl"`
}

func (s *Service) putShareOptions(w http.ResponseWriter, r *http.Request) error {
	principal, _ := access.PrincipalFrom(r.Context())
	var input shareOptionsInput
	if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil {
		return err
	}
	if input.Token == nil || !validShareToken(strings.TrimSpace(*input.Token)) {
		return httpx.BadRequest("Token không hợp lệ.")
	}
	token := strings.TrimSpace(*input.Token)
	if _, err := s.ownedShare(r.Context(), token, principal, "Không tìm thấy link hoặc bạn không có quyền."); err != nil {
		return err
	}
	if input.MaxDownloads < 0 {
		input.MaxDownloads = 0
	}
	options := privatedrive.ShareOptions{
		MaxDownloads: input.MaxDownloads, AllowUpload: input.AllowUpload, UploadOnly: input.UploadOnly,
		PasswordProtected: input.PasswordProtected, Title: input.Title, Message: input.Message,
		Accent: input.Accent, CompanyName: input.CompanyName, LogoURL: input.LogoURL,
	}
	if err := s.drive.SaveShareOptions(r.Context(), token, input.Password, options); err != nil {
		return httpx.BadRequest(err.Error())
	}
	details := map[string]any{
		"token": token, "maxDownloads": options.MaxDownloads,
		"allowUpload": options.AllowUpload, "passwordProtected": options.PasswordProtected,
	}
	s.auditWrite(r.Context(), principal.ID, "files.share.options", token, details)
	return httpx.OK(w, map[string]any{"ok": true})
}

func (s *Service) shareQR(w http.ResponseWriter, r *http.Request) error {
	principal, _ := access.PrincipalFrom(r.Context())
	token := strings.TrimSpace(r.URL.Query().Get("token"))
	if !validShareToken(token) {
		return httpx.BadRequest("Token không hợp lệ.")
	}
	if _, err := s.ownedShare(r.Context(), token, principal, "Không tìm thấy link."); err != nil {
		return err
	}
	host := strings.TrimSpace(r.Host)
	if host == "" || strings.ContainsAny(host, "\r\n/\\") {
		return httpx.BadRequest("Host không hợp lệ.")
	}
	shareURL := requestScheme(r, s.trustProxy) + "://" + host + "/share/" + token
	svg, err := qrSVG(shareURL)
	if err != nil {
		return &httpx.Error{Status: http.StatusInternalServerError, Message: "Không thể tạo QR cho link chia sẻ.", Cause: err}
	}
	w.Header().Set("Content-Type", "image/svg+xml; charset=utf-8")
	w.Header().Set("Cache-Control", "private, no-store")
	w.WriteHeader(http.StatusOK)
	_, err = w.Write(svg)
	return err
}

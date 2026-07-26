package files

import (
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"github.com/qunv/server-manager/remotee/internal/access"
	"github.com/qunv/server-manager/remotee/internal/platform/httpx"
)

type shareInfo struct {
	Token            string `json:"token"`
	SharePath        string `json:"sharePath"`
	Source           string `json:"source"`
	Status           string `json:"status"`
	CreatedBy        int64  `json:"createdBy"`
	CreatedByName    string `json:"createdByName"`
	AccessScope      string `json:"accessScope"`
	RecipientNames   string `json:"recipientNames"`
	RecipientCount   int64  `json:"recipientCount"`
	CreatedAt        string `json:"createdAt"`
	ExpiresAt        string `json:"expiresAt"`
	RevokedAt        string `json:"revokedAt"`
	DownloadCount    int64  `json:"downloadCount"`
	LastDownloadedAt string `json:"lastDownloadedAt"`
	CanRevoke        bool   `json:"canRevoke"`
}

func (s *Service) info(w http.ResponseWriter, r *http.Request) error {
	volume, err := s.volumes.find(requestedVolumeID(r))
	if err != nil {
		return err
	}
	target, err := resolveManagedPath(volume, r.URL.Query().Get("path"), false)
	if err != nil {
		return httpx.NotFound(err.Error())
	}
	info, err := os.Lstat(target.Absolute)
	if err != nil {
		return &httpx.Error{Status: http.StatusInternalServerError, Message: "Không thể đọc thông tin tệp hoặc thư mục.", Cause: err}
	}
	if info.Mode()&os.ModeSymlink != 0 || (!info.IsDir() && !info.Mode().IsRegular()) {
		return httpx.BadRequest("Chỉ hỗ trợ xem thông tin tệp hoặc thư mục thông thường.")
	}
	identity, err := fileIdentity(target.Absolute)
	if err != nil {
		return &httpx.Error{Status: http.StatusInternalServerError, Message: "Không thể xác định định danh tệp hoặc thư mục.", Cause: err}
	}
	metadata, ok := info.Sys().(*syscall.Stat_t)
	if !ok {
		return &httpx.Error{Status: http.StatusInternalServerError, Message: "Không thể đọc thông tin tệp hoặc thư mục."}
	}
	item := map[string]any{
		"name": filepath.Base(target.Absolute), "path": target.Relative,
		"directory": info.IsDir(), "type": map[bool]string{true: "directory", false: "file"}[info.IsDir()],
		"extension":   map[bool]string{true: "", false: filepath.Ext(target.Absolute)}[info.IsDir()],
		"permissions": fmt.Sprintf("0%03o", info.Mode().Perm()),
		"ownerUid":    uint64(metadata.Uid), "ownerGid": uint64(metadata.Gid), "identity": identity,
		"metadataChangedAt": isoTimestamp(time.Unix(metadata.Ctim.Sec, metadata.Ctim.Nsec)),
		"modifiedAt":        isoTimestamp(info.ModTime()),
	}
	if info.IsDir() {
		statistics := calculateDirectoryStats(r.Context(), target.Absolute)
		item["size"] = statistics.TotalBytes
		item["fileCount"] = statistics.FileCount
		item["directoryCount"] = statistics.DirectoryCount
		item["statisticsComplete"] = statistics.Complete
	} else {
		size := uint64(0)
		if info.Size() > 0 {
			size = uint64(info.Size())
		}
		item["size"] = size
		item["fileCount"] = uint64(1)
		item["directoryCount"] = uint64(0)
		item["statisticsComplete"] = true
	}
	principal, _ := access.PrincipalFrom(r.Context())
	canManageShares := volume.ID == "samba" && principal.Role.ManageFiles()
	output := map[string]any{"item": item, "canManageShares": canManageShares, "shares": []shareInfo{}, "activeShareCount": 0}
	if !canManageShares {
		return httpx.OK(w, output)
	}
	shares, active, err := s.fileShares(r, identity, principal)
	if err != nil {
		return httpx.ServiceUnavailable("Không thể đọc lịch sử link chia sẻ. Hãy kiểm tra migration database.", err)
	}
	output["shares"] = shares
	output["activeShareCount"] = active
	return httpx.OK(w, output)
}

func (s *Service) fileShares(r *http.Request, identity string, principal access.Principal) ([]shareInfo, int, error) {
	rows, err := s.pool.Query(r.Context(), `
SELECT shares.token,shares.created_by,COALESCE(users.display_name,''),shares.access_scope,
       COALESCE((SELECT string_agg(recipient.display_name,', ' ORDER BY recipient.display_name)
                 FROM file_share_recipients memberships
                 JOIN app_users recipient ON recipient.id=memberships.user_id
                 WHERE memberships.share_token=shares.token),''),
       (SELECT COUNT(*) FROM file_share_recipients memberships WHERE memberships.share_token=shares.token)::bigint,
       shares.download_count,COALESCE(shares.last_downloaded_at::text,''),
       COALESCE(shares.revoked_at::text,''),
       CASE WHEN shares.revoked_at IS NOT NULL THEN 'revoked'
            WHEN shares.expires_at<=NOW() THEN 'expired' ELSE 'active' END,
       shares.expires_at::text,shares.created_at::text
FROM file_shares shares LEFT JOIN app_users users ON users.id=shares.created_by
WHERE shares.file_identity=$1
ORDER BY (shares.revoked_at IS NULL AND shares.expires_at>NOW()) DESC,shares.created_at DESC LIMIT 30`, identity)
	if err != nil {
		return nil, 0, err
	}
	defer rows.Close()
	items := make([]shareInfo, 0)
	active := 0
	for rows.Next() {
		var item shareInfo
		if err := rows.Scan(
			&item.Token, &item.CreatedBy, &item.CreatedByName, &item.AccessScope,
			&item.RecipientNames, &item.RecipientCount, &item.DownloadCount,
			&item.LastDownloadedAt, &item.RevokedAt, &item.Status, &item.ExpiresAt, &item.CreatedAt,
		); err != nil {
			return nil, 0, err
		}
		item.SharePath = "/share/" + item.Token
		item.Source = "private-drive"
		if firmwareShareToken(item.Token) {
			item.Source = "firmware"
		}
		item.CanRevoke = item.Status == "active" && (item.CreatedBy == principal.ID || principal.Role == access.RoleAdmin)
		if item.Status == "active" {
			active++
		}
		items = append(items, item)
	}
	return items, active, rows.Err()
}

func firmwareShareToken(value string) bool {
	if len(value) != 64 {
		return false
	}
	for _, character := range value {
		if !strings.ContainsRune("0123456789abcdefABCDEF", character) {
			return false
		}
	}
	return true
}

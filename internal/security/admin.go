package security

import (
	"context"
	"net/http"
	"regexp"
	"strconv"
	"strings"

	"github.com/qunv/remotee/internal/access"
	"github.com/qunv/remotee/internal/platform/httpx"
	platformi18n "github.com/qunv/remotee/internal/platform/i18n"
)

type allowlistItem struct {
	ID        int64  `json:"id"`
	CIDR      string `json:"cidr"`
	Label     string `json:"label"`
	Enabled   bool   `json:"enabled"`
	CreatedAt string `json:"createdAt"`
}

func (s *Service) listAllowlist(w http.ResponseWriter, r *http.Request) error {
	rows, err := s.pool.Query(r.Context(), `SELECT id,cidr::text,label,enabled,created_at::text FROM admin_ip_allowlist ORDER BY created_at DESC`)
	if err != nil {
		return httpx.ServiceUnavailable("Không thể đọc IP allowlist.", err)
	}
	defer rows.Close()
	items := make([]allowlistItem, 0)
	for rows.Next() {
		var v allowlistItem
		if err := rows.Scan(&v.ID, &v.CIDR, &v.Label, &v.Enabled, &v.CreatedAt); err != nil {
			return err
		}
		items = append(items, v)
	}
	return httpx.OK(w, map[string]any{"items": items, "currentIp": httpx.ClientIP(r, s.trustProxy)})
}

type allowlistInput struct {
	CIDR  string `json:"cidr"`
	Label string `json:"label"`
}

func (s *Service) createAllowlist(w http.ResponseWriter, r *http.Request) error {
	var in allowlistInput
	if err := httpx.DecodeJSON(r, 1<<20, &in); err != nil {
		return httpx.BadRequest("CIDR hoặc nhãn không hợp lệ.")
	}
	in.CIDR = strings.TrimSpace(in.CIDR)
	if in.CIDR == "" || len(in.CIDR) > 64 || len(in.Label) > 100 {
		return httpx.BadRequest("CIDR hoặc nhãn không hợp lệ.")
	}
	p, _ := access.PrincipalFrom(r.Context())
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		return httpx.ServiceUnavailable("Không thể lưu CIDR. Kiểm tra định dạng và trùng lặp.", err)
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	var v allowlistItem
	if err := tx.QueryRow(r.Context(), `INSERT INTO admin_ip_allowlist(cidr,label,created_by) VALUES($1::cidr,$2,$3) ON CONFLICT(cidr) DO UPDATE SET label=EXCLUDED.label,enabled=TRUE RETURNING id,cidr::text,label,enabled,created_at::text`, in.CIDR, in.Label, p.ID).Scan(&v.ID, &v.CIDR, &v.Label, &v.Enabled, &v.CreatedAt); err != nil {
		return httpx.BadRequest("Không thể lưu CIDR. Kiểm tra định dạng và trùng lặp.")
	}
	var allowed bool
	if err := tx.QueryRow(r.Context(), `SELECT NOT EXISTS(SELECT 1 FROM admin_ip_allowlist WHERE enabled=TRUE) OR EXISTS(SELECT 1 FROM admin_ip_allowlist WHERE enabled=TRUE AND $1::inet <<= cidr)`, httpx.ClientIP(r, s.trustProxy)).Scan(&allowed); err != nil {
		return httpx.ServiceUnavailable("Không thể kiểm tra IP allowlist.", err)
	}
	if !allowed {
		return httpx.BadRequest("CIDR này không chứa IP hiện tại; thay đổi đã được huỷ để tránh tự khoá tài khoản.")
	}
	if err := tx.Commit(r.Context()); err != nil {
		return httpx.ServiceUnavailable("Không thể lưu CIDR. Kiểm tra định dạng và trùng lặp.", err)
	}
	s.audit.Write(r.Context(), p.ID, "security.allowlist.create", v.CIDR, nil)
	return httpx.JSON(w, http.StatusCreated, map[string]any{"id": v.ID, "cidr": v.CIDR, "label": v.Label})
}
func (s *Service) deleteAllowlist(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r)
	if err != nil {
		return err
	}
	tag, err := s.pool.Exec(r.Context(), `DELETE FROM admin_ip_allowlist WHERE id=$1`, id)
	if err != nil {
		return httpx.ServiceUnavailable("Không thể xoá CIDR.", err)
	}
	if tag.RowsAffected() == 0 {
		return httpx.NotFound("Không tìm thấy CIDR.")
	}
	p, _ := access.PrincipalFrom(r.Context())
	s.audit.Write(r.Context(), p.ID, "security.allowlist.delete", strconv.FormatInt(id, 10), nil)
	return httpx.OK(w, map[string]any{"ok": true})
}

type vaultItem struct {
	ID            int64  `json:"id"`
	Name          string `json:"name"`
	Description   string `json:"description"`
	CreatedByName string `json:"createdByName"`
	CreatedAt     string `json:"createdAt"`
	UpdatedAt     string `json:"updatedAt"`
}

func (s *Service) listVault(w http.ResponseWriter, r *http.Request) error {
	rows, err := s.pool.Query(r.Context(), `SELECT v.id,v.secret_name,v.description,COALESCE(u.display_name,'Tài khoản đã xoá'),v.created_at::text,v.updated_at::text FROM secrets_vault v LEFT JOIN app_users u ON u.id=v.created_by ORDER BY v.secret_name`)
	if err != nil {
		return httpx.ServiceUnavailable("Không thể đọc Secrets Vault.", err)
	}
	defer rows.Close()
	items := make([]vaultItem, 0)
	for rows.Next() {
		var v vaultItem
		if err := rows.Scan(&v.ID, &v.Name, &v.Description, &v.CreatedByName, &v.CreatedAt, &v.UpdatedAt); err != nil {
			return err
		}
		items = append(items, v)
	}
	return httpx.OK(w, map[string]any{"items": items})
}

var vaultName = regexp.MustCompile(`^[A-Za-z][A-Za-z0-9._-]{1,63}$`)

type vaultInput struct {
	Name        string `json:"name"`
	Description string `json:"description"`
	Secret      string `json:"secret"`
}

func (s *Service) upsertVault(w http.ResponseWriter, r *http.Request) error {
	var in vaultInput
	if err := httpx.DecodeJSON(r, 1<<20, &in); err != nil {
		return httpx.BadRequest("Tên secret, mô tả hoặc giá trị secret không hợp lệ.")
	}
	in.Name = strings.TrimSpace(in.Name)
	if !vaultName.MatchString(in.Name) || in.Secret == "" || len(in.Secret) > 65536 || len(in.Description) > 200 {
		return httpx.BadRequest("Tên secret, mô tả hoặc giá trị secret không hợp lệ.")
	}
	p, _ := access.PrincipalFrom(r.Context())
	var id int64
	var name, description string
	if err := s.pool.QueryRow(r.Context(), `INSERT INTO secrets_vault(secret_name,description,secret_cipher,created_by) VALUES($1,$2,pgp_sym_encrypt($3,$5),$4) ON CONFLICT(secret_name) DO UPDATE SET description=EXCLUDED.description,secret_cipher=EXCLUDED.secret_cipher,created_by=EXCLUDED.created_by,updated_at=NOW() RETURNING id,secret_name,description`, in.Name, in.Description, in.Secret, p.ID, s.secretKey).Scan(&id, &name, &description); err != nil {
		return httpx.ServiceUnavailable("Không thể mã hoá hoặc lưu secret.", err)
	}
	s.audit.Write(r.Context(), p.ID, "security.vault.upsert", name, nil)
	return httpx.OK(w, map[string]any{"id": id, "name": name, "description": description})
}
func (s *Service) deleteVault(w http.ResponseWriter, r *http.Request) error {
	id, err := pathID(r)
	if err != nil {
		return err
	}
	tag, err := s.pool.Exec(r.Context(), `DELETE FROM secrets_vault WHERE id=$1`, id)
	if err != nil {
		return httpx.ServiceUnavailable("Không thể xoá secret.", err)
	}
	if tag.RowsAffected() == 0 {
		return httpx.NotFound("Không tìm thấy secret.")
	}
	p, _ := access.PrincipalFrom(r.Context())
	s.audit.Write(r.Context(), p.ID, "security.vault.delete", strconv.FormatInt(id, 10), nil)
	return httpx.OK(w, map[string]any{"ok": true})
}
func (s *Service) auditIntegrity(w http.ResponseWriter, r *http.Request) error {
	result, err := s.audit.Integrity(r.Context())
	if err != nil {
		return httpx.ServiceUnavailable(platformi18n.Text(r, "audit.integrityFailed"), err)
	}
	return httpx.OK(w, result)
}

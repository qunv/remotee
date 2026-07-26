package sites

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/qunv/server-manager/remotee/internal/access"
	"github.com/qunv/server-manager/remotee/internal/platform/httpx"
	"github.com/qunv/server-manager/remotee/internal/validation"
)

type Auditor interface {
	Write(context.Context, int64, string, string, any)
}
type Site struct {
	ID          int64  `json:"id"`
	SiteKey     string `json:"siteKey"`
	DisplayName string `json:"displayName"`
	URL         string `json:"url"`
	Active      bool   `json:"active"`
	CreatedAt   string `json:"createdAt"`
	UpdatedAt   string `json:"updatedAt"`
}
type Service struct {
	pool  *pgxpool.Pool
	audit Auditor
}

func New(pool *pgxpool.Pool, audit Auditor) *Service { return &Service{pool: pool, audit: audit} }
func (s *Service) Register(mux *http.ServeMux, authorize func(httpx.Handler, bool) http.Handler) {
	mux.Handle("GET /api/sites", authorize(s.list, true))
	mux.Handle("POST /api/sites", authorize(s.create, true))
	mux.Handle("PUT /api/sites/{id}", authorize(s.update, true))
	mux.Handle("DELETE /api/sites/{id}", authorize(s.delete, true))
}
func scanSite(row pgx.Row) (Site, error) {
	var v Site
	err := row.Scan(&v.ID, &v.SiteKey, &v.DisplayName, &v.URL, &v.Active, &v.CreatedAt, &v.UpdatedAt)
	return v, err
}
func (s *Service) list(w http.ResponseWriter, r *http.Request) error {
	rows, err := s.pool.Query(r.Context(), `SELECT id,site_key,display_name,COALESCE(url,''),active,created_at::text,updated_at::text FROM managed_sites ORDER BY display_name,id`)
	if err != nil {
		return httpx.ServiceUnavailable("Không thể đọc danh sách site.", err)
	}
	defer rows.Close()
	items := make([]Site, 0)
	for rows.Next() {
		v, err := scanSite(rows)
		if err != nil {
			return err
		}
		items = append(items, v)
	}
	return httpx.OK(w, map[string]any{"items": items})
}

type input struct {
	SiteKey     string  `json:"siteKey"`
	DisplayName string  `json:"displayName"`
	URL         *string `json:"url"`
	Active      *bool   `json:"active"`
}

func normalize(in input, create bool) (input, error) {
	var err error
	if create {
		in.SiteKey, err = httpx.RequireString(in.SiteKey, 64, "Mã site, tên hiển thị hoặc địa chỉ site không hợp lệ.")
		if err != nil {
			return in, err
		}
		if !validation.SiteKey(in.SiteKey) {
			return in, httpx.BadRequest("Mã site, tên hiển thị hoặc địa chỉ site không hợp lệ.")
		}
	}
	in.DisplayName, err = httpx.RequireString(in.DisplayName, 100, "Tên hiển thị hoặc địa chỉ site không hợp lệ.")
	if err != nil {
		return in, err
	}
	if in.URL == nil {
		empty := ""
		in.URL = &empty
	}
	if len(*in.URL) > 255 || !validation.SiteURL(*in.URL) {
		return in, httpx.BadRequest("Tên hiển thị hoặc địa chỉ site không hợp lệ.")
	}
	return in, nil
}
func (s *Service) create(w http.ResponseWriter, r *http.Request) error {
	var in input
	if err := httpx.DecodeJSON(r, 1<<20, &in); err != nil {
		return err
	}
	in, err := normalize(in, true)
	if err != nil {
		return err
	}
	active := true
	if in.Active != nil {
		active = *in.Active
	}
	v, err := scanSite(s.pool.QueryRow(r.Context(), `INSERT INTO managed_sites(site_key,display_name,url,active) VALUES($1,$2,$3,$4) RETURNING id,site_key,display_name,COALESCE(url,''),active,created_at::text,updated_at::text`, in.SiteKey, in.DisplayName, *in.URL, active))
	if err != nil {
		return httpx.Conflict("Không thể tạo site. Mã site có thể đã tồn tại.")
	}
	p, _ := access.PrincipalFrom(r.Context())
	s.audit.Write(r.Context(), p.ID, "sites.create", v.SiteKey, map[string]any{"siteKey": v.SiteKey})
	return httpx.JSON(w, http.StatusCreated, map[string]any{"site": v})
}
func id(r *http.Request) (int64, error) {
	v, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || v <= 0 {
		return 0, httpx.BadRequest("ID không hợp lệ.")
	}
	return v, nil
}
func (s *Service) update(w http.ResponseWriter, r *http.Request) error {
	siteID, err := id(r)
	if err != nil {
		return err
	}
	var in input
	if err := httpx.DecodeJSON(r, 1<<20, &in); err != nil {
		return err
	}
	in, err = normalize(in, false)
	if err != nil {
		return err
	}
	active := true
	if in.Active != nil {
		active = *in.Active
	}
	v, err := scanSite(s.pool.QueryRow(r.Context(), `UPDATE managed_sites SET display_name=$1,url=$2,active=$3 WHERE id=$4 RETURNING id,site_key,display_name,COALESCE(url,''),active,created_at::text,updated_at::text`, in.DisplayName, *in.URL, active, siteID))
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound("Không tìm thấy site.")
	}
	if err != nil {
		return httpx.ServiceUnavailable("Không thể cập nhật site.", err)
	}
	p, _ := access.PrincipalFrom(r.Context())
	s.audit.Write(r.Context(), p.ID, "sites.update", v.SiteKey, nil)
	return httpx.OK(w, map[string]any{"site": v})
}
func (s *Service) delete(w http.ResponseWriter, r *http.Request) error {
	siteID, err := id(r)
	if err != nil {
		return err
	}
	var key string
	err = s.pool.QueryRow(r.Context(), "DELETE FROM managed_sites WHERE id=$1 RETURNING site_key", siteID).Scan(&key)
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound("Không tìm thấy site.")
	}
	if err != nil {
		return httpx.ServiceUnavailable("Không thể xoá site.", err)
	}
	p, _ := access.PrincipalFrom(r.Context())
	s.audit.Write(r.Context(), p.ID, "sites.delete", key, nil)
	return httpx.OK(w, map[string]any{"ok": true})
}

var _ = strings.TrimSpace

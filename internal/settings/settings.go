package settings

import (
	"context"
	"encoding/json"
	"net/http"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/qunv/server-manager/remotee/internal/access"
	"github.com/qunv/server-manager/remotee/internal/platform/httpx"
)

type Auditor interface {
	Write(context.Context, int64, string, string, any)
}
type Preferences struct {
	Version                 int    `json:"version"`
	Language                string `json:"language"`
	ThemeMode               string `json:"themeMode"`
	Accent                  string `json:"accent"`
	Density                 string `json:"density"`
	FontSize                string `json:"fontSize"`
	ReduceMotion            bool   `json:"reduceMotion"`
	ShowContacts            bool   `json:"showContacts"`
	DashboardRefreshSeconds int    `json:"dashboardRefreshSeconds"`
	HealthRefreshSeconds    int    `json:"healthRefreshSeconds"`
	WarningThreshold        int    `json:"warningThreshold"`
	CriticalThreshold       int    `json:"criticalThreshold"`
}

func Default() Preferences {
	return Preferences{Version: 1, Language: "vi", ThemeMode: "system", Accent: "blue", Density: "comfortable", FontSize: "large", ReduceMotion: false, ShowContacts: true, DashboardRefreshSeconds: 5, HealthRefreshSeconds: 10, WarningThreshold: 75, CriticalThreshold: 90}
}
func (p Preferences) Validate() error {
	allowed := func(v string, items ...string) bool {
		for _, i := range items {
			if v == i {
				return true
			}
		}
		return false
	}
	if !allowed(p.Language, "vi", "en") || !allowed(p.ThemeMode, "light", "dark", "system") || !allowed(p.Accent, "blue", "indigo", "violet", "emerald", "amber", "rose") || !allowed(p.Density, "comfortable", "compact") || !allowed(p.FontSize, "standard", "large", "extra-large") {
		return httpx.BadRequest("Giá trị cài đặt cá nhân nằm ngoài phạm vi cho phép.")
	}
	validDash := p.DashboardRefreshSeconds == 3 || p.DashboardRefreshSeconds == 5 || p.DashboardRefreshSeconds == 10 || p.DashboardRefreshSeconds == 30
	validHealth := p.HealthRefreshSeconds == 5 || p.HealthRefreshSeconds == 10 || p.HealthRefreshSeconds == 30 || p.HealthRefreshSeconds == 60
	if !validDash || !validHealth || p.WarningThreshold < 50 || p.WarningThreshold > 89 || p.CriticalThreshold < 70 || p.CriticalThreshold > 99 || p.CriticalThreshold <= p.WarningThreshold {
		return httpx.BadRequest("Giá trị cài đặt cá nhân nằm ngoài phạm vi cho phép.")
	}
	p.Version = 1
	return nil
}

type Service struct {
	pool  *pgxpool.Pool
	audit Auditor
}

func New(pool *pgxpool.Pool, audit Auditor) *Service { return &Service{pool: pool, audit: audit} }
func (s *Service) Register(mux *http.ServeMux, authorize func(httpx.Handler, bool) http.Handler) {
	mux.Handle("GET /api/settings", authorize(s.get, false))
	mux.Handle("PUT /api/settings/preferences", authorize(s.put, false))
}
func (s *Service) get(w http.ResponseWriter, r *http.Request) error {
	p, _ := access.PrincipalFrom(r.Context())
	var raw []byte
	err := s.pool.QueryRow(r.Context(), "SELECT settings FROM user_preferences WHERE user_id=$1", p.ID).Scan(&raw)
	prefs := Default()
	has := true
	if err == pgx.ErrNoRows {
		has = false
	} else if err != nil {
		return httpx.ServiceUnavailable("Không thể đọc cài đặt cá nhân từ database.", err)
	} else if json.Unmarshal(raw, &prefs) != nil {
		prefs = Default()
	}
	return httpx.OK(w, map[string]any{"hasUserPreferences": has, "preferences": prefs})
}
func (s *Service) put(w http.ResponseWriter, r *http.Request) error {
	var prefs Preferences
	if err := httpx.DecodeJSON(r, 1<<20, &prefs); err != nil {
		return httpx.BadRequest("Dữ liệu cài đặt cá nhân không hợp lệ.")
	}
	if prefs.Language == "" {
		prefs.Language = "vi"
	}
	if prefs.FontSize == "" {
		prefs.FontSize = "large"
	}
	if err := prefs.Validate(); err != nil {
		return err
	}
	prefs.Version = 1
	data, _ := json.Marshal(prefs)
	p, _ := access.PrincipalFrom(r.Context())
	tag, err := s.pool.Exec(r.Context(), `INSERT INTO user_preferences(user_id,settings) SELECT id,$2::jsonb FROM app_users WHERE id=$1 AND active=TRUE ON CONFLICT(user_id) DO UPDATE SET settings=EXCLUDED.settings`, p.ID, string(data))
	if err != nil {
		return httpx.ServiceUnavailable("Không thể lưu cài đặt cá nhân vào database.", err)
	}
	if tag.RowsAffected() == 0 {
		return httpx.NotFound("Không tìm thấy tài khoản đang hoạt động.")
	}
	s.audit.Write(r.Context(), p.ID, "settings.preferences.update", p.Username, nil)
	return httpx.OK(w, map[string]any{"preferences": prefs, "message": "Đã lưu cài đặt cá nhân vào database."})
}

package users

import (
	"context"
	"errors"
	"io"
	"mime/multipart"
	"net/http"
	"sort"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/qunv/server-manager/remotee/internal/access"
	"github.com/qunv/server-manager/remotee/internal/platform/httpx"
	"github.com/qunv/server-manager/remotee/internal/profilemedia"
	"github.com/qunv/server-manager/remotee/internal/validation"
)

type Auditor interface {
	Write(context.Context, int64, string, string, any)
}
type Profile struct {
	DateOfBirth string `json:"dateOfBirth"`
	Hometown    string `json:"hometown"`
	Description string `json:"description"`
	Education   string `json:"education"`
}
type User struct {
	ID                  int64       `json:"id"`
	Username            string      `json:"username"`
	DisplayName         string      `json:"displayName"`
	Role                access.Role `json:"role"`
	Active              bool        `json:"active"`
	Status              string      `json:"status"`
	DateOfBirth         string      `json:"dateOfBirth"`
	Hometown            string      `json:"hometown"`
	Description         string      `json:"description"`
	Education           string      `json:"education"`
	SiteKeys            []string    `json:"siteKeys"`
	CreatedAt           string      `json:"createdAt"`
	UpdatedAt           string      `json:"updatedAt"`
	FriendshipStatus    string      `json:"friendshipStatus,omitempty"`
	FriendshipRequestID int64       `json:"friendshipRequestId,omitempty"`
	AvatarURL           string      `json:"avatarUrl"`
	CoverURL            string      `json:"coverUrl"`
}

type ProfileView struct {
	ID                  int64       `json:"id"`
	Username            string      `json:"username"`
	DisplayName         string      `json:"displayName"`
	Role                access.Role `json:"role"`
	DateOfBirth         string      `json:"dateOfBirth"`
	Hometown            string      `json:"hometown"`
	Description         string      `json:"description"`
	Education           string      `json:"education"`
	CreatedAt           string      `json:"createdAt"`
	UpdatedAt           string      `json:"updatedAt"`
	FriendshipStatus    string      `json:"friendshipStatus"`
	FriendshipRequestID int64       `json:"friendshipRequestId"`
	AvatarURL           string      `json:"avatarUrl"`
	CoverURL            string      `json:"coverUrl"`
}
type SessionRotator interface {
	RotateSession(context.Context, pgx.Tx, access.Principal) (*http.Cookie, error)
}

type Service struct {
	pool     *pgxpool.Pool
	audit    Auditor
	media    *profilemedia.Store
	sessions SessionRotator
}

func New(pool *pgxpool.Pool, audit Auditor, media *profilemedia.Store, sessions SessionRotator) *Service {
	return &Service{pool: pool, audit: audit, media: media, sessions: sessions}
}
func (s *Service) Register(mux *http.ServeMux, authorize func(httpx.Handler, bool) http.Handler) {
	mux.Handle("GET /api/profiles", authorize(s.listProfiles, false))
	mux.Handle("GET /api/profiles/{id}", authorize(s.getProfile, false))
	mux.Handle("PUT /api/profile", authorize(s.updateProfile, false))
	mux.Handle("GET /api/profiles/{id}/media/{kind}", authorize(s.getMedia, false))
	mux.Handle("POST /api/profile/media", authorize(s.putMedia, false))
	mux.Handle("DELETE /api/profile/media/{kind}", authorize(s.deleteMedia, false))
	mux.Handle("PUT /api/profile/password", authorize(s.changePassword, false))
	mux.Handle("GET /api/users", authorize(s.listUsers, true))
	mux.Handle("POST /api/users", authorize(s.createUser, true))
	mux.Handle("PUT /api/users/{id}", authorize(s.updateUser, true))
	mux.Handle("DELETE /api/users/{id}", authorize(s.deleteUser, true))
}
func (s *Service) decorate(u *User) {
	u.AvatarURL = s.media.URL(u.ID, "avatar")
	u.CoverURL = s.media.URL(u.ID, "cover")
	if u.SiteKeys == nil {
		u.SiteKeys = []string{}
	}
}
func profileView(u User) ProfileView {
	return ProfileView{
		ID: u.ID, Username: u.Username, DisplayName: u.DisplayName, Role: u.Role,
		DateOfBirth: u.DateOfBirth, Hometown: u.Hometown, Description: u.Description,
		Education: u.Education, CreatedAt: u.CreatedAt, UpdatedAt: u.UpdatedAt,
		FriendshipStatus: u.FriendshipStatus, FriendshipRequestID: u.FriendshipRequestID,
		AvatarURL: u.AvatarURL, CoverURL: u.CoverURL,
	}
}
func scanUser(row pgx.Row, profile bool) (User, error) {
	var u User
	var role string
	var sites string
	if profile {
		err := row.Scan(&u.ID, &u.Username, &u.DisplayName, &role, &u.Active, &u.DateOfBirth, &u.Hometown, &u.Description, &u.Education, &u.CreatedAt, &u.UpdatedAt, &u.FriendshipStatus, &u.FriendshipRequestID)
		r, _ := access.ParseRole(role)
		u.Role = r
		u.Status = statusFor(u.Active)
		return u, err
	}
	err := row.Scan(&u.ID, &u.Username, &u.DisplayName, &role, &u.Active, &u.DateOfBirth, &u.Hometown, &u.Description, &u.Education, &u.CreatedAt, &u.UpdatedAt, &sites)
	r, _ := access.ParseRole(role)
	u.Role = r
	u.Status = statusFor(u.Active)
	if sites != "" {
		u.SiteKeys = strings.Split(sites, ",")
	}
	return u, err
}
func statusFor(active bool) string {
	if active {
		return "active"
	}
	return "disabled"
}

const userSelect = `SELECT u.id,u.username,u.display_name,u.role::text,u.active,COALESCE(u.date_of_birth::text,''),u.hometown,u.description,u.education,u.created_at::text,u.updated_at::text,COALESCE(string_agg(s.site_key,',' ORDER BY s.site_key),'') FROM app_users u LEFT JOIN user_site_access usa ON usa.user_id=u.id LEFT JOIN managed_sites s ON s.id=usa.site_id GROUP BY u.id`
const profileSelect = `SELECT u.id,u.username,u.display_name,u.role::text,u.active,COALESCE(u.date_of_birth::text,''),u.hometown,u.description,u.education,u.created_at::text,u.updated_at::text,CASE WHEN u.id=$1 THEN 'self' WHEN f.status='accepted' THEN 'friend' WHEN f.requester_id=$1 THEN 'pending_sent' WHEN f.addressee_id=$1 THEN 'pending_received' ELSE 'none' END,COALESCE(f.id,0) FROM app_users u LEFT JOIN user_friendships f ON((f.requester_id=$1 AND f.addressee_id=u.id) OR(f.addressee_id=$1 AND f.requester_id=u.id))`

func (s *Service) listProfiles(w http.ResponseWriter, r *http.Request) error {
	p, _ := access.PrincipalFrom(r.Context())
	rows, err := s.pool.Query(r.Context(), profileSelect+` WHERE u.active=TRUE ORDER BY lower(u.display_name),u.id`, p.ID)
	if err != nil {
		return httpx.ServiceUnavailable("Không thể đọc danh bạ thành viên.", err)
	}
	defer rows.Close()
	items := make([]ProfileView, 0)
	for rows.Next() {
		u, err := scanUser(rows, true)
		if err != nil {
			return err
		}
		s.decorate(&u)
		u.Status = ""
		items = append(items, profileView(u))
	}
	return httpx.OK(w, map[string]any{"items": items})
}
func parseID(r *http.Request) (int64, error) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil || id <= 0 {
		return 0, httpx.BadRequest("ID không hợp lệ.")
	}
	return id, nil
}
func (s *Service) getProfile(w http.ResponseWriter, r *http.Request) error {
	id, err := parseID(r)
	if err != nil {
		return err
	}
	p, _ := access.PrincipalFrom(r.Context())
	u, err := scanUser(s.pool.QueryRow(r.Context(), profileSelect+` WHERE u.id=$2 AND u.active=TRUE`, p.ID, id), true)
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound("Không tìm thấy hồ sơ thành viên.")
	}
	if err != nil {
		return httpx.ServiceUnavailable("Không thể đọc hồ sơ thành viên.", err)
	}
	s.decorate(&u)
	u.Status = ""
	return httpx.OK(w, map[string]any{"profile": profileView(u)})
}

type profileInput struct {
	DisplayName string `json:"displayName"`
	DateOfBirth string `json:"dateOfBirth"`
	Hometown    string `json:"hometown"`
	Description string `json:"description"`
	Education   string `json:"education"`
}

func validateProfile(in profileInput) (profileInput, error) {
	var err error
	in.DisplayName, err = httpx.RequireString(in.DisplayName, 80, "Họ tên, ngày sinh hoặc thông tin hồ sơ không hợp lệ.")
	if err != nil {
		return in, err
	}
	if len(in.DateOfBirth) > 10 || len(in.Hometown) > 160 || len(in.Description) > 2000 || len(in.Education) > 500 || !validation.DateOfBirth(in.DateOfBirth) {
		return in, httpx.BadRequest("Họ tên, ngày sinh hoặc thông tin hồ sơ không hợp lệ.")
	}
	return in, nil
}
func (s *Service) updateProfile(w http.ResponseWriter, r *http.Request) error {
	var in profileInput
	if err := httpx.DecodeJSON(r, 1<<20, &in); err != nil {
		return httpx.BadRequest("Dữ liệu hồ sơ không hợp lệ.")
	}
	in, err := validateProfile(in)
	if err != nil {
		return err
	}
	p, _ := access.PrincipalFrom(r.Context())
	u, err := scanUser(s.pool.QueryRow(r.Context(), `UPDATE app_users SET display_name=$1,date_of_birth=NULLIF($2,'')::date,hometown=$3,description=$4,education=$5 WHERE id=$6 AND active=TRUE RETURNING id,username,display_name,role::text,active,COALESCE(date_of_birth::text,''),hometown,description,education,created_at::text,updated_at::text,'self',0`, in.DisplayName, in.DateOfBirth, in.Hometown, in.Description, in.Education, p.ID), true)
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound("Không tìm thấy hồ sơ của bạn.")
	}
	if err != nil {
		return httpx.ServiceUnavailable("Không thể cập nhật hồ sơ.", err)
	}
	s.decorate(&u)
	u.Status = ""
	s.audit.Write(r.Context(), p.ID, "profile.update", p.Username, nil)
	return httpx.OK(w, map[string]any{"profile": profileView(u)})
}
func (s *Service) getMedia(w http.ResponseWriter, r *http.Request) error {
	id, err := parseID(r)
	if err != nil {
		return err
	}
	kind := r.PathValue("kind")
	if kind != "avatar" && kind != "cover" {
		return httpx.NotFound("Không tìm thấy ảnh hồ sơ.")
	}
	path, mimeType, ok := s.media.Find(id, kind)
	if !ok {
		return httpx.NotFound("Không tìm thấy ảnh hồ sơ.")
	}
	w.Header().Set("Content-Type", mimeType)
	w.Header().Set("Cache-Control", "private, max-age=31536000, immutable")
	http.ServeFile(w, r, path)
	return nil
}
func readMultipartFile(file multipart.File, max int64) ([]byte, error) {
	return io.ReadAll(io.LimitReader(file, max+1))
}
func (s *Service) putMedia(w http.ResponseWriter, r *http.Request) error {
	if err := r.ParseMultipartForm(9 << 20); err != nil {
		return httpx.BadRequest("Dữ liệu ảnh hồ sơ không hợp lệ.")
	}
	kind := r.FormValue("kind")
	if kind != "avatar" && kind != "cover" {
		return httpx.BadRequest("Hãy chọn đúng một ảnh đại diện hoặc ảnh bìa.")
	}
	file, _, err := r.FormFile("file")
	if err != nil {
		return httpx.BadRequest("Hãy chọn đúng một ảnh đại diện hoặc ảnh bìa.")
	}
	defer file.Close()
	limit := int64(4 << 20)
	if kind == "cover" {
		limit = 8 << 20
	}
	data, err := readMultipartFile(file, limit)
	if err != nil {
		return err
	}
	if int64(len(data)) > limit {
		return &httpx.Error{Status: http.StatusRequestEntityTooLarge, Message: map[bool]string{true: "Ảnh bìa vượt quá giới hạn 8 MB.", false: "Ảnh đại diện vượt quá giới hạn 4 MB."}[kind == "cover"]}
	}
	p, _ := access.PrincipalFrom(r.Context())
	url, err := s.media.Save(p.ID, kind, data, limit)
	if err != nil {
		return &httpx.Error{Status: profilemedia.ErrorStatus(err), Message: profilemedia.ErrorMessage(err, kind), Cause: err}
	}
	s.audit.Write(r.Context(), p.ID, "profile.media.update", p.Username, map[string]any{"kind": kind, "size": len(data)})
	return httpx.OK(w, map[string]any{"kind": kind, "url": url})
}
func (s *Service) deleteMedia(w http.ResponseWriter, r *http.Request) error {
	kind := r.PathValue("kind")
	if kind != "avatar" && kind != "cover" {
		return httpx.BadRequest("Loại ảnh hồ sơ không hợp lệ.")
	}
	p, _ := access.PrincipalFrom(r.Context())
	if err := s.media.Remove(p.ID, kind); err != nil {
		return &httpx.Error{Status: profilemedia.ErrorStatus(err), Message: profilemedia.ErrorMessage(err, kind), Cause: err}
	}
	s.audit.Write(r.Context(), p.ID, "profile.media.delete", p.Username, map[string]any{"kind": kind})
	return httpx.OK(w, map[string]any{"ok": true, "kind": kind})
}

type passwordInput struct {
	CurrentPassword string `json:"currentPassword"`
	NewPassword     string `json:"newPassword"`
}

func (s *Service) changePassword(w http.ResponseWriter, r *http.Request) error {
	var in passwordInput
	if err := httpx.DecodeJSON(r, 1<<20, &in); err != nil {
		return httpx.BadRequest("Dữ liệu đổi mật khẩu không hợp lệ.")
	}
	if len(in.NewPassword) < 8 || len(in.NewPassword) > 256 || in.CurrentPassword == "" {
		return httpx.BadRequest("Mật khẩu mới phải có ít nhất 8 ký tự.")
	}
	if in.NewPassword == in.CurrentPassword {
		return httpx.BadRequest("Mật khẩu mới phải khác mật khẩu hiện tại.")
	}
	p, _ := access.PrincipalFrom(r.Context())
	tx, err := s.pool.Begin(r.Context())
	if err != nil {
		return httpx.ServiceUnavailable("Không thể đổi mật khẩu lúc này.", err)
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	var available, currentOK, same, changed bool
	err = tx.QueryRow(r.Context(), `WITH account AS(SELECT id,password_hash=crypt($2,password_hash) current_ok,password_hash=crypt($3,password_hash) same_password FROM app_users WHERE id=$1 AND active=TRUE),updated AS(UPDATE app_users SET password_hash=crypt($3,gen_salt('bf')),updated_at=NOW() FROM account WHERE app_users.id=account.id AND account.current_ok AND NOT account.same_password RETURNING app_users.id) SELECT EXISTS(SELECT 1 FROM account),COALESCE((SELECT current_ok FROM account),FALSE),COALESCE((SELECT same_password FROM account),FALSE),EXISTS(SELECT 1 FROM updated)`, p.ID, in.CurrentPassword, in.NewPassword).Scan(&available, &currentOK, &same, &changed)
	if err != nil {
		return httpx.ServiceUnavailable("Không thể đổi mật khẩu lúc này.", err)
	}
	if !available {
		return httpx.Conflict("Tài khoản không còn hoạt động. Vui lòng đăng nhập lại.")
	}
	if !currentOK {
		return httpx.BadRequest("Mật khẩu hiện tại không đúng.")
	}
	if same || !changed {
		return httpx.BadRequest("Mật khẩu mới phải khác mật khẩu hiện tại.")
	}
	cookie, err := s.sessions.RotateSession(r.Context(), tx, p)
	if err != nil {
		return httpx.ServiceUnavailable("Đã đổi mật khẩu nhưng không thể làm mới phiên đăng nhập.", err)
	}
	if err := tx.Commit(r.Context()); err != nil {
		return httpx.ServiceUnavailable("Không thể hoàn tất đổi mật khẩu.", err)
	}
	http.SetCookie(w, cookie)
	s.audit.Write(r.Context(), p.ID, "profile.password_change", p.Username, nil)
	return httpx.OK(w, map[string]any{"ok": true})
}
func (s *Service) listUsers(w http.ResponseWriter, r *http.Request) error {
	rows, err := s.pool.Query(r.Context(), userSelect+` ORDER BY u.id`)
	if err != nil {
		return httpx.ServiceUnavailable("Không thể đọc danh sách người dùng.", err)
	}
	defer rows.Close()
	items := make([]User, 0)
	for rows.Next() {
		u, err := scanUser(rows, false)
		if err != nil {
			return err
		}
		s.decorate(&u)
		items = append(items, u)
	}
	return httpx.OK(w, map[string]any{"items": items})
}

type adminInput struct {
	Username    string   `json:"username"`
	DisplayName string   `json:"displayName"`
	Password    string   `json:"password"`
	Role        string   `json:"role"`
	Active      *bool    `json:"active"`
	DateOfBirth string   `json:"dateOfBirth"`
	Hometown    string   `json:"hometown"`
	Description string   `json:"description"`
	Education   string   `json:"education"`
	SiteKeys    []string `json:"siteKeys"`
}

func normalizeSites(items []string) ([]string, error) {
	seen := map[string]struct{}{}
	for _, v := range items {
		if !validation.SiteKey(v) {
			return nil, httpx.BadRequest("Thông tin cập nhật không hợp lệ.")
		}
		seen[v] = struct{}{}
	}
	out := make([]string, 0, len(seen))
	for v := range seen {
		out = append(out, v)
	}
	sort.Strings(out)
	return out, nil
}
func validateAdmin(in adminInput, create bool) (adminInput, access.Role, error) {
	pi, err := validateProfile(profileInput{DisplayName: in.DisplayName, DateOfBirth: in.DateOfBirth, Hometown: in.Hometown, Description: in.Description, Education: in.Education})
	if err != nil {
		return in, "", err
	}
	in.DisplayName = pi.DisplayName
	role, ok := access.ParseRole(in.Role)
	if !ok {
		return in, "", httpx.BadRequest("Vai trò không hợp lệ.")
	}
	sites, err := normalizeSites(in.SiteKeys)
	if err != nil {
		return in, "", err
	}
	in.SiteKeys = sites
	if create {
		if !validation.Username(in.Username) || len(in.Password) < 4 || len(in.Password) > 256 {
			return in, "", httpx.BadRequest("Tên đăng nhập, mật khẩu (tối thiểu 4 ký tự) hoặc vai trò không hợp lệ.")
		}
	} else if len(in.Password) > 256 || (in.Password != "" && len(in.Password) < 4) {
		return in, "", httpx.BadRequest("Thông tin cập nhật không hợp lệ.")
	}
	return in, role, nil
}
func joinSites(items []string) string { return strings.Join(items, ",") }
func (s *Service) createUser(w http.ResponseWriter, r *http.Request) error {
	var in adminInput
	if err := httpx.DecodeJSON(r, 2<<20, &in); err != nil {
		return httpx.BadRequest("Dữ liệu người dùng không hợp lệ.")
	}
	in, role, err := validateAdmin(in, true)
	if err != nil {
		return err
	}
	u, err := scanUser(s.pool.QueryRow(r.Context(), `WITH input_sites AS(SELECT DISTINCT site_key FROM unnest(string_to_array($9,',')) input(site_key)),site_check AS(SELECT(SELECT COUNT(*) FROM input_sites)=(SELECT COUNT(*) FROM managed_sites JOIN input_sites USING(site_key) WHERE managed_sites.active) all_sites_exist),new_user AS(INSERT INTO app_users(username,display_name,password_hash,role,date_of_birth,hometown,description,education) SELECT $1,$2,crypt($3,gen_salt('bf')),CAST($4 AS user_role),NULLIF($5,'')::date,$6,$7,$8 FROM site_check WHERE all_sites_exist RETURNING id,username,display_name,role::text,active,COALESCE(date_of_birth::text,''),hometown,description,education,created_at::text,updated_at::text),grants AS(INSERT INTO user_site_access(user_id,site_id) SELECT new_user.id,managed_sites.id FROM new_user JOIN managed_sites ON managed_sites.site_key IN(SELECT site_key FROM input_sites)) SELECT new_user.*, $9::text FROM new_user`, in.Username, in.DisplayName, in.Password, string(role), in.DateOfBirth, in.Hometown, in.Description, in.Education, joinSites(in.SiteKeys)), false)
	if err != nil {
		return httpx.Conflict("Không thể tạo người dùng. Tên đăng nhập có thể đã tồn tại.")
	}
	u.SiteKeys = in.SiteKeys
	s.decorate(&u)
	p, _ := access.PrincipalFrom(r.Context())
	s.audit.Write(r.Context(), p.ID, "users.create", u.Username, map[string]any{"username": u.Username})
	return httpx.JSON(w, http.StatusCreated, map[string]any{"user": u})
}
func (s *Service) updateUser(w http.ResponseWriter, r *http.Request) error {
	id, err := parseID(r)
	if err != nil {
		return err
	}
	var in adminInput
	if err := httpx.DecodeJSON(r, 2<<20, &in); err != nil {
		return httpx.BadRequest("Dữ liệu người dùng không hợp lệ.")
	}
	in, role, err := validateAdmin(in, false)
	if err != nil {
		return err
	}
	p, _ := access.PrincipalFrom(r.Context())
	active := true
	if in.Active != nil {
		active = *in.Active
	}
	if id == p.ID && (role != access.RoleAdmin || !active) {
		return httpx.BadRequest("Bạn không thể tự khoá hoặc tự bỏ quyền quản trị của chính mình.")
	}
	u, err := scanUser(s.pool.QueryRow(r.Context(), `WITH input_sites AS(SELECT DISTINCT site_key FROM unnest(string_to_array($10,',')) input(site_key)),site_check AS(SELECT(SELECT COUNT(*) FROM input_sites)=(SELECT COUNT(*) FROM managed_sites JOIN input_sites USING(site_key) WHERE managed_sites.active) all_sites_exist),updated_user AS(UPDATE app_users SET display_name=$1,role=CAST($2 AS user_role),active=$3,password_hash=CASE WHEN $4='' THEN password_hash ELSE crypt($4,gen_salt('bf')) END,date_of_birth=NULLIF($6,'')::date,hometown=$7,description=$8,education=$9 FROM site_check WHERE app_users.id=$5 AND all_sites_exist RETURNING app_users.id,app_users.username,app_users.display_name,app_users.role::text,app_users.active,COALESCE(app_users.date_of_birth::text,''),app_users.hometown,app_users.description,app_users.education,app_users.created_at::text,app_users.updated_at::text),cleared AS(DELETE FROM user_site_access USING updated_user WHERE user_site_access.user_id=updated_user.id AND NOT EXISTS(SELECT 1 FROM managed_sites WHERE managed_sites.id=user_site_access.site_id AND managed_sites.site_key IN(SELECT site_key FROM input_sites))),grants AS(INSERT INTO user_site_access(user_id,site_id) SELECT updated_user.id,managed_sites.id FROM updated_user JOIN managed_sites ON managed_sites.site_key IN(SELECT site_key FROM input_sites) ON CONFLICT DO NOTHING) SELECT updated_user.*,$10::text FROM updated_user`, in.DisplayName, string(role), active, in.Password, id, in.DateOfBirth, in.Hometown, in.Description, in.Education, joinSites(in.SiteKeys)), false)
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound("Không tìm thấy người dùng.")
	}
	if err != nil {
		return httpx.ServiceUnavailable("Không thể cập nhật người dùng.", err)
	}
	u.SiteKeys = in.SiteKeys
	s.decorate(&u)
	s.audit.Write(r.Context(), p.ID, "users.update", u.Username, map[string]any{"username": u.Username, "role": u.Role, "active": u.Active})
	return httpx.OK(w, map[string]any{"user": u})
}
func (s *Service) deleteUser(w http.ResponseWriter, r *http.Request) error {
	id, err := parseID(r)
	if err != nil {
		return err
	}
	p, _ := access.PrincipalFrom(r.Context())
	if id == p.ID {
		return httpx.BadRequest("Bạn không thể xoá tài khoản đang đăng nhập.")
	}
	var username string
	err = s.pool.QueryRow(r.Context(), `DELETE FROM app_users WHERE id=$1 AND NOT(role='admin' AND(SELECT COUNT(*) FROM app_users WHERE role='admin' AND active=TRUE)<=1) RETURNING username`, id).Scan(&username)
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.BadRequest("Không thể xoá người dùng hoặc đây là quản trị viên cuối cùng.")
	}
	if err != nil {
		return httpx.ServiceUnavailable("Không thể xoá người dùng.", err)
	}
	if err := s.media.RemoveAll(id); err != nil {
		return &httpx.Error{Status: http.StatusInternalServerError, Message: "Đã xoá tài khoản nhưng không thể dọn ảnh hồ sơ.", Cause: err}
	}
	s.audit.Write(r.Context(), p.ID, "users.delete", username, nil)
	return httpx.OK(w, map[string]any{"ok": true})
}

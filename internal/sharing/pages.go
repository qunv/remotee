package sharing

import (
	"fmt"
	"html/template"
	"net/http"
	"path/filepath"
	"strings"
)

var unavailableTemplate = template.Must(template.New("unavailable").Parse(`<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow,noarchive"><title>Server Manager · {{.Title}}</title><style>
:root{color-scheme:light dark}*{box-sizing:border-box}body{min-height:100vh;margin:0;padding:20px;display:grid;place-items:center;background:#f4f7fb;color:#172033;font:14px Inter,system-ui,sans-serif}.card{width:min(620px,100%);overflow:hidden;border:1px solid #dfe7f2;border-radius:24px;background:#fff;box-shadow:0 26px 76px #1d31551f}.hero{display:grid;padding:36px;grid-template-columns:auto 1fr;gap:22px;background:linear-gradient(135deg,#fff,#fff3f5)}.icon{display:grid;width:70px;height:70px;border-radius:20px;background:#ffedf0;color:#d64759;font-size:33px;place-items:center}.eyebrow{margin:2px 0 8px;color:#d64759;font-size:11px;font-weight:850;letter-spacing:.13em}.hero h1{margin:0;font-size:30px}.hero p{margin:12px 0 0;color:#6f7d92;line-height:1.7}.content{padding:27px 36px 34px}.notice{padding:16px;border:1px solid #e3eaf4;border-radius:14px;background:#f8faff}.notice strong{display:block;margin-bottom:5px}.notice p{margin:0;color:#6f7d92;line-height:1.6}.meta{display:grid;margin-top:17px;grid-template-columns:1fr 1fr;border:1px solid #e3eaf4;border-radius:14px;overflow:hidden}.meta div{padding:15px}.meta div+div{border-left:1px solid #e3eaf4}.meta span{display:block;margin-bottom:5px;color:#8390a4;font-size:11px}.button{display:inline-flex;margin-top:22px;min-height:44px;padding:0 17px;align-items:center;border:1px solid #d8e1ef;border-radius:10px;color:#33445e;text-decoration:none;font-weight:800}@media(prefers-color-scheme:dark){body{background:#0b1220;color:#edf3ff}.card{background:#111a2c;border-color:#283650}.hero{background:linear-gradient(135deg,#141f35,#281722)}.hero p,.notice p{color:#a6b3c8}.content,.notice{background:#111a2c;border-color:#283650}.meta{border-color:#283650}.meta div+div{border-color:#283650}.button{color:#d6e0ef;background:#162238;border-color:#30415f}}@media(max-width:560px){.hero{padding:26px 22px;grid-template-columns:1fr}.content{padding:23px 22px}.meta{grid-template-columns:1fr}.meta div+div{border-left:0;border-top:1px solid #e3eaf4}}</style></head><body><main class="card"><section class="hero"><div class="icon">{{.Icon}}</div><div><p class="eyebrow">SHARED ACCESS</p><h1>{{.Title}}</h1><p>{{.Summary}} Vui lòng liên hệ người đã chia sẻ để yêu cầu một liên kết mới.</p></div></section><section class="content"><div class="notice"><strong>Không thể tiếp tục truy cập</strong><p>Vì lý do bảo mật, nội dung và nút tải xuống không còn được cung cấp từ liên kết này.</p></div>{{if .ItemName}}<div class="meta"><div><span>Nội dung được chia sẻ</span><strong>{{.ItemName}}</strong></div><div><span>{{.EventLabel}}</span><strong>{{.EventTime}}</strong></div></div>{{end}}<a class="button" href="/login">Mở Server Manager</a></section></main></body></html>`))

var passwordTemplate = template.Must(template.New("password").Parse(`<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>{{.Title}}</title><style>
:root{--accent:{{.Accent}};color-scheme:light dark}*{box-sizing:border-box}body{min-height:100vh;margin:0;padding:20px;display:grid;place-items:center;color:#172033;background:#f3f6fb;font:14px Inter,system-ui,sans-serif}.card{width:min(470px,100%);padding:32px;border:1px solid #dce5f1;border-radius:22px;background:#fff;box-shadow:0 28px 80px #19325424}.brand{display:flex;align-items:center;gap:10px;color:#3d4b63;font-weight:850}.brand img{width:35px;height:35px;object-fit:contain}.icon{display:grid;width:64px;height:64px;margin:32px 0 22px;border-radius:18px;color:var(--accent);background:#edf2ff;font-size:29px;place-items:center}.eyebrow{margin:0 0 7px;color:var(--accent);font-size:10px;font-weight:900;letter-spacing:.13em}.card h1{margin:0;font-size:27px}.summary{margin:11px 0 22px;color:#718097;line-height:1.7}.error{margin:0 0 14px;padding:10px 12px;border:1px solid #f1c4cc;border-radius:9px;color:#bd3449;background:#fff0f2;font-size:12px;font-weight:750}label{display:grid;gap:7px;color:#526079;font-size:12px;font-weight:800}input{min-height:47px;padding:11px 13px;border:1px solid #cbd7e6;border-radius:10px;background:#fff;color:#172033}.button{width:100%;min-height:48px;margin-top:16px;border:0;border-radius:10px;color:#fff;background:var(--accent);font-weight:850}.meta{margin:18px 0 0;color:#8793a5;font-size:11px;line-height:1.6}@media(prefers-color-scheme:dark){body{color:#edf3ff;background:#0b1220}.card{border-color:#2d3c55;background:#131e31}.brand{color:#d8e2f2}.summary,.meta{color:#9cabbe}label{color:#c7d2e5}input{border-color:#3a4c68;background:#0e192a;color:#edf3ff}}</style></head><body><main class="card"><div class="brand"><img src="{{.LogoURL}}" alt=""><span>{{.Company}}</span></div><div class="icon">⌑</div><p class="eyebrow">PASSWORD PROTECTED</p><h1>{{.Title}}</h1><p class="summary">{{.Message}}</p>{{if .Error}}<p class="error">{{.Error}}</p>{{end}}<form method="post" action="/share/{{.Token}}/unlock"><label>Mật khẩu link<input name="password" type="password" maxlength="128" autocomplete="current-password" required autofocus></label><button class="button" type="submit">Mở nội dung</button></form><p class="meta">Link do {{.Creator}} chia sẻ. Không gửi mật khẩu cho người không liên quan.</p></main></body></html>`))

var fileTemplate = template.Must(template.New("file").Parse(`<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow,noarchive"><title>{{.Company}} · {{.Title}}</title><style>
:root{--accent:{{.Accent}};color-scheme:light dark}*{box-sizing:border-box}body{min-height:100vh;margin:0;padding:25px;color:#172033;background:#f4f7fb;font:14px Inter,system-ui,sans-serif}.page{width:min(900px,100%);margin:auto}.brand{display:flex;margin-bottom:22px;align-items:center;gap:11px;font-size:16px;font-weight:850}.brand img{width:38px;height:38px;object-fit:contain}.card{overflow:hidden;border:1px solid #dfe7f2;border-radius:23px;background:#fff;box-shadow:0 24px 70px #1d31551a}.hero{padding:34px 36px;background:linear-gradient(135deg,#fbfcff,#f3f7ff);border-bottom:1px solid #e7edf6}.eyebrow{margin:0 0 8px;color:var(--accent);font-size:11px;font-weight:850;letter-spacing:.13em}.hero h1{margin:0;font-size:31px;overflow-wrap:anywhere}.hero p{margin:10px 0 0;color:#6f7d92;line-height:1.65}.scope{display:inline-flex;margin-top:15px;padding:7px 10px;border-radius:999px;color:var(--accent);background:#eaf0ff;font-size:11px;font-weight:800}.content{padding:30px 36px 34px}.meta{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));border:1px solid #e3eaf4;border-radius:15px;overflow:hidden}.meta div{padding:16px;border-right:1px solid #e8edf5}.meta div:nth-child(3n){border-right:0}.meta span{display:block;margin-bottom:6px;color:#8390a4;font-size:11px}.download{display:inline-flex;min-height:50px;margin-top:25px;padding:0 22px;align-items:center;border-radius:12px;color:#fff;background:var(--accent);font-weight:800;text-decoration:none}@media(prefers-color-scheme:dark){body{color:#edf3ff;background:#0b1220}.card{background:#111a2c;border-color:#283650}.hero{background:#141f35;border-color:#283650}.hero p{color:#a6b3c8}.content{background:#111a2c}.meta{border-color:#2a3852}.meta div{border-color:#263550}.scope{background:#1d315e}}@media(max-width:680px){body{padding:14px}.hero,.content{padding:25px 22px}.meta{grid-template-columns:1fr}.meta div{border-right:0;border-bottom:1px solid #e8edf5}.download{width:100%;justify-content:center}}</style></head><body><div class="page"><div class="brand"><img src="{{.LogoURL}}" alt=""><span>{{.Company}}</span></div><main class="card"><section class="hero"><p class="eyebrow">TỆP ĐƯỢC CHIA SẺ</p><h1>{{.Title}}</h1><p>{{.Message}}</p><span class="scope">{{.Scope}}</span></section><section class="content"><div class="meta"><div><span>Tên tệp</span><strong>{{.FileName}}</strong></div><div><span>Dung lượng</span><strong>{{.Size}}</strong></div><div><span>Số lượt tải</span><strong>{{.DownloadCount}}</strong></div><div><span>Người chia sẻ</span><strong>{{.Creator}}</strong></div><div><span>Ngày tạo link</span><strong>{{.CreatedAt}}</strong></div><div><span>Thời gian hết hạn</span><strong>{{.ExpiresAt}}</strong></div></div><a class="download" href="{{.DownloadURL}}">⇩ Tải tệp xuống</a></section></main></div></body></html>`))

var directoryTemplate = template.Must(template.New("directory").Parse(`<!doctype html><html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow,noarchive"><title>{{.Title}} · {{.Company}}</title><style>
:root{--accent:{{.Accent}};color-scheme:light dark}*{box-sizing:border-box}body{min-height:100vh;margin:0;padding:30px 18px;color:#172033;background:#f4f7fb;font:14px Inter,system-ui,sans-serif}.page{width:min(880px,100%);margin:auto}.brand{display:flex;margin-bottom:22px;align-items:center;gap:11px;font-size:16px;font-weight:850}.brand img{width:38px;height:38px;object-fit:contain}.card{overflow:hidden;border:1px solid #dfe7f2;border-radius:22px;background:#fff;box-shadow:0 20px 65px #1d31551d}.hero{padding:28px 31px;color:#fff;background:linear-gradient(135deg,var(--accent),#655adf)}.hero h1{margin:0 0 8px;font-size:28px}.hero p{margin:0;line-height:1.65}.content{padding:25px 31px 31px}.scope{margin:0 0 16px;color:#718096;font-size:12px}.items{overflow:hidden;border:1px solid #e2e9f3;border-radius:14px}.item{display:flex;padding:13px 15px;align-items:center;justify-content:space-between;gap:14px;border-top:1px solid #edf1f6;color:#315dc1;text-decoration:none}.item:first-child{border-top:0}.item.folder{font-weight:800}.item small{color:#8290a5}.empty{padding:24px;color:#7d899b;text-align:center}.upload{margin-top:21px;padding:18px;border:2px dashed #c7d4e5;border-radius:14px;background:#f8faff}.upload strong{display:block;margin-bottom:5px}.upload p{margin:0 0 13px;color:#718096;font-size:12px}.upload button{min-height:40px;padding:0 15px;border:0;border-radius:9px;color:#fff;background:var(--accent);font-weight:850}@media(prefers-color-scheme:dark){body{color:#edf3ff;background:#0b1220}.card{border-color:#2b3b54;background:#121d30}.content{background:#121d30}.scope,.upload p{color:#9cabc1}.items{border-color:#2b3b54}.item{border-color:#27364d;color:#91adff}.item small{color:#8c9bb1}.upload{border-color:#40536d;background:#101a2c}}@media(max-width:560px){body{padding:14px}.hero,.content{padding:23px 20px}.item{align-items:flex-start;flex-direction:column}.upload input,.upload button{display:block;width:100%}.upload button{margin-top:11px}}</style></head><body><div class="page"><div class="brand"><img src="{{.LogoURL}}" alt=""><span>{{.Company}}</span></div><main class="card"><header class="hero"><h1>{{.Title}}</h1><p>{{.Message}}</p></header><section class="content"><p class="scope">{{.Scope}} · {{.DownloadCount}} lượt tải · Hết hạn {{.ExpiresAt}}</p>{{if .CanBrowse}}<div class="items">{{if .ParentURL}}<a class="item folder" href="{{.ParentURL}}"><span>← Thư mục cha</span><small>Quay lại</small></a>{{end}}{{range .Items}}<a class="item {{if .Directory}}folder{{end}}" href="{{.Href}}"><span>{{if .Directory}}▰{{else}}▱{{end}} {{.Name}}</span><small>{{if .Directory}}Thư mục{{else}}Tải xuống{{end}}</small></a>{{else}}<div class="empty">Thư mục này đang trống.</div>{{end}}</div>{{end}}{{if .AllowUpload}}<form class="upload" method="post" enctype="multipart/form-data" action="/share/{{.Token}}/upload"><strong>Upload vào thư mục chia sẻ</strong><p>Người nhận có thể gửi file ngược cho chủ sở hữu.</p><input type="hidden" name="path" value="{{.CurrentPath}}"><input type="file" name="files" multiple required><button type="submit">Tải file lên</button></form>{{end}}</section></main></div></body></html>`))

type unavailableData struct {
	Title, Summary, Icon, ItemName, EventLabel, EventTime string
}

type passwordData struct {
	Accent                                                  template.CSS
	Company, LogoURL, Title, Message, Token, Error, Creator string
}

type filePageData struct {
	Accent                                                                                              template.CSS
	Company, LogoURL, Title, Message, Scope, FileName, Size, Creator, CreatedAt, ExpiresAt, DownloadURL string
	DownloadCount                                                                                       int64
}

type directoryPageData struct {
	Accent                                                                            template.CSS
	Company, LogoURL, Title, Message, Scope, ExpiresAt, Token, CurrentPath, ParentURL string
	DownloadCount                                                                     int64
	CanBrowse, AllowUpload                                                            bool
	Items                                                                             []directoryItem
}

func writeUnavailablePage(w http.ResponseWriter, status string, share *Share) error {
	data := unavailableData{Title: "Liên kết không còn khả dụng", Summary: "Liên kết có thể đã bị xoá hoặc không còn tồn tại.", Icon: "!"}
	code := http.StatusNotFound
	switch status {
	case "revoked":
		data.Title, data.Summary, data.Icon, code = "Liên kết đã được thu hồi", "Chủ sở hữu đã ngừng chia sẻ nội dung này.", "×", http.StatusGone
	case "expired":
		data.Title, data.Summary, data.Icon, code = "Liên kết đã hết hạn", "Thời gian truy cập của liên kết này đã kết thúc.", "⌛", http.StatusGone
	case "invalid":
		data.Title, data.Summary = "Liên kết không hợp lệ", "Địa chỉ bạn mở không phải là một liên kết chia sẻ hợp lệ."
	}
	if share != nil {
		data.ItemName = filepath.Base(share.RelativePath)
		if status == "revoked" {
			data.EventLabel, data.EventTime = "Thời điểm thu hồi", share.RevokedAt
		} else {
			data.EventLabel, data.EventTime = "Thời gian hết hạn", share.ExpiresAt
		}
	}
	setSharePageHeaders(w, "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
	w.WriteHeader(code)
	return unavailableTemplate.Execute(w, data)
}

func writePasswordPage(w http.ResponseWriter, status int, token string, share Share, optionsAccent, company, logo, title, message, errorMessage string) error {
	if company == "" {
		company = "Server Manager Private Drive"
	}
	if logo == "" {
		logo = "/assets/symbol/favicon.svg"
	}
	if title == "" {
		title = "Nội dung được bảo vệ"
	}
	if message == "" {
		message = "Nhập mật khẩu do người chia sẻ cung cấp để tiếp tục."
	}
	creator := share.CreatedByName
	if creator == "" {
		creator = company
	}
	setSharePageHeaders(w, "default-src 'none'; img-src 'self' data: https:; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'")
	w.WriteHeader(status)
	return passwordTemplate.Execute(w, passwordData{
		Accent: safeAccent(optionsAccent), Company: company, LogoURL: logo, Title: title,
		Message: message, Token: token, Error: errorMessage, Creator: creator,
	})
}

func writeFilePage(w http.ResponseWriter, token string, share Share, optionsAccent, company, logo, title, message, fileName string, size int64) error {
	if company == "" {
		company = "Server Manager"
	}
	if logo == "" {
		logo = "/assets/symbol/favicon.svg"
	}
	if title == "" {
		title = fileName
	}
	scope := "Bất kỳ ai có link"
	if share.AccessScope != "public" {
		scope = "Chỉ tài khoản được chỉ định"
	}
	if message == "" {
		message = "Nội dung này được chia sẻ qua Private Drive."
	}
	creator := share.CreatedByName
	if creator == "" {
		creator = "Server Manager"
	}
	setSharePageHeaders(w, "default-src 'none'; img-src 'self' data: https:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
	w.WriteHeader(http.StatusOK)
	return fileTemplate.Execute(w, filePageData{
		Accent: safeAccent(optionsAccent), Company: company, LogoURL: logo, Title: title, Message: message,
		Scope: scope, FileName: fileName, Size: humanBytes(size), DownloadCount: share.DownloadCount,
		Creator: creator, CreatedAt: share.CreatedAt, ExpiresAt: share.ExpiresAt,
		DownloadURL: "/share/" + token + "/download",
	})
}

func writeDirectoryPage(w http.ResponseWriter, token string, share Share, accent, company, logo, title, message string, items []directoryItem, currentPath string, canBrowse, allowUpload bool) error {
	if company == "" {
		company = "Server Manager Private Drive"
	}
	if logo == "" {
		logo = "/assets/symbol/favicon.svg"
	}
	if title == "" {
		title = "Thư mục được chia sẻ"
	}
	if message == "" {
		message = "Duyệt và tải nội dung được chủ sở hữu chia sẻ."
	}
	scope := "Link công khai"
	if share.AccessScope != "public" {
		scope = "Chỉ tài khoản được chỉ định"
	}
	parentURL := ""
	if currentPath != "" {
		parent := filepath.ToSlash(filepath.Dir(filepath.FromSlash(currentPath)))
		if parent == "." {
			parent = ""
		}
		parentURL = "/share/" + token
		if parent != "" {
			parentURL += "?path=" + queryEscape(parent)
		}
	}
	setSharePageHeaders(w, "default-src 'none'; img-src 'self' data: https:; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'")
	w.WriteHeader(http.StatusOK)
	return directoryTemplate.Execute(w, directoryPageData{
		Accent: safeAccent(accent), Company: company, LogoURL: logo, Title: title, Message: message,
		Scope: scope, ExpiresAt: share.ExpiresAt, Token: token, CurrentPath: currentPath,
		ParentURL: parentURL, DownloadCount: share.DownloadCount, CanBrowse: canBrowse,
		AllowUpload: allowUpload, Items: items,
	})
}

func setSharePageHeaders(w http.ResponseWriter, csp string) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("Content-Security-Policy", csp)
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("X-Frame-Options", "DENY")
}

func safeAccent(value string) template.CSS {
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

func humanBytes(size int64) string {
	if size < 0 {
		size = 0
	}
	units := []string{"B", "KB", "MB", "GB", "TB"}
	value := float64(size)
	unit := 0
	for value >= 1024 && unit < len(units)-1 {
		value /= 1024
		unit++
	}
	if unit == 0 {
		return fmt.Sprintf("%d %s", size, units[unit])
	}
	if value >= 10 {
		return fmt.Sprintf("%.1f %s", value, units[unit])
	}
	return fmt.Sprintf("%.2f %s", value, units[unit])
}

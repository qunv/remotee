package staticweb

import (
	"fmt"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

var safeSymbol = regexp.MustCompile(`^[A-Za-z0-9_.-]+$`)

func Register(mux *http.ServeMux, root string) error {
	index, err := os.ReadFile(filepath.Join(root, "index.html"))
	if err != nil {
		return err
	}
	login, err := os.ReadFile(filepath.Join(root, "login.html"))
	if err != nil {
		return err
	}
	notFound, _ := os.ReadFile(filepath.Join(root, "404.html"))
	pages := []string{"/", "/dashboard", "/containers", "/files", "/chat", "/members", "/users", "/activity", "/profile", "/settings", "/security"}
	for _, p := range pages {
		page := p
		mux.HandleFunc("GET "+page, func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.Header().Set("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
			_, _ = w.Write(index)
		})
	}
	mux.HandleFunc("GET /login", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
		_, _ = w.Write(login)
	})
	assets := map[string]string{"/assets/favicon.svg": "symbol/favicon.svg", "/assets/login.css": "login.css", "/assets/styles.css": "styles.css", "/assets/tokens.css": "tokens.css", "/assets/shell.css": "shell.css", "/assets/dashboard.css": "dashboard.css", "/assets/docker-operations.css": "docker-operations.css", "/assets/security-access.css": "security-access.css", "/assets/activity-storage.css": "activity-storage.css", "/assets/quality.css": "quality.css", "/assets/motion.css": "motion.css", "/assets/private-drive.css": "private-drive.css", "/assets/i18n-catalog.js": "i18n-catalog.js", "/assets/i18n.js": "i18n.js", "/assets/login.js": "login.js", "/assets/ui-feedback.js": "ui-feedback.js", "/assets/app.js": "app.js", "/assets/security-center.js": "security-center.js", "/assets/audit-workspace.js": "audit-workspace.js", "/assets/private-drive.js": "private-drive.js", "/assets/chat.js": "chat.js", "/assets/command-palette.js": "command-palette.js"}
	for route, name := range assets {
		file := filepath.Join(root, name)
		mux.HandleFunc("GET "+route, func(w http.ResponseWriter, r *http.Request) { serve(w, r, file) })
	}
	screens := []string{"dashboard", "containers", "users", "activity", "profile", "files", "chat", "members", "settings", "security"}
	for _, name := range screens {
		file := filepath.Join(root, "screens", name+".html")
		route := "/assets/screens/" + name + ".html"
		mux.HandleFunc("GET "+route, func(w http.ResponseWriter, r *http.Request) { serve(w, r, file) })
	}
	mux.HandleFunc("GET /assets/symbol/{name}", func(w http.ResponseWriter, r *http.Request) {
		name := r.PathValue("name")
		if !safeSymbol.MatchString(name) || strings.Contains(name, "..") {
			http.NotFound(w, r)
			return
		}
		serve(w, r, filepath.Join(root, "symbol", name))
	})
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Cache-Control", "no-store")
		w.WriteHeader(http.StatusNotFound)
		_, _ = w.Write(notFound)
	})
	return nil
}
func serve(w http.ResponseWriter, r *http.Request, file string) {
	info, err := os.Stat(file)
	if err != nil || !info.Mode().IsRegular() {
		http.NotFound(w, r)
		return
	}
	kind := mime.TypeByExtension(filepath.Ext(file))
	if kind == "" {
		kind = "application/octet-stream"
	}
	w.Header().Set("Content-Type", kind)
	if strings.HasSuffix(file, "i18n.js") {
		w.Header().Set("Cache-Control", "public, max-age=300")
	} else {
		w.Header().Set("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
	}
	http.ServeFile(w, r, file)
}
func Debug(root string) string { return fmt.Sprintf("static root %s", root) }

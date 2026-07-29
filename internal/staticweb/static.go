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

var immutableAsset = regexp.MustCompile(`-[A-Za-z0-9_-]{8,}\.(?:css|js|map)$`)

func Register(mux *http.ServeMux, root string) error {
	index, err := os.ReadFile(filepath.Join(root, "index.html"))
	if err != nil {
		return err
	}
	notFound, _ := os.ReadFile(filepath.Join(root, "404.html"))
	pages := []string{"/", "/login", "/dashboard", "/containers", "/files", "/chat", "/members", "/users", "/activity", "/profile", "/settings", "/security"}
	for _, route := range pages {
		mux.HandleFunc("GET "+route, func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.Header().Set("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
			_, _ = w.Write(index)
		})
	}

	assetsRoot := filepath.Join(root, "assets")
	mux.HandleFunc("GET /assets/", func(w http.ResponseWriter, r *http.Request) {
		relative := strings.TrimPrefix(r.URL.Path, "/assets/")
		clean := filepath.Clean(filepath.FromSlash(relative))
		if relative == "" || clean == "." || filepath.IsAbs(clean) || clean == ".." || strings.HasPrefix(clean, ".."+string(filepath.Separator)) {
			http.NotFound(w, r)
			return
		}
		file := filepath.Join(assetsRoot, clean)
		resolved, err := filepath.Rel(assetsRoot, file)
		if err != nil || resolved == ".." || strings.HasPrefix(resolved, ".."+string(filepath.Separator)) {
			http.NotFound(w, r)
			return
		}
		serve(w, r, file)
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
	if immutableAsset.MatchString(filepath.Base(file)) {
		w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
	} else {
		w.Header().Set("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
	}
	http.ServeFile(w, r, file)
}

func Debug(root string) string { return fmt.Sprintf("static root %s", root) }

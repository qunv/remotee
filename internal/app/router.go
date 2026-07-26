package app

import (
	"net/http"
	"strings"
)

func newRouter(native *http.ServeMux, static http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if _, pattern := native.Handler(r); pattern != "" || isNativeSurface(r.URL.Path) {
			// Route through ServeHTTP so wildcard PathValue fields and native
			// method-not-allowed handling are installed by ServeMux itself.
			native.ServeHTTP(w, r)
			return
		}
		static.ServeHTTP(w, r)
	})
}

func isNativeSurface(path string) bool {
	return path == "/healthz" || path == "/readyz" || path == "/metrics" ||
		strings.HasPrefix(path, "/api/") || strings.HasPrefix(path, "/share/") ||
		strings.HasPrefix(path, "/request/")
}

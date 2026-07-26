package privatedrive

import (
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"github.com/qunv/server-manager/remotee/internal/platform/httpx"
)

type directoryItem struct {
	Name string `json:"name"`
	Path string `json:"path"`
}

func (s *Service) directories(w http.ResponseWriter, r *http.Request) error {
	requestedPath := r.URL.Query().Get("path")
	directory, err := s.store.resolvePath(requestedPath, true)
	if err != nil {
		return httpx.BadRequest("Thư mục không hợp lệ.")
	}
	info, err := os.Lstat(directory.Absolute)
	if err != nil || info.Mode()&os.ModeSymlink != 0 || !info.IsDir() {
		return httpx.BadRequest("Thư mục không hợp lệ.")
	}
	entries, err := os.ReadDir(directory.Absolute)
	if err != nil {
		return httpx.ServiceUnavailable("Không thể đọc danh sách thư mục.", err)
	}
	items := make([]directoryItem, 0, len(entries))
	for _, entry := range entries {
		name := entry.Name()
		if !validPathName(name) || name == storageName || name == chatStorageName {
			continue
		}
		entryInfo, err := os.Lstat(filepath.Join(directory.Absolute, name))
		if err != nil || entryInfo.Mode()&os.ModeSymlink != 0 || !entryInfo.IsDir() {
			continue
		}
		child := filepath.ToSlash(filepath.Join(requestedPath, name))
		if child == "." {
			child = ""
		}
		items = append(items, directoryItem{Name: name, Path: child})
	}
	sort.Slice(items, func(i, j int) bool {
		return strings.ToLower(items[i].Name) < strings.ToLower(items[j].Name)
	})
	parent := filepath.ToSlash(filepath.Dir(filepath.FromSlash(requestedPath)))
	if parent == "." {
		parent = ""
	}
	return httpx.OK(w, map[string]any{"path": requestedPath, "parentPath": parent, "items": items})
}

package files

import (
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"strings"

	"github.com/qunv/server-manager/remotee/internal/platform/httpx"
)

func (s *Service) media(w http.ResponseWriter, r *http.Request) error {
	volume, err := s.volumes.find(requestedVolumeID(r))
	if err != nil {
		return err
	}
	target, err := resolveManagedPath(volume, r.URL.Query().Get("path"), false)
	if err != nil {
		return httpx.BadRequest(err.Error())
	}
	info, err := os.Lstat(target.Absolute)
	if err != nil || info.Mode()&os.ModeSymlink != 0 || !info.Mode().IsRegular() {
		return httpx.BadRequest("Chỉ có thể xem trước tệp media thông thường.")
	}
	mimeType, ok := mediaMimeType(target.Absolute)
	if !ok {
		return &httpx.Error{Status: http.StatusUnsupportedMediaType, Message: "Định dạng tệp này không hỗ trợ xem trước trực tiếp."}
	}
	return serveManagedFile(w, r, target.Absolute, filepath.Base(target.Absolute), mimeType, false)
}

func (s *Service) download(w http.ResponseWriter, r *http.Request) error {
	volume, err := s.volumes.find(requestedVolumeID(r))
	if err != nil {
		return err
	}
	target, err := resolveManagedPath(volume, r.URL.Query().Get("path"), false)
	if err != nil {
		return httpx.BadRequest(err.Error())
	}
	info, err := os.Lstat(target.Absolute)
	if err != nil || info.Mode()&os.ModeSymlink != 0 || !info.Mode().IsRegular() {
		return httpx.BadRequest("Chỉ có thể tải tệp thông thường.")
	}
	return serveManagedFile(w, r, target.Absolute, filepath.Base(target.Absolute), "application/octet-stream", true)
}

func serveManagedFile(w http.ResponseWriter, r *http.Request, path, name, mimeType string, download bool) error {
	file, err := os.Open(path)
	if err != nil {
		return httpx.NotFound("Không tìm thấy tệp.")
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil || !info.Mode().IsRegular() {
		return httpx.NotFound("Không tìm thấy tệp.")
	}
	w.Header().Set("Content-Type", mimeType)
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	if download {
		w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": safeDownloadName(name)}))
	} else if mimeType == "image/svg+xml" {
		w.Header().Set("Content-Security-Policy", "sandbox; default-src 'none'; style-src 'unsafe-inline'")
	} else {
		w.Header().Set("Content-Security-Policy", "default-src 'none'; media-src 'self'")
	}
	http.ServeContent(w, r, name, info.ModTime(), file)
	return nil
}

func safeDownloadName(name string) string {
	var output strings.Builder
	for _, character := range name {
		if character < 32 || character == 127 || character == '"' || character == '\\' {
			output.WriteRune('_')
		} else {
			output.WriteRune(character)
		}
	}
	if output.Len() == 0 {
		return "download"
	}
	return output.String()
}

func mediaMimeType(path string) (string, bool) {
	switch strings.ToLower(strings.TrimPrefix(filepath.Ext(path), ".")) {
	case "png":
		return "image/png", true
	case "jpg", "jpeg":
		return "image/jpeg", true
	case "gif":
		return "image/gif", true
	case "webp":
		return "image/webp", true
	case "bmp":
		return "image/bmp", true
	case "avif":
		return "image/avif", true
	case "svg":
		return "image/svg+xml", true
	case "ico":
		return "image/x-icon", true
	case "tif", "tiff":
		return "image/tiff", true
	case "mp4", "m4v":
		return "video/mp4", true
	case "webm":
		return "video/webm", true
	case "ogv", "ogg":
		return "video/ogg", true
	case "mov":
		return "video/quicktime", true
	case "mkv":
		return "video/x-matroska", true
	case "avi":
		return "video/x-msvideo", true
	case "mpg", "mpeg":
		return "video/mpeg", true
	case "mp3":
		return "audio/mpeg", true
	case "wav":
		return "audio/wav", true
	case "flac":
		return "audio/flac", true
	case "m4a":
		return "audio/mp4", true
	case "aac":
		return "audio/aac", true
	case "pdf":
		return "application/pdf", true
	default:
		return "", false
	}
}

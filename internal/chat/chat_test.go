package chat

import (
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"
)

func TestTypingStoreSortsFiltersAndExpires(t *testing.T) {
	store := newTypingStore()
	store.update(10, 2, "Zulu", true)
	store.update(10, 3, "Alpha", true)
	store.update(10, 1, "Viewer", true)
	users := store.users(10, 1)
	want := []typingUser{{ID: 3, DisplayName: "Alpha"}, {ID: 2, DisplayName: "Zulu"}}
	if !reflect.DeepEqual(users, want) {
		t.Fatalf("typing users = %+v, want %+v", users, want)
	}
	store.update(10, 2, "Zulu", false)
	if got := store.users(10, 1); !reflect.DeepEqual(got, []typingUser{{ID: 3, DisplayName: "Alpha"}}) {
		t.Fatalf("typing users after stop = %+v", got)
	}
	store.mu.Lock()
	entry := store.byConversation[10][3]
	entry.expiresAt = time.Now().Add(-time.Second)
	store.byConversation[10][3] = entry
	store.mu.Unlock()
	if got := store.users(10, 1); len(got) != 0 {
		t.Fatalf("expired typing users = %+v", got)
	}
}

func TestSambaAttachmentsAreConfinedAndTyped(t *testing.T) {
	root := t.TempDir()
	if err := os.MkdirAll(filepath.Join(root, "docs"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "docs", "report.pdf"), []byte("pdf"), 0o600); err != nil {
		t.Fatal(err)
	}
	service, err := New(nil, root, 1<<20)
	if err != nil {
		t.Fatal(err)
	}
	attachments, err := service.sambaAttachments([]string{"docs/report.pdf"})
	if err != nil {
		t.Fatal(err)
	}
	if len(attachments) != 1 || attachments[0].StoragePath != "docs/report.pdf" || attachments[0].MimeType != "application/pdf" || attachments[0].FileSize != 3 {
		t.Fatalf("unexpected attachment: %+v", attachments)
	}
}

func TestSambaAttachmentsRejectInternalStorageTraversalAndSymlink(t *testing.T) {
	root := t.TempDir()
	outside := t.TempDir()
	if err := os.MkdirAll(filepath.Join(root, ".remotee-chat"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, ".remotee-chat", "secret.txt"), []byte("secret"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(outside, "outside.txt"), []byte("outside"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(filepath.Join(outside, "outside.txt"), filepath.Join(root, "link.txt")); err != nil {
		t.Skipf("symlink unavailable: %v", err)
	}
	service, err := New(nil, root, 1<<20)
	if err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{".remotee-chat/secret.txt", "../outside.txt", "/etc/passwd", "link.txt"} {
		if _, err := service.sambaAttachments([]string{path}); err == nil {
			t.Fatalf("sambaAttachments(%q) unexpectedly succeeded", path)
		}
	}
}

func TestMimeTypeForName(t *testing.T) {
	cases := map[string]string{
		"photo.JPG":   "image/jpeg",
		"movie.mkv":   "video/x-matroska",
		"data.json":   "application/json",
		"unknown.bin": "application/octet-stream",
	}
	for name, want := range cases {
		if got := mimeTypeForName(name); got != want {
			t.Fatalf("mimeTypeForName(%q) = %q, want %q", name, got, want)
		}
	}
}

func TestPositivePathID(t *testing.T) {
	request := httptest.NewRequest("GET", "/", nil)
	request.SetPathValue("id", "42")
	if got, err := positivePathID(request); err != nil || got != 42 {
		t.Fatalf("positivePathID = %d, %v", got, err)
	}
	request.SetPathValue("id", "42junk")
	if _, err := positivePathID(request); err == nil {
		t.Fatal("expected invalid ID")
	}
}

func TestValidUploadName(t *testing.T) {
	for _, name := range []string{"report.pdf", "ảnh đẹp.png", "file with spaces.txt"} {
		if !validUploadName(name) {
			t.Fatalf("validUploadName(%q) = false", name)
		}
	}
	for _, name := range []string{"", ".", "..", "../secret", `folder\\file`, "bad\x00name", "bad\nname"} {
		if validUploadName(name) {
			t.Fatalf("validUploadName(%q) = true", name)
		}
	}
}

func TestResolveAttachmentPathEnforcesSourcePolicy(t *testing.T) {
	root := t.TempDir()
	if err := os.MkdirAll(filepath.Join(root, chatStorageDirectory, "1"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(root, "docs"), 0o755); err != nil {
		t.Fatal(err)
	}
	internal := filepath.Join(root, chatStorageDirectory, "1", "stored")
	samba := filepath.Join(root, "docs", "report.pdf")
	if err := os.WriteFile(internal, []byte("upload"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(samba, []byte("samba"), 0o600); err != nil {
		t.Fatal(err)
	}
	service, err := New(nil, root, 1<<20)
	if err != nil {
		t.Fatal(err)
	}
	if got, err := service.resolveAttachmentPath("upload", ".remotee-chat/1/stored"); err != nil || got != ".remotee-chat/1/stored" {
		t.Fatalf("upload path = %q, %v (absolute fixture %q)", got, err, internal)
	}
	legacyDirectory := filepath.Join(root, legacyChatStorageDirectory, "1")
	if err := os.MkdirAll(legacyDirectory, 0o755); err != nil {
		t.Fatal(err)
	}
	legacyPath := filepath.Join(legacyDirectory, "stored")
	if err := os.WriteFile(legacyPath, []byte("legacy upload"), 0o600); err != nil {
		t.Fatal(err)
	}
	if got, err := service.resolveAttachmentPath("upload", ".server-manager-chat/1/stored"); err != nil || got != ".server-manager-chat/1/stored" {
		t.Fatalf("legacy upload path = %q, %v", got, err)
	}
	if got, err := service.resolveAttachmentPath("samba", "docs/report.pdf"); err != nil || got != "docs/report.pdf" {
		t.Fatalf("samba path = %q, %v (absolute fixture %q)", got, err, samba)
	}
	for _, item := range []struct{ source, path string }{
		{"upload", "docs/report.pdf"},
		{"samba", ".remotee-chat/1/stored"},
		{"unknown", "docs/report.pdf"},
		{"upload", "../stored"},
	} {
		if _, err := service.resolveAttachmentPath(item.source, item.path); err == nil {
			t.Fatalf("resolveAttachmentPath(%q,%q) unexpectedly succeeded", item.source, item.path)
		}
	}
	if err := os.Symlink(samba, filepath.Join(root, "docs", "link.pdf")); err == nil {
		if _, err := service.resolveAttachmentPath("samba", "docs/link.pdf"); err == nil {
			t.Fatal("symlinked attachment unexpectedly resolved")
		}
	}
}

func TestServeAttachmentFileSupportsRangeAndDownload(t *testing.T) {
	path := filepath.Join(t.TempDir(), "video.bin")
	if err := os.WriteFile(path, []byte("0123456789"), 0o600); err != nil {
		t.Fatal(err)
	}

	rangeRequest := httptest.NewRequest(http.MethodGet, "/api/chat/attachments/1", nil)
	rangeRequest.Header.Set("Range", "bytes=2-5")
	rangeFile, err := os.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer rangeFile.Close()
	rangeResponse := httptest.NewRecorder()
	if err := serveAttachmentFile(rangeResponse, rangeRequest, rangeFile, "video.bin", "application/octet-stream"); err != nil {
		t.Fatal(err)
	}
	result := rangeResponse.Result()
	body, err := io.ReadAll(result.Body)
	if err != nil {
		t.Fatal(err)
	}
	if result.StatusCode != http.StatusPartialContent || string(body) != "2345" || result.Header.Get("Content-Range") != "bytes 2-5/10" {
		t.Fatalf("range response status=%d body=%q headers=%v", result.StatusCode, body, result.Header)
	}
	if result.Header.Get("Cache-Control") != "private, no-store" || result.Header.Get("Content-Security-Policy") == "" {
		t.Fatalf("missing streaming security headers: %v", result.Header)
	}

	downloadFile, err := os.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer downloadFile.Close()
	downloadRequest := httptest.NewRequest(http.MethodGet, "/api/chat/attachments/1?download=1", nil)
	downloadResponse := httptest.NewRecorder()
	if err := serveAttachmentFile(downloadResponse, downloadRequest, downloadFile, "báo cáo.pdf", "application/pdf"); err != nil {
		t.Fatal(err)
	}
	disposition := downloadResponse.Header().Get("Content-Disposition")
	if !strings.HasPrefix(disposition, "attachment;") || !strings.Contains(disposition, "filename") {
		t.Fatalf("unexpected Content-Disposition: %q", disposition)
	}
	if downloadResponse.Header().Get("Content-Type") != "application/pdf" {
		t.Fatalf("unexpected content type: %q", downloadResponse.Header().Get("Content-Type"))
	}
}

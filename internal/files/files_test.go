package files

import (
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/qunv/server-manager/remotee/internal/platform/filesystem"
)

func TestRemovableVolumeIDMatchesLegacy(t *testing.T) {
	const expected = "server-c5dc5036c3787914"
	if got := removableVolumeID("/host/media/usb"); got != expected {
		t.Fatalf("removableVolumeID = %q, want %q", got, expected)
	}
}

func TestDecodeMountInfoPath(t *testing.T) {
	if got := decodeMountInfoPath(`/host/media/My\040Disk`); got != "/host/media/My Disk" {
		t.Fatalf("decoded mount path = %q", got)
	}
	if got := decodeMountInfoPath(`/host/media/a\134b`); got != `/host/media/a\b` {
		t.Fatalf("decoded backslash path = %q", got)
	}
}

func TestVolumeManagerDiscoversAllowedMounts(t *testing.T) {
	base := t.TempDir()
	samba := filepath.Join(base, "workspace")
	removableRoot := filepath.Join(base, "media")
	usb := filepath.Join(removableRoot, "USB Disk")
	for _, directory := range []string{samba, usb} {
		if err := os.MkdirAll(directory, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	mountInfo := filepath.Join(base, "mountinfo")
	contents := strings.Join([]string{
		`1 0 0:1 / / rw - ext4 /dev/root rw`,
		`2 1 8:1 / ` + strings.ReplaceAll(usb, " ", `\040`) + ` rw - vfat /dev/sda1 rw`,
		`3 1 8:2 / ` + filepath.Join(base, "not-allowed") + ` rw - ext4 /dev/sdb1 rw`,
	}, "\n")
	if err := os.WriteFile(mountInfo, []byte(contents), 0o600); err != nil {
		t.Fatal(err)
	}
	manager := newVolumeManager(samba, []string{removableRoot})
	manager.mountInfoPath = mountInfo
	volumes, err := manager.list()
	if err != nil {
		t.Fatal(err)
	}
	if len(volumes) != 2 {
		t.Fatalf("volumes = %+v, want samba and USB", volumes)
	}
	if volumes[0].ID != "samba" || volumes[0].Kind != "samba" || volumes[0].Label != "Samba Workspace" {
		t.Fatalf("unexpected Samba volume: %+v", volumes[0])
	}
	if volumes[1].RootPath != usb || volumes[1].Kind != "server-usb" || volumes[1].Label != "USB Disk" || !volumes[1].Removable {
		t.Fatalf("unexpected removable volume: %+v", volumes[1])
	}
}

func testVolume(t *testing.T) managedVolume {
	t.Helper()
	path := t.TempDir()
	root, err := filesystem.OpenRoot(path)
	if err != nil {
		t.Fatal(err)
	}
	return managedVolume{ID: "samba", Label: "Samba Workspace", Kind: "samba", Root: root, RootPath: path, Writable: true}
}

func TestResolveManagedPathMatchesSafetyPolicy(t *testing.T) {
	volume := testVolume(t)
	if err := os.MkdirAll(filepath.Join(volume.RootPath, "docs"), 0o755); err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(volume.RootPath, "docs", "report.txt")
	if err := os.WriteFile(file, []byte("report"), 0o600); err != nil {
		t.Fatal(err)
	}
	resolved, err := resolveManagedPath(volume, "docs/report.txt", false)
	if err != nil || resolved.Absolute != file || resolved.Relative != "docs/report.txt" {
		t.Fatalf("resolved path = %+v, %v", resolved, err)
	}
	root, err := resolveManagedPath(volume, "", true)
	if err != nil || root.Absolute != volume.RootPath || root.Relative != "" {
		t.Fatalf("root resolution = %+v, %v", root, err)
	}
	for _, path := range []string{"", "/etc/passwd", "../secret", ".server-manager-chat/file", ".private-drive/file", `docs\report.txt`} {
		allowRoot := path != ""
		if _, err := resolveManagedPath(volume, path, allowRoot); err == nil {
			t.Fatalf("resolveManagedPath(%q) unexpectedly succeeded", path)
		}
	}
	outside := t.TempDir()
	if err := os.WriteFile(filepath.Join(outside, "secret.txt"), []byte("secret"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(filepath.Join(outside, "secret.txt"), filepath.Join(volume.RootPath, "link.txt")); err == nil {
		if _, err := resolveManagedPath(volume, "link.txt", false); err == nil {
			t.Fatal("symlink unexpectedly resolved")
		}
	}
}

func TestListDirectoryFiltersAndSorts(t *testing.T) {
	volume := testVolume(t)
	for _, directory := range []string{"zDir", "ADir", reservedChatStorage, reservedDriveStorage} {
		if err := os.Mkdir(filepath.Join(volume.RootPath, directory), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	for name, data := range map[string]string{"b.txt": "bb", "A.txt": "a"} {
		if err := os.WriteFile(filepath.Join(volume.RootPath, name), []byte(data), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.Symlink(filepath.Join(volume.RootPath, "A.txt"), filepath.Join(volume.RootPath, "link.txt")); err != nil {
		t.Skipf("symlink unavailable: %v", err)
	}
	items, err := listDirectory(resolvedPath{Absolute: volume.RootPath})
	if err != nil {
		t.Fatal(err)
	}
	got := make([]string, len(items))
	for index, item := range items {
		got[index] = item.Name
	}
	want := []string{"ADir", "zDir", "A.txt", "b.txt"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("listing order/filter = %v, want %v", got, want)
	}
	if !items[0].Directory || items[2].Directory || items[2].Size != 1 {
		t.Fatalf("unexpected item metadata: %+v", items)
	}
}

func TestDirectoryStatistics(t *testing.T) {
	root := t.TempDir()
	if err := os.MkdirAll(filepath.Join(root, "one", "two"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "a"), []byte("12"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "one", "b"), []byte("345"), 0o600); err != nil {
		t.Fatal(err)
	}
	stats := calculateDirectoryStats(t.Context(), root)
	if !stats.Complete || stats.FileCount != 2 || stats.DirectoryCount != 2 || stats.TotalBytes != 5 {
		t.Fatalf("directory stats = %+v", stats)
	}
}

func TestMediaMimeType(t *testing.T) {
	for name, want := range map[string]string{
		"photo.JPEG": "image/jpeg",
		"movie.mkv":  "video/x-matroska",
		"sound.flac": "audio/flac",
		"paper.pdf":  "application/pdf",
	} {
		got, ok := mediaMimeType(name)
		if !ok || got != want {
			t.Fatalf("mediaMimeType(%q) = %q, %v; want %q", name, got, ok, want)
		}
	}
	if _, ok := mediaMimeType("script.js"); ok {
		t.Fatal("unsupported media type was accepted")
	}
}

func TestServeManagedFileRangeAndDownload(t *testing.T) {
	path := filepath.Join(t.TempDir(), "video.bin")
	if err := os.WriteFile(path, []byte("0123456789"), 0o600); err != nil {
		t.Fatal(err)
	}
	rangeRequest := httptest.NewRequest(http.MethodGet, "/api/files/media", nil)
	rangeRequest.Header.Set("Range", "bytes=3-6")
	rangeFile, err := os.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer rangeFile.Close()
	rangeInfo, err := rangeFile.Stat()
	if err != nil {
		t.Fatal(err)
	}
	rangeResponse := httptest.NewRecorder()
	if err := serveManagedFile(rangeResponse, rangeRequest, rangeFile, rangeInfo, "video.bin", "video/mp4", false); err != nil {
		t.Fatal(err)
	}
	result := rangeResponse.Result()
	body, err := io.ReadAll(result.Body)
	if err != nil {
		t.Fatal(err)
	}
	if result.StatusCode != http.StatusPartialContent || string(body) != "3456" || result.Header.Get("Content-Range") != "bytes 3-6/10" {
		t.Fatalf("range response status=%d body=%q headers=%v", result.StatusCode, body, result.Header)
	}
	if result.Header.Get("Content-Security-Policy") == "" || result.Header.Get("Cache-Control") != "private, no-store" {
		t.Fatalf("missing media security headers: %v", result.Header)
	}

	downloadFile, err := os.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer downloadFile.Close()
	downloadInfo, err := downloadFile.Stat()
	if err != nil {
		t.Fatal(err)
	}
	downloadRequest := httptest.NewRequest(http.MethodGet, "/api/files/download", nil)
	downloadResponse := httptest.NewRecorder()
	if err := serveManagedFile(downloadResponse, downloadRequest, downloadFile, downloadInfo, `report "final".bin`, "application/octet-stream", true); err != nil {
		t.Fatal(err)
	}
	if disposition := downloadResponse.Header().Get("Content-Disposition"); !strings.HasPrefix(disposition, "attachment;") || !strings.Contains(disposition, "filename") {
		t.Fatalf("unexpected Content-Disposition: %q", disposition)
	}
}

func TestResolveManagedPathReturnsOutsideRootForSymlink(t *testing.T) {
	volume := testVolume(t)
	outside := t.TempDir()
	if err := os.Symlink(outside, filepath.Join(volume.RootPath, "escape")); err != nil {
		t.Skipf("symlink unavailable: %v", err)
	}
	_, err := volume.Root.ResolveNoSymlinks("escape")
	if !errors.Is(err, filesystem.ErrOutsideRoot) {
		t.Fatalf("underlying root error = %v", err)
	}
}

func TestLegacyFileRevisionMatchesLibstdcxxEpoch(t *testing.T) {
	path := filepath.Join(t.TempDir(), "video.mp4")
	if err := os.WriteFile(path, []byte("video"), 0o600); err != nil {
		t.Fatal(err)
	}
	fixed := time.Unix(1700000000, 123456789)
	if err := os.Chtimes(path, fixed, fixed); err != nil {
		t.Fatal(err)
	}
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	revision, err := legacyFileRevision(path, info)
	if err != nil {
		t.Fatal(err)
	}
	const expectedCount int64 = -4737663999876543211
	if suffix := fmt.Sprintf(":5:%d", expectedCount); !strings.HasSuffix(revision, suffix) {
		t.Fatalf("revision = %q, want suffix %q", revision, suffix)
	}
}

func TestNormalizedVideoProgress(t *testing.T) {
	for _, test := range []struct {
		position, duration         float64
		wantPosition, wantDuration float64
		completed                  bool
	}{
		{position: 50, duration: 100, wantPosition: 50, wantDuration: 100, completed: false},
		{position: 96, duration: 100, wantPosition: 96, wantDuration: 100, completed: true},
		{position: 120, duration: 100, wantPosition: 100, wantDuration: 100, completed: true},
		{position: 12, duration: 0, wantPosition: 12, wantDuration: 0, completed: false},
	} {
		position, duration, completed := normalizedVideoProgress(test.position, test.duration)
		if position != test.wantPosition || duration != test.wantDuration || completed != test.completed {
			t.Fatalf("normalizedVideoProgress(%v,%v) = %v,%v,%v; want %v,%v,%v",
				test.position, test.duration, position, duration, completed,
				test.wantPosition, test.wantDuration, test.completed)
		}
	}
}

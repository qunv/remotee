package files

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/qunv/server-manager/remotee/internal/access"
)

func waitArchive(t *testing.T, job *archiveJob) archiveSnapshot {
	t.Helper()
	select {
	case <-job.done:
	case <-time.After(10 * time.Second):
		t.Fatal("archive job did not finish")
	}
	return job.snapshot()
}

func zipContents(t *testing.T, path string) map[string]string {
	t.Helper()
	reader, err := zip.OpenReader(path)
	if err != nil {
		t.Fatal(err)
	}
	defer reader.Close()
	items := make(map[string]string, len(reader.File))
	for _, item := range reader.File {
		if item.FileInfo().IsDir() {
			items[item.Name] = "<dir>"
			continue
		}
		file, err := item.Open()
		if err != nil {
			t.Fatal(err)
		}
		var output bytes.Buffer
		if _, err := output.ReadFrom(file); err != nil {
			_ = file.Close()
			t.Fatal(err)
		}
		if err := file.Close(); err != nil {
			t.Fatal(err)
		}
		items[item.Name] = output.String()
	}
	return items
}

func TestArchiveManagerCreatesSafeZIP(t *testing.T) {
	root := filepath.Join(t.TempDir(), "project")
	if err := os.MkdirAll(filepath.Join(root, "nested"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "a.txt"), []byte("alpha"), 0o640); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "nested", "b.txt"), []byte("beta"), 0o600); err != nil {
		t.Fatal(err)
	}
	for _, hidden := range []string{reservedDriveStorage, reservedChatStorage} {
		if err := os.MkdirAll(filepath.Join(root, hidden), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(root, hidden, "secret.txt"), []byte("secret"), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	outside := filepath.Join(t.TempDir(), "outside.txt")
	if err := os.WriteFile(outside, []byte("outside"), 0o600); err != nil {
		t.Fatal(err)
	}
	_ = os.Symlink(outside, filepath.Join(root, "link.txt"))

	manager := newArchiveManager()
	manager.root = t.TempDir()
	snapshot, err := manager.start(context.Background(), 7, root, "project", "project")
	if err != nil {
		t.Fatal(err)
	}
	job, ok := manager.find(7, snapshot.ID)
	if !ok {
		t.Fatal("archive job missing")
	}
	ready := waitArchive(t, job)
	if !ready.Ready || ready.Percent != 100 || ready.TotalFiles != 2 || ready.ProcessedFiles != 2 {
		t.Fatalf("unexpected snapshot: %#v", ready)
	}
	path, name, _, err := manager.archiveFile(7, snapshot.ID)
	if err != nil {
		t.Fatal(err)
	}
	if name != "project.zip" {
		t.Fatalf("download name = %q", name)
	}
	items := zipContents(t, path)
	if items["project/a.txt"] != "alpha" || items["project/nested/b.txt"] != "beta" {
		t.Fatalf("unexpected zip contents: %#v", items)
	}
	for name := range items {
		if strings.Contains(name, reservedDriveStorage) || strings.Contains(name, reservedChatStorage) || strings.Contains(name, "link.txt") {
			t.Fatalf("unsafe entry included: %q", name)
		}
	}
}

func TestArchiveManagerReusesSameJobAndLimitsUser(t *testing.T) {
	root := t.TempDir()
	if err := os.WriteFile(filepath.Join(root, "a.txt"), []byte("data"), 0o600); err != nil {
		t.Fatal(err)
	}
	manager := newArchiveManager()
	manager.root = t.TempDir()
	manager.sem <- struct{}{}
	manager.sem <- struct{}{}

	first, err := manager.start(context.Background(), 9, root, "same", "same")
	if err != nil {
		t.Fatal(err)
	}
	reused, err := manager.start(context.Background(), 9, root, "same", "same")
	if err != nil || reused.ID != first.ID {
		t.Fatalf("reused = %#v, err=%v", reused, err)
	}
	if _, err := manager.start(context.Background(), 9, root, "other", "other"); err == nil {
		t.Fatal("expected one-active-job conflict")
	}
	otherUser, err := manager.start(context.Background(), 10, root, "same", "same")
	if err != nil || otherUser.ID == first.ID {
		t.Fatalf("other user job = %#v, err=%v", otherUser, err)
	}
	manager.cancelAll()
}

func TestArchiveManagerCancelsQueuedJob(t *testing.T) {
	root := t.TempDir()
	if err := os.WriteFile(filepath.Join(root, "a.txt"), []byte("data"), 0o600); err != nil {
		t.Fatal(err)
	}
	manager := newArchiveManager()
	manager.root = t.TempDir()
	manager.sem <- struct{}{}
	manager.sem <- struct{}{}
	snapshot, err := manager.start(context.Background(), 11, root, "queued", "queued")
	if err != nil {
		t.Fatal(err)
	}
	job, ok := manager.find(11, snapshot.ID)
	if !ok {
		t.Fatal("queued job missing")
	}
	if err := manager.cancel(11, snapshot.ID); err != nil {
		t.Fatal(err)
	}
	cancelled := waitArchive(t, job)
	if cancelled.Phase != "cancelled" || cancelled.Cancellable {
		t.Fatalf("cancelled snapshot = %#v", cancelled)
	}
}

func TestArchiveHTTPStartStatusDownloadAndOwnerIsolation(t *testing.T) {
	root := t.TempDir()
	folder := filepath.Join(root, "bundle")
	if err := os.Mkdir(folder, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(folder, "file.txt"), []byte("http archive"), 0o600); err != nil {
		t.Fatal(err)
	}
	service := &Service{volumes: newVolumeManager(root, nil), archives: newArchiveManager()}
	service.archives.root = t.TempDir()

	payload := []byte(`{"path":"bundle"}`)
	request := httptest.NewRequest(http.MethodPost, "/api/files/archive?volume=samba", bytes.NewReader(payload))
	request = request.WithContext(access.WithPrincipal(request.Context(), access.Principal{ID: 21, Role: access.RoleViewer}))
	response := httptest.NewRecorder()
	if err := service.startArchive(response, request); err != nil {
		t.Fatal(err)
	}
	if response.Code != http.StatusAccepted {
		t.Fatalf("status=%d body=%s", response.Code, response.Body.String())
	}
	var created struct {
		Job archiveSnapshot `json:"job"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &created); err != nil {
		t.Fatal(err)
	}
	job, ok := service.archives.find(21, created.Job.ID)
	if !ok {
		t.Fatal("job not found")
	}
	ready := waitArchive(t, job)
	if !ready.Ready || ready.DownloadURL == "" {
		t.Fatalf("job not ready: %#v", ready)
	}

	statusRequest := httptest.NewRequest(http.MethodGet, "/api/files/archive/"+created.Job.ID, nil)
	statusRequest.SetPathValue("id", created.Job.ID)
	statusRequest = statusRequest.WithContext(access.WithPrincipal(statusRequest.Context(), access.Principal{ID: 22, Role: access.RoleAdmin}))
	if err := service.archiveStatus(httptest.NewRecorder(), statusRequest); err == nil {
		t.Fatal("another user should not see archive job")
	}

	downloadRequest := httptest.NewRequest(http.MethodGet, "/api/files/archive/"+created.Job.ID+"/download", nil)
	downloadRequest.SetPathValue("id", created.Job.ID)
	downloadRequest = downloadRequest.WithContext(access.WithPrincipal(downloadRequest.Context(), access.Principal{ID: 21, Role: access.RoleViewer}))
	download := httptest.NewRecorder()
	if err := service.downloadArchive(download, downloadRequest); err != nil {
		t.Fatal(err)
	}
	if download.Code != http.StatusOK || download.Header().Get("Content-Type") != "application/zip" {
		t.Fatalf("download status=%d headers=%v body=%q", download.Code, download.Header(), download.Body.String())
	}
	zipReader, err := zip.NewReader(bytes.NewReader(download.Body.Bytes()), int64(download.Body.Len()))
	if err != nil {
		t.Fatal(err)
	}
	if len(zipReader.File) != 1 || zipReader.File[0].Name != "bundle/file.txt" {
		t.Fatalf("zip entries = %#v", zipReader.File)
	}
}

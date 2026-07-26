package files

import (
	"bytes"
	"encoding/json"
	"errors"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"github.com/qunv/server-manager/remotee/internal/access"
	"github.com/qunv/server-manager/remotee/internal/platform/httpx"
	"github.com/qunv/server-manager/remotee/internal/privatedrive"
)

func mutationTestService(t *testing.T) (*Service, string, *auditRecorder) {
	t.Helper()
	root := t.TempDir()
	drive, err := privatedrive.New(root)
	if err != nil {
		t.Fatal(err)
	}
	audit := &auditRecorder{}
	return &Service{
		volumes: newVolumeManager(root, nil), drive: drive, audit: audit,
		maxUploadBytes: 2 << 20,
	}, root, audit
}

func mutationRequest(method, target string, body []byte, role access.Role) *http.Request {
	request := httptest.NewRequest(method, target, bytes.NewReader(body))
	request.Header.Set("Content-Type", "application/json")
	return principalRequest(request, role)
}

func TestFileMutationLifecycle(t *testing.T) {
	service, root, audit := mutationTestService(t)
	if err := os.Mkdir(filepath.Join(root, "destination"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "source.txt"), []byte("source"), 0o640); err != nil {
		t.Fatal(err)
	}

	mkdirResponse := httptest.NewRecorder()
	if err := service.createDirectory(mkdirResponse, mutationRequest(http.MethodPost, "/api/files/directories?volume=samba", []byte(`{"path":"","name":"created"}`), access.RoleOperator)); err != nil {
		t.Fatal(err)
	}
	if mkdirResponse.Code != http.StatusCreated {
		t.Fatalf("mkdir status=%d body=%s", mkdirResponse.Code, mkdirResponse.Body.String())
	}

	renameResponse := httptest.NewRecorder()
	if err := service.rename(renameResponse, mutationRequest(http.MethodPut, "/api/files?volume=samba", []byte(`{"path":"source.txt","name":"renamed.txt"}`), access.RoleOperator)); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(root, "renamed.txt")); err != nil {
		t.Fatal(err)
	}

	moveResponse := httptest.NewRecorder()
	if err := service.move(moveResponse, mutationRequest(http.MethodPost, "/api/files/move?volume=samba", []byte(`{"path":"renamed.txt","destinationPath":"destination"}`), access.RoleOperator)); err != nil {
		t.Fatal(err)
	}
	moved := filepath.Join(root, "destination", "renamed.txt")
	if _, err := os.Stat(moved); err != nil {
		t.Fatal(err)
	}

	copyResponse := httptest.NewRecorder()
	if err := service.copy(copyResponse, mutationRequest(http.MethodPost, "/api/files/copy?volume=samba", []byte(`{"path":"destination/renamed.txt","destinationPath":"destination"}`), access.RoleOperator)); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(root, "destination", "renamed - Bản sao.txt")); err != nil {
		t.Fatal(err)
	}

	deleteResponse := httptest.NewRecorder()
	request := mutationRequest(http.MethodDelete, "/api/files?volume=samba&path=destination/renamed.txt", nil, access.RoleOperator)
	if err := service.delete(deleteResponse, request); err != nil {
		t.Fatal(err)
	}
	deleted := decodeObject(t, deleteResponse)
	if deleted["ok"] != true || deleted["trashed"] != true {
		t.Fatalf("delete response = %#v", deleted)
	}
	if _, err := os.Stat(moved); !os.IsNotExist(err) {
		t.Fatalf("deleted file still exists: %v", err)
	}
	trash, err := service.drive.ListTrash(t.Context())
	if err != nil || len(trash) != 1 || trash[0]["originalPath"] != "destination/renamed.txt" {
		t.Fatalf("trash = %#v, %v", trash, err)
	}

	wantActions := []string{"files.directory.create", "files.rename", "files.move", "files.copy", "files.delete"}
	if len(audit.events) != len(wantActions) {
		t.Fatalf("audit events = %#v", audit.events)
	}
	for index, action := range wantActions {
		if audit.events[index].action != action {
			t.Fatalf("audit[%d]=%q, want %q", index, audit.events[index].action, action)
		}
	}
}

func TestCopyDirectorySkipsSymlinks(t *testing.T) {
	service, root, _ := mutationTestService(t)
	if err := os.MkdirAll(filepath.Join(root, "source", "nested"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(filepath.Join(root, "destination"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "source", "nested", "file.txt"), []byte("file"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink("nested/file.txt", filepath.Join(root, "source", "link.txt")); err != nil {
		t.Skipf("symlink unavailable: %v", err)
	}
	response := httptest.NewRecorder()
	if err := service.copy(response, mutationRequest(http.MethodPost, "/api/files/copy?volume=samba", []byte(`{"path":"source","destinationPath":"destination"}`), access.RoleOperator)); err != nil {
		t.Fatal(err)
	}
	if data, err := os.ReadFile(filepath.Join(root, "destination", "source", "nested", "file.txt")); err != nil || string(data) != "file" {
		t.Fatalf("copied file = %q, %v", data, err)
	}
	if _, err := os.Lstat(filepath.Join(root, "destination", "source", "link.txt")); !os.IsNotExist(err) {
		t.Fatalf("symlink was copied: %v", err)
	}
}

func multipartUpload(t *testing.T, path, name, contents string, overwrite bool) (*http.Request, []byte) {
	t.Helper()
	var body bytes.Buffer
	writer := multipart.NewWriter(&body)
	if err := writer.WriteField("path", path); err != nil {
		t.Fatal(err)
	}
	if overwrite {
		if err := writer.WriteField("overwrite", "true"); err != nil {
			t.Fatal(err)
		}
	}
	part, err := writer.CreateFormFile("file", name)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := part.Write([]byte(contents)); err != nil {
		t.Fatal(err)
	}
	if err := writer.Close(); err != nil {
		t.Fatal(err)
	}
	request := principalRequest(httptest.NewRequest(http.MethodPost, "/api/files/upload?volume=samba", bytes.NewReader(body.Bytes())), access.RoleOperator)
	request.Header.Set("Content-Type", writer.FormDataContentType())
	return request, body.Bytes()
}

func TestUploadAndOverwriteCreateVersion(t *testing.T) {
	service, root, audit := mutationTestService(t)
	request, _ := multipartUpload(t, "", "upload.txt", "first", false)
	response := httptest.NewRecorder()
	if err := service.upload(response, request); err != nil {
		t.Fatal(err)
	}
	if response.Code != http.StatusCreated {
		t.Fatalf("upload status=%d body=%s", response.Code, response.Body.String())
	}
	request, _ = multipartUpload(t, "", "upload.txt", "second", false)
	conflict := service.upload(httptest.NewRecorder(), request)
	var conflictError *httpx.Error
	if !errors.As(conflict, &conflictError) || conflictError.Status != http.StatusConflict {
		t.Fatalf("overwrite conflict = %v", conflict)
	}
	request, _ = multipartUpload(t, "", "upload.txt", "second", true)
	if err := service.upload(httptest.NewRecorder(), request); err != nil {
		t.Fatal(err)
	}
	if data, err := os.ReadFile(filepath.Join(root, "upload.txt")); err != nil || string(data) != "second" {
		t.Fatalf("uploaded data=%q, %v", data, err)
	}
	target := privatedrive.Target{Absolute: filepath.Join(root, "upload.txt"), Relative: "upload.txt"}
	versions, err := service.drive.ListVersions(t.Context(), target)
	if err != nil || len(versions) != 1 || versions[0].Reason != "upload-overwrite" {
		t.Fatalf("versions=%#v, %v", versions, err)
	}
	if len(audit.events) != 2 || audit.events[0].action != "files.upload" || audit.events[1].action != "files.upload.replace" {
		t.Fatalf("audit=%#v", audit.events)
	}
}

func TestViewerCannotMutate(t *testing.T) {
	service, root, _ := mutationTestService(t)
	if err := os.WriteFile(filepath.Join(root, "file.txt"), []byte("file"), 0o600); err != nil {
		t.Fatal(err)
	}
	err := service.rename(httptest.NewRecorder(), mutationRequest(http.MethodPut, "/api/files?volume=samba", []byte(`{"path":"file.txt","name":"other.txt"}`), access.RoleViewer))
	var appError *httpx.Error
	if !errors.As(err, &appError) || appError.Status != http.StatusForbidden {
		t.Fatalf("viewer mutation error=%v", err)
	}
}

func TestMutationResponseJSON(t *testing.T) {
	value := map[string]any{"ok": true, "path": "file.txt"}
	data, err := json.Marshal(value)
	if err != nil || len(data) == 0 {
		t.Fatal(err)
	}
}

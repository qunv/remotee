package files

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"sort"
	"testing"

	"github.com/qunv/server-manager/remotee/internal/access"
	"github.com/qunv/server-manager/remotee/internal/platform/httpx"
	"github.com/qunv/server-manager/remotee/internal/privatedrive"
)

type recordedAudit struct {
	actorID int64
	action  string
	target  string
	details any
}

type auditRecorder struct{ events []recordedAudit }

func (r *auditRecorder) Write(_ context.Context, actorID int64, action, target string, details any) {
	r.events = append(r.events, recordedAudit{actorID: actorID, action: action, target: target, details: details})
}

func textTestService(t *testing.T) (*Service, string, *auditRecorder) {
	t.Helper()
	root := t.TempDir()
	drive, err := privatedrive.New(root)
	if err != nil {
		t.Fatal(err)
	}
	audit := &auditRecorder{}
	return &Service{volumes: newVolumeManager(root, nil), drive: drive, audit: audit}, root, audit
}

func principalRequest(request *http.Request, role access.Role) *http.Request {
	principal := access.Principal{ID: 7, Username: "operator", DisplayName: "Operator", Role: role}
	return request.WithContext(access.WithPrincipal(request.Context(), principal))
}

func decodeObject(t *testing.T, recorder *httptest.ResponseRecorder) map[string]any {
	t.Helper()
	var value map[string]any
	if err := json.Unmarshal(recorder.Body.Bytes(), &value); err != nil {
		t.Fatalf("decode response: %v; body=%q", err, recorder.Body.String())
	}
	return value
}

func assertExactKeys(t *testing.T, value map[string]any, expected []string) {
	t.Helper()
	got := make([]string, 0, len(value))
	for key := range value {
		got = append(got, key)
	}
	want := append([]string(nil), expected...)
	sort.Strings(got)
	sort.Strings(want)
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("response keys = %v, want %v", got, want)
	}
}

func TestEditableTextContractGeneratedFromLegacy(t *testing.T) {
	for _, name := range []string{"notes.txt", "main.go", "compose.yaml", "Dockerfile", ".gitignore", "CMakeLists.txt"} {
		if !isEditableTextFile(name) {
			t.Fatalf("legacy editable file %q was rejected", name)
		}
	}
	for _, name := range []string{"photo.jpg", "archive.zip", "program.exe"} {
		if isEditableTextFile(name) {
			t.Fatalf("unsupported text file %q was accepted", name)
		}
	}
}

func TestGetTextMatchesLegacyContract(t *testing.T) {
	service, root, _ := textTestService(t)
	path := filepath.Join(root, "notes.txt")
	if err := os.WriteFile(path, []byte("hello\n"), 0o640); err != nil {
		t.Fatal(err)
	}
	request := principalRequest(httptest.NewRequest(http.MethodGet, "/api/files/text?volume=samba&path=notes.txt", nil), access.RoleViewer)
	response := httptest.NewRecorder()
	if err := service.getText(response, request); err != nil {
		t.Fatal(err)
	}
	if response.Code != http.StatusOK {
		t.Fatalf("status = %d, body=%s", response.Code, response.Body.String())
	}
	body := decodeObject(t, response)
	assertExactKeys(t, body, legacyTextGetResponseKeys)
	if body["path"] != "notes.txt" || body["name"] != "notes.txt" || body["content"] != "hello\n" {
		t.Fatalf("unexpected text response: %#v", body)
	}
	if body["canModify"] != false || body["maxBytes"] != float64(maxEditableTextBytes) {
		t.Fatalf("unexpected permissions/limit: %#v", body)
	}
}

func TestPutTextCreatesVersionAuditAndActivity(t *testing.T) {
	service, root, audit := textTestService(t)
	path := filepath.Join(root, "notes.txt")
	if err := os.WriteFile(path, []byte("before"), 0o640); err != nil {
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
	payload, err := json.Marshal(map[string]any{"path": "notes.txt", "content": "after\n", "revision": revision})
	if err != nil {
		t.Fatal(err)
	}
	request := principalRequest(httptest.NewRequest(http.MethodPut, "/api/files/text?volume=samba", bytes.NewReader(payload)), access.RoleOperator)
	request.Header.Set("Content-Type", "application/json")
	response := httptest.NewRecorder()
	if err := service.putText(response, request); err != nil {
		t.Fatal(err)
	}
	body := decodeObject(t, response)
	assertExactKeys(t, body, legacyTextPutResponseKeys)
	if body["ok"] != true || body["size"] != float64(len("after\n")) || body["revision"] == revision {
		t.Fatalf("unexpected write response: %#v", body)
	}
	contents, err := os.ReadFile(path)
	if err != nil || string(contents) != "after\n" {
		t.Fatalf("updated file = %q, %v", contents, err)
	}
	if len(audit.events) != 1 || audit.events[0].action != "files.text.update" || audit.events[0].target != "notes.txt" {
		t.Fatalf("audit events = %#v", audit.events)
	}
	var state privatedrive.State
	if err := service.drive.WithState(t.Context(), false, func(current *privatedrive.State) error {
		state = *current
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if len(state.Versions) != 1 {
		t.Fatalf("versions = %#v", state.Versions)
	}
	if len(state.Events) != 2 || state.Events[0].Action != "files.version.create" || state.Events[1].Action != "files.text.update" {
		t.Fatalf("events = %#v", state.Events)
	}
	if len(state.Recent["7"]) != 1 {
		t.Fatalf("recent = %#v", state.Recent)
	}
}

func TestPutTextRejectsRevisionConflictWithoutNewVersion(t *testing.T) {
	service, root, _ := textTestService(t)
	path := filepath.Join(root, "notes.txt")
	if err := os.WriteFile(path, []byte("before"), 0o600); err != nil {
		t.Fatal(err)
	}
	payload := []byte(`{"path":"notes.txt","content":"after","revision":"stale"}`)
	request := principalRequest(httptest.NewRequest(http.MethodPut, "/api/files/text?volume=samba", bytes.NewReader(payload)), access.RoleOperator)
	response := httptest.NewRecorder()
	err := service.putText(response, request)
	var appError *httpx.Error
	if !errors.As(err, &appError) || appError.Status != http.StatusConflict {
		t.Fatalf("expected conflict error, got %v", err)
	}
	var state privatedrive.State
	if stateErr := service.drive.WithState(t.Context(), false, func(current *privatedrive.State) error {
		state = *current
		return nil
	}); stateErr != nil {
		t.Fatal(stateErr)
	}
	if len(state.Versions) != 0 || len(state.Events) != 0 {
		t.Fatalf("conflict mutated state: versions=%#v events=%#v", state.Versions, state.Events)
	}
}

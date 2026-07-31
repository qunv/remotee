package dockerops

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"reflect"
	"testing"

	"github.com/qunv/remotee/internal/access"
)

type fakeEngine struct {
	readOnly     bool
	responses    map[string]string
	err          error
	lastEndpoint string
	lastQuery    url.Values
}

func (f *fakeEngine) ReadOnly() bool { return f.readOnly }
func (f *fakeEngine) Do(_ context.Context, _ string, endpoint string, query url.Values, _ any, output any) error {
	f.lastEndpoint = endpoint
	f.lastQuery = query
	if f.err != nil {
		return f.err
	}
	return json.Unmarshal([]byte(f.responses[endpoint]), output)
}

func authorizedRequest(method, path string, role access.Role) *http.Request {
	r := httptest.NewRequest(method, path, nil)
	principal := access.Principal{ID: 1, Username: "user", DisplayName: "User", Role: role}
	return r.WithContext(access.WithPrincipal(r.Context(), principal))
}

func TestDashboardUnavailableReturnsLocalizedStableMessage(t *testing.T) {
	service := New(&fakeEngine{readOnly: true, err: errors.New("socket unavailable")}, nil)
	for _, test := range []struct {
		language string
		message  string
	}{
		{"vi-VN", "Docker daemon không phản hồi."},
		{"en-US", "The Docker daemon is not responding."},
	} {
		request := authorizedRequest(http.MethodGet, "/api/dashboard", access.RoleViewer)
		request.Header.Set("Accept-Language", test.language)
		response := httptest.NewRecorder()
		if err := service.dashboard(response, request); err != nil {
			t.Fatal(err)
		}
		var body map[string]map[string]any
		if err := json.Unmarshal(response.Body.Bytes(), &body); err != nil {
			t.Fatal(err)
		}
		docker := body["docker"]
		if docker["available"] != false || docker["readOnly"] != true || docker["message"] != test.message || docker["messageKey"] != "dashboard.daemonNoResponse" {
			t.Fatalf("unexpected dashboard body for %s: %#v", test.language, body)
		}
		if docker["message"] == "socket unavailable" {
			t.Fatal("dashboard response leaked the internal Docker error")
		}
	}
}

func TestContainersMapDockerContract(t *testing.T) {
	engine := &fakeEngine{responses: map[string]string{
		"/containers/json": `[{"Id":"1234567890abcdef","Names":["/web"],"Image":"nginx:latest","State":"running","Status":"Up 1 hour","Created":100,"Ports":[{"PrivatePort":80}],"Labels":{"com.docker.compose.project":"demo","com.docker.compose.service":"web"}}]`,
	}}
	service := New(engine, nil)
	response := httptest.NewRecorder()
	if err := service.containers(response, authorizedRequest(http.MethodGet, "/api/docker/containers", access.RoleOperator)); err != nil {
		t.Fatal(err)
	}
	var body struct {
		ReadOnly   bool            `json:"readOnly"`
		CanOperate bool            `json:"canOperate"`
		Items      []containerItem `json:"items"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if !body.CanOperate || len(body.Items) != 1 {
		t.Fatalf("unexpected body: %+v", body)
	}
	item := body.Items[0]
	if item.ShortID != "1234567890ab" || item.Name != "web" || item.State != "running" || item.StackProject != "demo" {
		t.Fatalf("unexpected item: %+v", item)
	}
	if engine.lastEndpoint != "/containers/json" || !reflect.DeepEqual(engine.lastQuery, url.Values{"all": []string{"1"}}) {
		t.Fatalf("unexpected request: %q %v", engine.lastEndpoint, engine.lastQuery)
	}
}

func TestImagesFilterDanglingTag(t *testing.T) {
	engine := &fakeEngine{readOnly: true, responses: map[string]string{
		"/images/json": `[{"Id":"sha256:12345678901234567890","RepoTags":["<none>:<none>","demo:v1"],"Created":10,"Size":20,"Containers":-1}]`,
	}}
	service := New(engine, nil)
	response := httptest.NewRecorder()
	if err := service.images(response, authorizedRequest(http.MethodGet, "/api/docker/images", access.RoleViewer)); err != nil {
		t.Fatal(err)
	}
	var body struct {
		ReadOnly   bool        `json:"readOnly"`
		CanOperate bool        `json:"canOperate"`
		Items      []imageItem `json:"items"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if !body.ReadOnly || body.CanOperate || len(body.Items) != 1 || !reflect.DeepEqual(body.Items[0].Tags, []string{"demo:v1"}) {
		t.Fatalf("unexpected images body: %+v", body)
	}
	if body.Items[0].ShortID != "sha256:1234567890123" {
		t.Fatalf("unexpected short ID: %q", body.Items[0].ShortID)
	}
}

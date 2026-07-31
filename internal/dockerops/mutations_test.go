package dockerops

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"reflect"
	"strings"
	"testing"

	"github.com/qunv/remotee/internal/access"
)

type engineCall struct {
	method   string
	endpoint string
	query    url.Values
	body     any
}

type recordingEngine struct {
	readOnly  bool
	calls     []engineCall
	responses map[string]any
	errors    map[string]error
}

func (e *recordingEngine) ReadOnly() bool { return e.readOnly }
func (e *recordingEngine) Do(_ context.Context, method, endpoint string, query url.Values, body any, output any) error {
	e.calls = append(e.calls, engineCall{method: method, endpoint: endpoint, query: query, body: body})
	key := method + " " + endpoint
	if err := e.errors[key]; err != nil {
		return err
	}
	response, exists := e.responses[key]
	if !exists || output == nil {
		return nil
	}
	if _, ok := output.(io.Writer); ok {
		return nil
	}
	data, err := json.Marshal(response)
	if err != nil {
		return err
	}
	return json.Unmarshal(data, output)
}

type auditEvent struct {
	action  string
	target  string
	details any
}

type recordingAudit struct {
	events []auditEvent
}

func (a *recordingAudit) Write(_ context.Context, _ int64, action, target string, details any) {
	a.events = append(a.events, auditEvent{action: action, target: target, details: details})
}

func mutationRequest(method, target, body string, role access.Role) *http.Request {
	r := httptest.NewRequest(method, target, strings.NewReader(body))
	r.Header.Set("Content-Type", "application/json")
	principal := access.Principal{ID: 7, Username: "operator", DisplayName: "Operator", Role: role}
	return r.WithContext(access.WithPrincipal(r.Context(), principal))
}

func TestCreateContainerBuildsDockerConfigurationAndStarts(t *testing.T) {
	engine := &recordingEngine{responses: map[string]any{
		"POST /containers/create": map[string]any{"Id": "container-id", "Warnings": []string{"notice"}},
	}}
	audit := &recordingAudit{}
	service := New(engine, audit)
	request := mutationRequest(http.MethodPost, "/api/docker/containers", `{
  "name":"web","image":"nginx:latest","command":"nginx -g 'daemon off;'",
  "environment":["MODE=prod"],
  "ports":[{"hostPort":8080,"containerPort":80,"protocol":"tcp"}],
  "restartPolicy":"unless-stopped","start":true
}`, access.RoleOperator)
	response := httptest.NewRecorder()
	if err := service.createContainer(response, request); err != nil {
		t.Fatal(err)
	}
	if response.Code != http.StatusCreated {
		t.Fatalf("status = %d, body = %s", response.Code, response.Body.String())
	}
	if len(engine.calls) != 2 {
		t.Fatalf("Docker calls = %d, want 2", len(engine.calls))
	}
	create := engine.calls[0]
	if create.method != http.MethodPost || create.endpoint != "/containers/create" || create.query.Get("name") != "web" {
		t.Fatalf("unexpected create call: %+v", create)
	}
	configuration, ok := create.body.(map[string]any)
	if !ok {
		t.Fatalf("configuration type = %T", create.body)
	}
	if configuration["Image"] != "nginx:latest" || !reflect.DeepEqual(configuration["Entrypoint"], []string{"/bin/sh", "-c"}) {
		t.Fatalf("unexpected configuration: %#v", configuration)
	}
	host := configuration["HostConfig"].(map[string]any)
	bindings := host["PortBindings"].(map[string][]map[string]string)
	if bindings["80/tcp"][0]["HostPort"] != "8080" {
		t.Fatalf("unexpected port bindings: %#v", bindings)
	}
	if engine.calls[1].endpoint != "/containers/container-id/start" {
		t.Fatalf("unexpected start call: %+v", engine.calls[1])
	}
	if len(audit.events) != 1 || audit.events[0].action != "docker.create" || audit.events[0].target != "web" {
		t.Fatalf("unexpected audit: %+v", audit.events)
	}
	var output map[string]any
	if err := json.Unmarshal(response.Body.Bytes(), &output); err != nil {
		t.Fatal(err)
	}
	if output["id"] != "container-id" || output["started"] != true {
		t.Fatalf("unexpected response: %#v", output)
	}
}

func TestCreateContainerPreservesCreatedResultWhenStartFails(t *testing.T) {
	engine := &recordingEngine{
		responses: map[string]any{"POST /containers/create": map[string]any{"Id": "container-id"}},
		errors:    map[string]error{"POST /containers/container-id/start": errors.New("start denied")},
	}
	service := New(engine, &recordingAudit{})
	request := mutationRequest(http.MethodPost, "/api/docker/containers", `{"name":"web","image":"nginx","start":true}`, access.RoleAdmin)
	response := httptest.NewRecorder()
	if err := service.createContainer(response, request); err != nil {
		t.Fatal(err)
	}
	var output map[string]any
	if err := json.Unmarshal(response.Body.Bytes(), &output); err != nil {
		t.Fatal(err)
	}
	if output["started"] != false || output["warning"] != "Container đã được tạo nhưng không thể khởi động." {
		t.Fatalf("unexpected partial-success response: %#v", output)
	}
	if strings.Contains(output["warning"].(string), "start denied") {
		t.Fatal("partial-success response leaked the internal Docker error")
	}
}

func TestContainerRemoveUsesForceAndAudit(t *testing.T) {
	engine := &recordingEngine{}
	audit := &recordingAudit{}
	service := New(engine, audit)
	request := mutationRequest(http.MethodPost, "/api/docker/containers/demo/remove", "", access.RoleOperator)
	request.Header.Set("Accept-Language", "en-US")
	request.SetPathValue("id", "demo")
	request.SetPathValue("action", "remove")
	response := httptest.NewRecorder()
	if err := service.containerAction(response, request); err != nil {
		t.Fatal(err)
	}
	if len(engine.calls) != 1 || engine.calls[0].method != http.MethodDelete || engine.calls[0].endpoint != "/containers/demo" || engine.calls[0].query.Get("force") != "1" {
		t.Fatalf("unexpected remove call: %+v", engine.calls)
	}
	if len(audit.events) != 1 || audit.events[0].action != "docker.remove" {
		t.Fatalf("unexpected audit: %+v", audit.events)
	}
	var output map[string]any
	if err := json.Unmarshal(response.Body.Bytes(), &output); err != nil {
		t.Fatal(err)
	}
	if output["message"] != "Container removed." || output["messageKey"] != "docker.action.remove" {
		t.Fatalf("unexpected localized response: %#v", output)
	}
}

func TestDockerMutationEnforcesRoleAndReadOnly(t *testing.T) {
	for _, test := range []struct {
		name     string
		role     access.Role
		readOnly bool
	}{
		{name: "viewer", role: access.RoleViewer},
		{name: "read-only", role: access.RoleAdmin, readOnly: true},
	} {
		t.Run(test.name, func(t *testing.T) {
			engine := &recordingEngine{readOnly: test.readOnly}
			service := New(engine, &recordingAudit{})
			request := mutationRequest(http.MethodPost, "/api/docker/images/pull", `{"reference":"nginx"}`, test.role)
			response := httptest.NewRecorder()
			err := service.pullImage(response, request)
			if err == nil {
				t.Fatal("expected authorization error")
			}
			if len(engine.calls) != 0 {
				t.Fatalf("Docker was called: %+v", engine.calls)
			}
		})
	}
}

func TestImageMutationsUseExpectedDockerPaths(t *testing.T) {
	engine := &recordingEngine{}
	audit := &recordingAudit{}
	service := New(engine, audit)

	pull := mutationRequest(http.MethodPost, "/api/docker/images/pull", `{"reference":"registry:5000/team/image:v1"}`, access.RoleAdmin)
	if err := service.pullImage(httptest.NewRecorder(), pull); err != nil {
		t.Fatal(err)
	}
	if engine.calls[0].endpoint != "/images/create" || engine.calls[0].query.Get("fromImage") != "registry:5000/team/image" || engine.calls[0].query.Get("tag") != "v1" {
		t.Fatalf("unexpected pull call: %+v", engine.calls[0])
	}

	tag := mutationRequest(http.MethodPost, "/api/docker/images/sha256:abc/tag", `{"repository":"demo/repo","tag":"stable"}`, access.RoleAdmin)
	tag.SetPathValue("id", "sha256:abc")
	if err := service.tagImage(httptest.NewRecorder(), tag); err != nil {
		t.Fatal(err)
	}
	if engine.calls[1].endpoint != "/images/sha256:abc/tag" || engine.calls[1].query.Get("repo") != "demo/repo" || engine.calls[1].query.Get("tag") != "stable" {
		t.Fatalf("unexpected tag call: %+v", engine.calls[1])
	}

	remove := mutationRequest(http.MethodDelete, "/api/docker/images/sha256:abc", "", access.RoleAdmin)
	remove.SetPathValue("id", "sha256:abc")
	if err := service.removeImage(httptest.NewRecorder(), remove); err != nil {
		t.Fatal(err)
	}
	if engine.calls[2].method != http.MethodDelete || engine.calls[2].endpoint != "/images/sha256:abc" {
		t.Fatalf("unexpected image removal: %+v", engine.calls[2])
	}
	if got := []string{audit.events[0].action, audit.events[1].action, audit.events[2].action}; !reflect.DeepEqual(got, []string{"docker.image.pull", "docker.image.tag", "docker.image.remove"}) {
		t.Fatalf("unexpected audit actions: %v", got)
	}
}

func TestPullImageQuery(t *testing.T) {
	cases := map[string]url.Values{
		"nginx":                       {"fromImage": []string{"nginx"}},
		"nginx:1.27":                  {"fromImage": []string{"nginx"}, "tag": []string{"1.27"}},
		"registry:5000/team/image:v1": {"fromImage": []string{"registry:5000/team/image"}, "tag": []string{"v1"}},
		"image@sha256:abcdef":         {"fromImage": []string{"image@sha256:abcdef"}},
	}
	for reference, want := range cases {
		if got := pullImageQuery(reference); !reflect.DeepEqual(got, want) {
			t.Fatalf("pullImageQuery(%q) = %v, want %v", reference, got, want)
		}
	}
}

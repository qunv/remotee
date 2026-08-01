package dockerproxy

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestPolicyAllowsOnlyRequiredDockerSurface(t *testing.T) {
	policy := Policy{}
	allowed := []struct{ method, path string }{
		{http.MethodGet, "/_ping"},
		{http.MethodGet, "/v1.45/info"},
		{http.MethodGet, "/v1.45/containers/json"},
		{http.MethodPost, "/v1.45/containers/create"},
		{http.MethodGet, "/v1.45/containers/abc/json"},
		{http.MethodPost, "/v1.45/containers/abc/start"},
		{http.MethodPost, "/v1.45/containers/abc/exec"},
		{http.MethodPost, "/v1.45/exec/abc/start"},
		{http.MethodGet, "/v1.45/exec/abc/json"},
		{http.MethodDelete, "/v1.45/containers/abc"},
		{http.MethodPost, "/v1.45/images/create"},
		{http.MethodGet, "/v1.45/images/library/busybox/json"},
		{http.MethodPost, "/v1.45/images/library/busybox/tag"},
		{http.MethodPost, "/v1.45/images/library/busybox/push"},
		{http.MethodDelete, "/v1.45/images/library/busybox"},
		{http.MethodPost, "/v1.45/networks/create"},
		{http.MethodPost, "/v1.45/networks/abc/connect"},
		{http.MethodPost, "/v1.45/volumes/create"},
		{http.MethodDelete, "/v1.45/volumes/data"},
		{http.MethodPost, "/v1.45/build"},
	}
	for _, item := range allowed {
		if !policy.Allowed(item.method, item.path) {
			t.Errorf("expected allowed: %s %s", item.method, item.path)
		}
	}
	denied := []struct{ method, path string }{
		{http.MethodPut, "/v1.45/containers/abc/archive"},
		{http.MethodGet, "/v1.45/containers/abc/archive"},
		{http.MethodGet, "/v1.45/plugins"},
		{http.MethodPost, "/v1.45/swarm/init"},
		{http.MethodGet, "/v1.45/secrets"},
		{http.MethodGet, "/v1.45/services"},
		{http.MethodPost, "/v1.45/containers/prune"},
		{http.MethodPost, "/v1.45/images/prune"},
		{http.MethodPost, "/v1.45/session"},
		{http.MethodPost, "/grpc"},
		{http.MethodGet, "/v1.45/../info"},
	}
	for _, item := range denied {
		if policy.Allowed(item.method, item.path) {
			t.Errorf("expected denied: %s %s", item.method, item.path)
		}
	}
}

func TestExecPolicyAllowsOnlyNonInteractiveCommandArrays(t *testing.T) {
	policy := Policy{}
	safe := httptest.NewRequest(http.MethodPost, "/v1.45/containers/abc/exec", strings.NewReader(`{"AttachStdin":false,"AttachStdout":true,"AttachStderr":true,"Tty":true,"Cmd":["sh","-c","echo ok"]}`))
	if err := policy.ValidateRequest(safe); err != nil {
		t.Fatalf("safe exec rejected: %v", err)
	}
	for _, body := range []string{
		`{"AttachStdin":true,"AttachStdout":true,"AttachStderr":true,"Cmd":["echo","ok"]}`,
		`{"AttachStdout":true,"AttachStderr":true,"Privileged":true,"Cmd":["echo","ok"]}`,
		`{"AttachStdout":true,"AttachStderr":true,"Env":["SECRET=value"],"Cmd":["echo","ok"]}`,
		`{"AttachStdout":true,"AttachStderr":true,"User":"root","Cmd":["echo","ok"]}`,
		`{"AttachStdout":true,"AttachStderr":true,"Cmd":[]}`,
	} {
		request := httptest.NewRequest(http.MethodPost, "/v1.45/containers/abc/exec", strings.NewReader(body))
		if err := policy.ValidateRequest(request); err == nil {
			t.Fatalf("dangerous exec accepted: %s", body)
		}
	}
	start := httptest.NewRequest(http.MethodPost, "/v1.45/exec/abc/start", strings.NewReader(`{"Detach":false,"Tty":true}`))
	if err := policy.ValidateRequest(start); err != nil {
		t.Fatalf("attached exec start rejected: %v", err)
	}
	detached := httptest.NewRequest(http.MethodPost, "/v1.45/exec/abc/start", strings.NewReader(`{"Detach":true}`))
	if err := policy.ValidateRequest(detached); err == nil {
		t.Fatal("detached exec start accepted")
	}
}

func TestReadOnlyPolicyRejectsMutations(t *testing.T) {
	policy := Policy{ReadOnly: true}
	if !policy.Allowed(http.MethodGet, "/v1.45/containers/json") {
		t.Fatal("read endpoint denied")
	}
	if policy.Allowed(http.MethodPost, "/v1.45/containers/create") {
		t.Fatal("mutation allowed in read-only mode")
	}
}

func TestPolicyAllowsInteractiveExecOnlyForTerminalMode(t *testing.T) {
	policy := Policy{}
	body := `{"AttachStdin":true,"AttachStdout":true,"AttachStderr":true,"Tty":true,"Cmd":["sh"]}`
	request := httptest.NewRequest(http.MethodPost, "/v1.45/containers/abc/exec", strings.NewReader(body))
	if err := policy.ValidateRequest(request); err == nil {
		t.Fatal("interactive exec without terminal mode must be rejected")
	}
	request = httptest.NewRequest(http.MethodPost, "/v1.45/containers/abc/exec", strings.NewReader(body))
	request.Header.Set("X-Remotee-Terminal-Mode", "tty")
	if err := policy.ValidateRequest(request); err != nil {
		t.Fatalf("terminal exec rejected: %v", err)
	}
}

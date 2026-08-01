package dockerproxy

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
)

func unixBackend(t *testing.T, handler http.Handler) string {
	t.Helper()
	socket := filepath.Join(t.TempDir(), "docker.sock")
	listener, err := net.Listen("unix", socket)
	if err != nil {
		t.Fatal(err)
	}
	server := &http.Server{Handler: handler}
	go func() { _ = server.Serve(listener) }()
	t.Cleanup(func() {
		_ = server.Shutdown(context.Background())
		_ = listener.Close()
	})
	return socket
}

func TestProxyForwardsAllowedAndBlocksDangerousEndpoints(t *testing.T) {
	var calls atomic.Int64
	socket := unixBackend(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		if r.URL.Path != "/v1.45/info" {
			t.Errorf("upstream path = %q", r.URL.Path)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"ServerVersion":"test"}`))
	}))
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	proxy, err := New(socket, false, logger)
	if err != nil {
		t.Fatal(err)
	}
	server := httptest.NewServer(proxy)
	defer server.Close()

	response, err := http.Get(server.URL + "/v1.45/info")
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK || response.Header.Get("X-Remotee-Docker-Proxy") != "allowed" {
		t.Fatalf("allowed response = %d %v", response.StatusCode, response.Header)
	}

	blockedRequest, err := http.NewRequest(http.MethodPut, server.URL+"/v1.45/containers/abc/archive", nil)
	if err != nil {
		t.Fatal(err)
	}
	blocked, err := http.DefaultClient.Do(blockedRequest)
	if err != nil {
		t.Fatal(err)
	}
	defer blocked.Body.Close()
	var body map[string]any
	if err := json.NewDecoder(blocked.Body).Decode(&body); err != nil {
		t.Fatal(err)
	}
	if blocked.StatusCode != http.StatusForbidden || body["code"] != "docker_proxy_denied" || calls.Load() != 1 {
		t.Fatalf("blocked response = %d %#v calls=%d", blocked.StatusCode, body, calls.Load())
	}
}

func TestProxyValidatesContainerCreateBody(t *testing.T) {
	var calls atomic.Int64
	socket := unixBackend(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		data, err := io.ReadAll(r.Body)
		if err != nil || !strings.Contains(string(data), `"Image":"busybox"`) {
			t.Fatalf("upstream body = %q, %v", data, err)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"Id":"safe"}`))
	}))
	proxy, err := New(socket, false, slog.New(slog.NewTextHandler(io.Discard, nil)), "/safe/stacks")
	if err != nil {
		t.Fatal(err)
	}
	server := httptest.NewServer(proxy)
	defer server.Close()

	safeBody := `{"Image":"busybox","HostConfig":{"Mounts":[{"Type":"bind","Source":"/safe/stacks/demo/data","Target":"/data"}]}}`
	safe, err := http.Post(server.URL+"/v1.45/containers/create", "application/json", strings.NewReader(safeBody))
	if err != nil {
		t.Fatal(err)
	}
	_ = safe.Body.Close()
	if safe.StatusCode != http.StatusOK || calls.Load() != 1 {
		t.Fatalf("safe create status=%d calls=%d", safe.StatusCode, calls.Load())
	}

	dangerousBodies := []string{
		`{"Image":"busybox","HostConfig":{"Privileged":true}}`,
		`{"Image":"busybox","HostConfig":{"NetworkMode":"host"}}`,
		`{"Image":"busybox","HostConfig":{"CapAdd":["SYS_ADMIN"]}}`,
		`{"Image":"busybox","HostConfig":{"VolumesFrom":["sensitive-container:ro"]}}`,
		`{"Image":"busybox","HostConfig":{"Runtime":"dangerous-runtime"}}`,
		`{"Image":"busybox","HostConfig":{"UsernsMode":"host"}}`,
		`{"Image":"busybox","HostConfig":{"ProcMount":"unmasked"}}`,
		`{"Image":"busybox","HostConfig":{"Binds":["/:/host"]}}`,
		`{"Image":"busybox","HostConfig":{"Mounts":[{"Type":"bind","Source":"/var/run/docker.sock","Target":"/var/run/docker.sock"}]}}`,
	}
	for _, body := range dangerousBodies {
		response, err := http.Post(server.URL+"/v1.45/containers/create", "application/json", strings.NewReader(body))
		if err != nil {
			t.Fatal(err)
		}
		_ = response.Body.Close()
		if response.StatusCode != http.StatusForbidden {
			t.Fatalf("dangerous create status=%d body=%s", response.StatusCode, body)
		}
	}
	if calls.Load() != 1 {
		t.Fatalf("dangerous requests reached upstream: calls=%d", calls.Load())
	}
}

func TestProxyVerifiesComposeOwnershipBeforeExec(t *testing.T) {
	var execCalls atomic.Int64
	socket := unixBackend(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/containers/container-1/json":
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"Config":{"Labels":{"com.docker.compose.project":"demo","com.docker.compose.service":"web"}},"State":{"Running":true}}`))
		case "/v1.45/containers/container-1/exec":
			execCalls.Add(1)
			if r.Header.Get("X-Remotee-Compose-Project") != "" || r.Header.Get("X-Remotee-Compose-Service") != "" {
				t.Fatal("ownership headers leaked to Docker daemon")
			}
			w.Header().Set("Content-Type", "application/json")
			_, _ = w.Write([]byte(`{"Id":"exec-1"}`))
		default:
			t.Errorf("unexpected upstream path %q", r.URL.Path)
			http.NotFound(w, r)
		}
	}))
	proxy, err := New(socket, false, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	server := httptest.NewServer(proxy)
	defer server.Close()
	body := `{"AttachStdin":false,"AttachStdout":true,"AttachStderr":true,"Tty":true,"Cmd":["true"]}`

	missing, err := http.Post(server.URL+"/v1.45/containers/container-1/exec", "application/json", strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	_ = missing.Body.Close()
	if missing.StatusCode != http.StatusForbidden {
		t.Fatalf("missing ownership headers status=%d", missing.StatusCode)
	}

	wrongRequest, _ := http.NewRequest(http.MethodPost, server.URL+"/v1.45/containers/container-1/exec", strings.NewReader(body))
	wrongRequest.Header.Set("Content-Type", "application/json")
	wrongRequest.Header.Set("X-Remotee-Compose-Project", "demo")
	wrongRequest.Header.Set("X-Remotee-Compose-Service", "database")
	wrong, err := http.DefaultClient.Do(wrongRequest)
	if err != nil {
		t.Fatal(err)
	}
	_ = wrong.Body.Close()
	if wrong.StatusCode != http.StatusForbidden {
		t.Fatalf("wrong service status=%d", wrong.StatusCode)
	}

	safeRequest, _ := http.NewRequest(http.MethodPost, server.URL+"/v1.45/containers/container-1/exec", strings.NewReader(body))
	safeRequest.Header.Set("Content-Type", "application/json")
	safeRequest.Header.Set("X-Remotee-Compose-Project", "demo")
	safeRequest.Header.Set("X-Remotee-Compose-Service", "web")
	safe, err := http.DefaultClient.Do(safeRequest)
	if err != nil {
		t.Fatal(err)
	}
	_ = safe.Body.Close()
	if safe.StatusCode != http.StatusOK || execCalls.Load() != 1 {
		t.Fatalf("safe exec status=%d calls=%d", safe.StatusCode, execCalls.Load())
	}
}

func TestProxyRejectsUnsafeBuildOptions(t *testing.T) {
	var calls atomic.Int64
	socket := unixBackend(t, http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		calls.Add(1)
		w.WriteHeader(http.StatusOK)
	}))
	proxy, err := New(socket, false, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	for _, target := range []string{
		"/v1.45/build?remote=https://example.invalid/context.tar",
		"/v1.45/build?networkmode=host",
		"/v1.45/build?securityopt=seccomp%3Dunconfined",
		"/v1.45/build?dockerfile=../Dockerfile",
	} {
		request := httptest.NewRequest(http.MethodPost, target, strings.NewReader("context"))
		response := httptest.NewRecorder()
		proxy.ServeHTTP(response, request)
		if response.Code != http.StatusForbidden {
			t.Fatalf("unsafe build %s status=%d", target, response.Code)
		}
	}
	if calls.Load() != 0 {
		t.Fatalf("unsafe build reached upstream: %d", calls.Load())
	}
}

func TestProxyHealthAndMetrics(t *testing.T) {
	socket := unixBackend(t, http.NotFoundHandler())
	proxy, err := New(socket, true, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err != nil {
		t.Fatal(err)
	}
	health := httptest.NewRecorder()
	proxy.ServeHTTP(health, httptest.NewRequest(http.MethodGet, "/healthz", nil))
	if health.Code != http.StatusOK || !containsAll(health.Body.String(), `"status":"ok"`, `"readOnly":true`) {
		t.Fatalf("health = %d %q", health.Code, health.Body.String())
	}

	denied := httptest.NewRecorder()
	proxy.ServeHTTP(denied, httptest.NewRequest(http.MethodPost, "/containers/create", nil))
	metrics := httptest.NewRecorder()
	proxy.ServeHTTP(metrics, httptest.NewRequest(http.MethodGet, "/metrics", nil))
	if metrics.Code != http.StatusOK || !containsAll(metrics.Body.String(), `decision="denied"} 1`, "remotee_docker_proxy_upstream_errors_total") {
		t.Fatalf("metrics = %d %q", metrics.Code, metrics.Body.String())
	}
}

func containsAll(value string, needles ...string) bool {
	for _, needle := range needles {
		if !strings.Contains(value, needle) {
			return false
		}
	}
	return true
}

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

	blocked, err := http.Post(server.URL+"/v1.45/containers/abc/exec", "application/json", nil)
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

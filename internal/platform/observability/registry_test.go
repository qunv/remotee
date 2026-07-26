package observability

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestMiddlewareRecordsBoundedMetrics(t *testing.T) {
	registry := New()
	handler := registry.Middleware(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusCreated)
		_, _ = w.Write([]byte("created"))
	}))
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, httptest.NewRequest(http.MethodPost, "/dynamic/123", nil))
	snapshot := registry.Snapshot()
	if snapshot.RequestsTotal != 1 || snapshot.RequestsInFlight != 0 || snapshot.ResponseBytesTotal != 7 ||
		snapshot.ResponsesByStatusClass["2xx"] != 1 || snapshot.RequestDurationSeconds < 0 {
		t.Fatalf("snapshot = %#v", snapshot)
	}
}

func TestMetricsHandlerRequiresConstantTimeTokenAndExportsBuildInfo(t *testing.T) {
	registry := New()
	handler := registry.MetricsHandler("0123456789abcdef0123456789abcdef")
	unauthorized := httptest.NewRecorder()
	handler.ServeHTTP(unauthorized, httptest.NewRequest(http.MethodGet, "/metrics", nil))
	if unauthorized.Code != http.StatusUnauthorized || unauthorized.Header().Get("WWW-Authenticate") == "" {
		t.Fatalf("unauthorized = %d %v", unauthorized.Code, unauthorized.Header())
	}

	request := httptest.NewRequest(http.MethodGet, "/metrics", nil)
	request.Header.Set("Authorization", "Bearer 0123456789abcdef0123456789abcdef")
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, request)
	body, _ := io.ReadAll(response.Result().Body)
	text := string(body)
	for _, expected := range []string{"remotee_build_info", "remotee_http_requests_total", "remotee_go_goroutines"} {
		if !strings.Contains(text, expected) {
			t.Fatalf("metrics missing %q: %s", expected, text)
		}
	}
	if response.Header().Get("Content-Type") != "text/plain; version=0.0.4; charset=utf-8" {
		t.Fatalf("content type = %q", response.Header().Get("Content-Type"))
	}
}

func TestPromLabelEscapesUnsafeCharacters(t *testing.T) {
	if got := promLabel("a\\b\n\"c"); got != `a\\b\n\"c` {
		t.Fatalf("escaped label = %q", got)
	}
}

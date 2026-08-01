package httpx

import (
	"bufio"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestWriteErrorIncludesCompatibilityFields(t *testing.T) {
	response := httptest.NewRecorder()
	WriteError(response, &Error{
		Status:  428,
		Message: "reauthenticate",
		Code:    "reauth_required",
		Fields:  map[string]any{"reauthRequired": true},
	})
	if response.Code != 428 {
		t.Fatalf("status = %d", response.Code)
	}
	var body map[string]any
	if err := json.Unmarshal(response.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body["error"] != "reauthenticate" || body["code"] != "reauth_required" || body["reauthRequired"] != true {
		t.Fatalf("unexpected error body: %#v", body)
	}
	if response.Header().Get("Cache-Control") != "no-store" || response.Header().Get("Content-Type") != "application/json; charset=utf-8" {
		t.Fatalf("missing compatibility headers: %v", response.Header())
	}
}

func TestAdaptLocalizesKnownErrors(t *testing.T) {
	handler := Adapt(func(http.ResponseWriter, *http.Request) error {
		return BadRequest("Không tìm thấy tệp hoặc thư mục.")
	})
	for _, test := range []struct {
		language string
		message  string
	}{
		{"vi-VN", "Không tìm thấy tệp hoặc thư mục."},
		{"en-US", "The file or folder was not found."},
	} {
		request := httptest.NewRequest(http.MethodGet, "/api/files", nil)
		request.Header.Set("Accept-Language", test.language)
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, request)
		var body map[string]any
		if err := json.Unmarshal(response.Body.Bytes(), &body); err != nil {
			t.Fatal(err)
		}
		if response.Code != http.StatusBadRequest || body["error"] != test.message || body["messageKey"] != "files.notFound" {
			t.Fatalf("language=%s status=%d body=%#v", test.language, response.Code, body)
		}
	}
}

func TestSecurityHeaders(t *testing.T) {
	handler := SecurityHeaders(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusNoContent)
	}))
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/", nil))
	if response.Header().Get("X-Frame-Options") != "DENY" || response.Header().Get("X-Content-Type-Options") != "nosniff" ||
		response.Header().Get("Content-Security-Policy") != DefaultContentSecurityPolicy || response.Header().Get("Permissions-Policy") == "" {
		t.Fatalf("security headers = %v", response.Header())
	}
}

func TestLimitRequestBodyRejectsKnownOversize(t *testing.T) {
	called := false
	handler := LimitRequestBody(4)(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { called = true }))
	request := httptest.NewRequest(http.MethodPost, "/api/test", strings.NewReader("12345"))
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, request)
	if response.Code != http.StatusRequestEntityTooLarge || called {
		t.Fatalf("status=%d called=%v body=%q", response.Code, called, response.Body.String())
	}
	var body map[string]any
	if err := json.Unmarshal(response.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body["code"] != "request_too_large" || response.Header().Get("Connection") != "close" {
		t.Fatalf("body=%#v headers=%v", body, response.Header())
	}
}

func TestLimitRequestBodyCapsChunkedReads(t *testing.T) {
	handler := LimitRequestBody(4)(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, err := io.ReadAll(r.Body)
		var maxErr *http.MaxBytesError
		if !errors.As(err, &maxErr) {
			t.Fatalf("read error = %v", err)
		}
		w.WriteHeader(http.StatusRequestEntityTooLarge)
	}))
	request := httptest.NewRequest(http.MethodPost, "/api/test", strings.NewReader("12345"))
	request.ContentLength = -1
	response := httptest.NewRecorder()
	handler.ServeHTTP(response, request)
	if response.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("status = %d", response.Code)
	}
}

func TestRequestLogPreservesHijacker(t *testing.T) {
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer listener.Close()
	server := &http.Server{Handler: RequestLog(slog.New(slog.NewTextHandler(io.Discard, nil)), http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		hijacker, ok := w.(http.Hijacker)
		if !ok {
			t.Error("request log writer does not implement http.Hijacker")
			http.Error(w, "missing hijacker", http.StatusInternalServerError)
			return
		}
		connection, rw, err := hijacker.Hijack()
		if err != nil {
			t.Error(err)
			return
		}
		defer connection.Close()
		_, _ = rw.WriteString("HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: test\r\n\r\n")
		_ = rw.Flush()
	}))}
	go func() { _ = server.Serve(listener) }()
	defer server.Close()
	connection, err := net.Dial("tcp", listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	defer connection.Close()
	_, _ = io.WriteString(connection, "GET / HTTP/1.1\r\nHost: localhost\r\nConnection: Upgrade\r\nUpgrade: test\r\n\r\n")
	response, err := http.ReadResponse(bufio.NewReader(connection), &http.Request{Method: http.MethodGet})
	if err != nil {
		t.Fatal(err)
	}
	if response.StatusCode != http.StatusSwitchingProtocols {
		t.Fatalf("status=%d", response.StatusCode)
	}
}

func TestWriteErrorForUsesStableExternalEnvelope(t *testing.T) {
	request := httptest.NewRequest(http.MethodPost, "/api/v1/projects/demo/deployments", nil)
	request.Header.Set("X-Request-ID", "request-12345678")
	response := httptest.NewRecorder()
	handler := WithRequestID(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		WriteErrorFor(w, r, &Error{Status: http.StatusBadRequest, Code: "idempotency_key_required", Message: "Idempotency-Key is required."})
	}))
	handler.ServeHTTP(response, request)
	if response.Code != http.StatusBadRequest {
		t.Fatalf("status=%d", response.Code)
	}
	var body struct {
		APIVersion string `json:"apiVersion"`
		Error      struct {
			Code    string `json:"code"`
			Message string `json:"message"`
		} `json:"error"`
		Meta struct {
			RequestID string `json:"requestId"`
		} `json:"meta"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body.APIVersion != "v1" || body.Error.Code != "idempotency_key_required" || body.Error.Message != "Idempotency-Key is required." || body.Meta.RequestID != "request-12345678" {
		t.Fatalf("body=%+v", body)
	}
}

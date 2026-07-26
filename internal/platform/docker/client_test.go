package docker

import (
	"context"
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func unixServer(t *testing.T, handler http.Handler) string {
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

func TestClientUsesUnixSocketAndQuery(t *testing.T) {
	socket := unixServer(t, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/containers/json" || r.URL.Query().Get("all") != "1" {
			t.Errorf("unexpected request: %s?%s", r.URL.Path, r.URL.RawQuery)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`[ {"Id":"abc"} ]`))
	}))
	client, err := New(socket, false, time.Second)
	if err != nil {
		t.Fatal(err)
	}
	var result []struct {
		ID string `json:"Id"`
	}
	if err := client.Do(context.Background(), http.MethodGet, "/containers/json", url.Values{"all": []string{"1"}}, nil, &result); err != nil {
		t.Fatal(err)
	}
	if len(result) != 1 || result[0].ID != "abc" {
		t.Fatalf("unexpected result: %+v", result)
	}
}

func TestClientExtractsDockerErrorMessage(t *testing.T) {
	socket := unixServer(t, http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusNotFound)
		_, _ = w.Write([]byte(`{"message":"No such container"}`))
	}))
	client, err := New(socket, false, time.Second)
	if err != nil {
		t.Fatal(err)
	}
	err = client.Do(context.Background(), http.MethodGet, "/fail", nil, nil, nil)
	var apiError *APIError
	if !errors.As(err, &apiError) {
		t.Fatalf("error type = %T, value = %v", err, err)
	}
	if apiError.Status != http.StatusNotFound || err.Error() != "No such container" {
		t.Fatalf("unexpected API error: %+v", apiError)
	}
}

func TestClientEnforcesReadOnlyBeforeDial(t *testing.T) {
	client, newErr := New(filepath.Join(t.TempDir(), "missing.sock"), true, time.Second)
	if newErr != nil {
		t.Fatal(newErr)
	}
	err := client.Do(context.Background(), http.MethodPost, "/containers/create", nil, map[string]any{}, nil)
	if err == nil || err.Error() != "Docker integration is read-only" {
		t.Fatalf("unexpected error: %v", err)
	}
}

func TestClientDefaultTimeout(t *testing.T) {
	socket := unixServer(t, http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		time.Sleep(100 * time.Millisecond)
		_, _ = w.Write([]byte(`{}`))
	}))
	client, err := New(socket, false, 20*time.Millisecond)
	if err != nil {
		t.Fatal(err)
	}
	err = client.Do(context.Background(), http.MethodGet, "/slow", nil, nil, &map[string]any{})
	if err == nil {
		t.Fatal("expected timeout")
	}
}

func TestClientUsesTCPEndpoint(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/info" {
			t.Fatalf("path = %q", r.URL.Path)
		}
		_, _ = w.Write([]byte(`{"ServerVersion":"test"}`))
	}))
	defer server.Close()
	endpoint := "tcp" + strings.TrimPrefix(server.URL, "http")
	client, err := New(endpoint, false, time.Second)
	if err != nil {
		t.Fatal(err)
	}
	var output struct {
		ServerVersion string `json:"ServerVersion"`
	}
	if err := client.Do(t.Context(), http.MethodGet, "/info", nil, nil, &output); err != nil {
		t.Fatal(err)
	}
	if output.ServerVersion != "test" {
		t.Fatalf("output = %#v", output)
	}
}

func TestClientRejectsUnsupportedEndpoint(t *testing.T) {
	if _, err := New("ftp://docker.example", false, time.Second); err == nil {
		t.Fatal("expected unsupported endpoint error")
	}
}

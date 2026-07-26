package officeworker

import (
	"bytes"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

var testToken = strings.Repeat("o", 32)

func TestWorkerRequiresAuthorizationAndDoesNotInheritSecrets(t *testing.T) {
	t.Setenv("SERVER_MANAGER_DATABASE_PASSWORD", "must-not-reach-converter")
	converter := filepath.Join(t.TempDir(), "fake-libreoffice")
	script := `#!/bin/sh
set -eu
if [ -n "${SERVER_MANAGER_DATABASE_PASSWORD:-}" ]; then exit 42; fi
out=""
input=""
while [ "$#" -gt 0 ]; do
  if [ "$1" = "--outdir" ]; then shift; out="$1"; else input="$1"; fi
  shift
done
base=$(basename "$input")
base=${base%.*}
printf '%%PDF-1.4\nworker\n%%%%EOF\n' > "$out/$base.pdf"
`
	if err := os.WriteFile(converter, []byte(script), 0o700); err != nil {
		t.Fatal(err)
	}
	service, err := New(Options{
		Token: testToken, Binary: converter, MaxInputBytes: 1024, MaxOutputBytes: 1024,
		Timeout: time.Second, Concurrency: 1, Logger: slog.New(slog.NewTextHandler(io.Discard, nil)),
	})
	if err != nil {
		t.Fatal(err)
	}
	unauthorized := httptest.NewRecorder()
	service.Handler().ServeHTTP(unauthorized, httptest.NewRequest(http.MethodPost, "/convert?extension=docx", strings.NewReader("document")))
	if unauthorized.Code != http.StatusUnauthorized {
		t.Fatalf("unauthorized status = %d", unauthorized.Code)
	}
	request := httptest.NewRequest(http.MethodPost, "/convert?extension=docx", strings.NewReader("document"))
	request.Header.Set("Authorization", "Bearer "+testToken)
	response := httptest.NewRecorder()
	service.Handler().ServeHTTP(response, request)
	if response.Code != http.StatusOK || !bytes.HasPrefix(response.Body.Bytes(), []byte("%PDF-")) {
		t.Fatalf("worker response = %d %q", response.Code, response.Body.String())
	}
}

func TestWorkerRejectsUnsupportedAndOversizedInput(t *testing.T) {
	service, err := New(Options{Token: testToken, Binary: "/missing", MaxInputBytes: 4, MaxOutputBytes: 1024})
	if err != nil {
		t.Fatal(err)
	}
	for _, test := range []struct {
		path   string
		body   string
		status int
	}{
		{"/convert?extension=txt", "data", http.StatusUnsupportedMediaType},
		{"/convert?extension=docx", "12345", http.StatusRequestEntityTooLarge},
	} {
		request := httptest.NewRequest(http.MethodPost, test.path, strings.NewReader(test.body))
		request.Header.Set("Authorization", "Bearer "+testToken)
		response := httptest.NewRecorder()
		service.Handler().ServeHTTP(response, request)
		if response.Code != test.status {
			t.Fatalf("%s status = %d body=%q", test.path, response.Code, response.Body.String())
		}
	}
}

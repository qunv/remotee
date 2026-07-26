package privatedrive

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestOfficePreviewCreatesCachesAndInvalidates(t *testing.T) {
	root := t.TempDir()
	store, err := New(root)
	if err != nil {
		t.Fatal(err)
	}
	counter := filepath.Join(t.TempDir(), "counter")
	t.Setenv("OFFICE_TEST_COUNTER", counter)
	converter := fakeOfficeConverter(t, false)
	source := filepath.Join(root, "report.docx")
	if err := os.WriteFile(source, []byte("first office document"), 0o600); err != nil {
		t.Fatal(err)
	}
	previewer := NewOfficePreviewer(store, OfficePreviewOptions{
		Binary: converter, MaxInputBytes: 1 << 20, MaxOutputBytes: 1 << 20,
		Timeout: 2 * time.Second, CacheRetention: time.Hour, Concurrency: 2,
	})
	target := Target{Absolute: source, Relative: "report.docx"}

	first, err := previewer.Preview(context.Background(), target)
	if err != nil {
		t.Fatalf("first preview: %v", err)
	}
	if first.CacheHit || filepath.Ext(first.Path) != ".pdf" || first.Size <= 0 {
		t.Fatalf("first result = %#v", first)
	}
	second, err := previewer.Preview(context.Background(), target)
	if err != nil {
		t.Fatalf("second preview: %v", err)
	}
	if !second.CacheHit || second.Path != first.Path {
		t.Fatalf("second result = %#v, first = %#v", second, first)
	}
	if countLines(t, counter) != 1 {
		t.Fatalf("converter invocation count = %d", countLines(t, counter))
	}

	if err := os.WriteFile(source, []byte("second office document with a different size"), 0o600); err != nil {
		t.Fatal(err)
	}
	third, err := previewer.Preview(context.Background(), target)
	if err != nil {
		t.Fatalf("third preview: %v", err)
	}
	if third.CacheHit || third.Path == first.Path {
		t.Fatalf("cache was not invalidated: first=%#v third=%#v", first, third)
	}
	if countLines(t, counter) != 2 {
		t.Fatalf("converter invocation count after change = %d", countLines(t, counter))
	}
}

func TestOfficePreviewConcurrentRequestsConvertOnce(t *testing.T) {
	root := t.TempDir()
	store, err := New(root)
	if err != nil {
		t.Fatal(err)
	}
	counter := filepath.Join(t.TempDir(), "counter")
	t.Setenv("OFFICE_TEST_COUNTER", counter)
	converter := fakeOfficeConverter(t, true)
	source := filepath.Join(root, "slides.pptx")
	if err := os.WriteFile(source, []byte("presentation"), 0o600); err != nil {
		t.Fatal(err)
	}
	previewer := NewOfficePreviewer(store, OfficePreviewOptions{
		Binary: converter, MaxInputBytes: 1 << 20, MaxOutputBytes: 1 << 20,
		Timeout: 2 * time.Second, CacheRetention: time.Hour, Concurrency: 2,
	})
	target := Target{Absolute: source, Relative: "slides.pptx"}

	var wait sync.WaitGroup
	wait.Add(2)
	errorsFound := make(chan error, 2)
	results := make(chan officePreviewResult, 2)
	for range 2 {
		go func() {
			defer wait.Done()
			result, err := previewer.Preview(context.Background(), target)
			if err != nil {
				errorsFound <- err
				return
			}
			results <- result
		}()
	}
	wait.Wait()
	close(errorsFound)
	close(results)
	for err := range errorsFound {
		t.Fatalf("concurrent preview: %v", err)
	}
	var paths []string
	for result := range results {
		paths = append(paths, result.Path)
	}
	if len(paths) != 2 || paths[0] != paths[1] {
		t.Fatalf("concurrent paths = %#v", paths)
	}
	if countLines(t, counter) != 1 {
		t.Fatalf("concurrent converter invocation count = %d", countLines(t, counter))
	}
}

func TestOfficePreviewUsesLegacyCompatibleCacheKey(t *testing.T) {
	root := t.TempDir()
	store, err := New(root)
	if err != nil {
		t.Fatal(err)
	}
	sourcePath := filepath.Join(root, "legacy.xlsx")
	if err := os.WriteFile(sourcePath, []byte("spreadsheet"), 0o600); err != nil {
		t.Fatal(err)
	}
	source, _, revision, err := openOfficeSource(sourcePath, 1<<20)
	if err != nil {
		t.Fatal(err)
	}
	_ = source.Close()
	digest := sha256.Sum256([]byte(revision))
	key := hex.EncodeToString(digest[:])[:32]
	cacheDirectory, err := store.root.MkdirAllNoSymlinks(filepath.ToSlash(filepath.Join(storageName, "previews", key)), 0o700)
	if err != nil {
		t.Fatal(err)
	}
	legacyPDF := filepath.Join(cacheDirectory, "legacy.pdf")
	if err := os.WriteFile(legacyPDF, []byte("%PDF-1.4\nlegacy\n%%EOF\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	previewer := NewOfficePreviewer(store, OfficePreviewOptions{Binary: filepath.Join(root, "missing-libreoffice")})
	result, err := previewer.Preview(context.Background(), Target{Absolute: sourcePath, Relative: "legacy.xlsx"})
	if err != nil {
		t.Fatal(err)
	}
	if !result.CacheHit || result.Path != legacyPDF {
		t.Fatalf("legacy cache result = %#v", result)
	}
}

func TestOfficePreviewRejectsUnsupportedOversizedAndTimeout(t *testing.T) {
	root := t.TempDir()
	store, err := New(root)
	if err != nil {
		t.Fatal(err)
	}
	unsupported := filepath.Join(root, "notes.txt")
	if err := os.WriteFile(unsupported, []byte("text"), 0o600); err != nil {
		t.Fatal(err)
	}
	previewer := NewOfficePreviewer(store, OfficePreviewOptions{Binary: fakeOfficeConverter(t, false), MaxInputBytes: 4})
	if _, err := previewer.Preview(context.Background(), Target{Absolute: unsupported, Relative: "notes.txt"}); !errors.Is(err, ErrOfficePreviewUnsupported) {
		t.Fatalf("unsupported error = %v", err)
	}

	oversized := filepath.Join(root, "large.docx")
	if err := os.WriteFile(oversized, []byte("12345"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := previewer.Preview(context.Background(), Target{Absolute: oversized, Relative: "large.docx"}); !errors.Is(err, ErrOfficePreviewTooLarge) {
		t.Fatalf("oversized error = %v", err)
	}

	timeoutScript := filepath.Join(t.TempDir(), "timeout-converter")
	if err := os.WriteFile(timeoutScript, []byte("#!/bin/sh\nsleep 5\n"), 0o700); err != nil {
		t.Fatal(err)
	}
	small := filepath.Join(root, "small.odt")
	if err := os.WriteFile(small, []byte("odt"), 0o600); err != nil {
		t.Fatal(err)
	}
	timed := NewOfficePreviewer(store, OfficePreviewOptions{
		Binary: timeoutScript, MaxInputBytes: 1 << 20, MaxOutputBytes: 1 << 20,
		Timeout: 50 * time.Millisecond, CacheRetention: time.Hour,
	})
	started := time.Now()
	if _, err := timed.Preview(context.Background(), Target{Absolute: small, Relative: "small.odt"}); !errors.Is(err, ErrOfficePreviewTimeout) {
		t.Fatalf("timeout error = %v", err)
	}
	if time.Since(started) > 2*time.Second {
		t.Fatalf("timeout process was not terminated promptly: %v", time.Since(started))
	}
}

func TestOfficePreviewHandlerServesInlinePDFForSameOriginFrame(t *testing.T) {
	root := t.TempDir()
	store, err := New(root)
	if err != nil {
		t.Fatal(err)
	}
	source := filepath.Join(root, "document.docx")
	if err := os.WriteFile(source, []byte("document"), 0o600); err != nil {
		t.Fatal(err)
	}
	service := &Service{
		store: store,
		officePreviewer: NewOfficePreviewer(store, OfficePreviewOptions{
			Binary: fakeOfficeConverter(t, false), MaxInputBytes: 1 << 20,
			MaxOutputBytes: 1 << 20, Timeout: time.Second, CacheRetention: time.Hour,
		}),
	}
	request := httptest.NewRequest(http.MethodGet, "/api/drive/office-preview?path=document.docx", nil)
	response := httptest.NewRecorder()
	if err := service.officePreview(response, request); err != nil {
		t.Fatal(err)
	}
	if response.Code != http.StatusOK {
		t.Fatalf("status = %d body=%q", response.Code, response.Body.String())
	}
	if response.Header().Get("Content-Type") != "application/pdf" ||
		response.Header().Get("X-Frame-Options") != "SAMEORIGIN" ||
		response.Header().Get("X-Office-Preview-Cache") != "miss" ||
		!strings.HasPrefix(response.Header().Get("Content-Disposition"), "inline") ||
		!strings.Contains(response.Header().Get("Content-Security-Policy"), "frame-ancestors 'self'") {
		t.Fatalf("headers = %v", response.Header())
	}
	if !strings.HasPrefix(response.Body.String(), "%PDF-") {
		t.Fatalf("body is not a PDF: %q", response.Body.String())
	}

	second := httptest.NewRecorder()
	if err := service.officePreview(second, httptest.NewRequest(http.MethodGet, "/api/drive/office-preview?path=document.docx", nil)); err != nil {
		t.Fatal(err)
	}
	if second.Header().Get("X-Office-Preview-Cache") != "hit" {
		t.Fatalf("second headers = %v", second.Header())
	}
}

func fakeOfficeConverter(t *testing.T, delay bool) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "fake-libreoffice")
	sleep := ""
	if delay {
		sleep = "sleep 0.1\n"
	}
	script := `#!/bin/sh
set -eu
out=""
input=""
while [ "$#" -gt 0 ]; do
  if [ "$1" = "--outdir" ]; then
    shift
    out="$1"
  else
    input="$1"
  fi
  shift
done
if [ -n "${OFFICE_TEST_COUNTER:-}" ]; then printf 'run\n' >> "$OFFICE_TEST_COUNTER"; fi
` + sleep + `base=$(basename "$input")
base=${base%.*}
printf '%%PDF-1.4\nfake office preview\n%%%%EOF\n' > "$out/$base.pdf"
`
	if err := os.WriteFile(path, []byte(script), 0o700); err != nil {
		t.Fatal(err)
	}
	return path
}

func countLines(t *testing.T, path string) int {
	t.Helper()
	data, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return 0
	}
	if err != nil {
		t.Fatal(err)
	}
	return len(strings.Fields(string(data)))
}

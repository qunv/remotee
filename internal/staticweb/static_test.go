package staticweb

import (
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func TestStackCreatorNameIsEscapedBeforeInnerHTML(t *testing.T) {
	_, testFile, _, ok := runtime.Caller(0)
	if !ok {
		t.Fatal("cannot locate staticweb test file")
	}
	appPath := filepath.Join(filepath.Dir(testFile), "..", "..", "ui", "app.js")
	data, err := os.ReadFile(appPath)
	if err != nil {
		t.Fatalf("read %s: %v", appPath, err)
	}
	source := string(data)
	const unsafeMarkup = `<strong>${detail.createdBy || '–'}</strong>`
	const safeMarkup = `<strong>${escapeHtml(detail.createdBy || '–')}</strong>`
	if strings.Contains(source, unsafeMarkup) {
		t.Fatal("stack creator display name is interpolated into innerHTML without escaping")
	}
	if !strings.Contains(source, safeMarkup) {
		t.Fatal("stack creator display name must be escaped before interpolation into innerHTML")
	}
}

package staticweb

import (
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"testing"
)

var htmlIDPattern = regexp.MustCompile(`\bid="([^"]+)"`)

func uiRootForTest(t *testing.T) string {
	t.Helper()
	_, testFile, _, ok := runtime.Caller(0)
	if !ok {
		t.Fatal("cannot locate UI contract test")
	}
	return filepath.Join(filepath.Dir(testFile), "..", "..", "ui")
}

func readUIFile(t *testing.T, root, name string) string {
	t.Helper()
	data, err := os.ReadFile(filepath.Join(root, name))
	if err != nil {
		t.Fatalf("read %s: %v", name, err)
	}
	return string(data)
}

func TestOperationalScreenIDsAreUnique(t *testing.T) {
	root := uiRootForTest(t)
	for _, name := range []string{"dashboard.html", "containers.html", "security.html", "users.html", "activity.html", "files.html", "settings.html"} {
		source := readUIFile(t, filepath.Join(root, "screens"), name)
		seen := map[string]bool{}
		for _, match := range htmlIDPattern.FindAllStringSubmatch(source, -1) {
			id := match[1]
			if seen[id] {
				t.Fatalf("screens/%s contains duplicate id %q", name, id)
			}
			seen[id] = true
		}
	}
}

func TestOperationalDomainScriptsRemainSplit(t *testing.T) {
	root := uiRootForTest(t)
	app := readUIFile(t, root, "app.js")
	security := readUIFile(t, root, "security-center.js")
	audit := readUIFile(t, root, "audit-workspace.js")
	if strings.Contains(app, "function loadSecurityCenter()") || strings.Contains(app, "function loadAudit()") {
		t.Fatal("security and audit domain functions must not move back into app.js")
	}
	for name, source := range map[string]string{"security-center.js": security, "audit-workspace.js": audit} {
		if !strings.Contains(source, "function load") {
			t.Fatalf("%s does not expose its domain loader", name)
		}
	}
	index := readUIFile(t, root, "index.html")
	appIndex := strings.Index(index, "/assets/app.js")
	securityIndex := strings.Index(index, "/assets/security-center.js")
	auditIndex := strings.Index(index, "/assets/audit-workspace.js")
	if appIndex < 0 || securityIndex <= appIndex || auditIndex <= securityIndex {
		t.Fatal("domain scripts must load after app.js in dependency order")
	}
}

func TestOperationalStylesDeclareResponsiveLayouts(t *testing.T) {
	root := uiRootForTest(t)
	for _, name := range []string{"shell.css", "dashboard.css", "docker-operations.css", "security-access.css", "activity-storage.css", "quality.css"} {
		source := readUIFile(t, root, name)
		if !strings.Contains(source, "@media") {
			t.Fatalf("%s must define responsive behavior", name)
		}
	}
}

func TestOperationalLandmarksExposeAccessibleState(t *testing.T) {
	root := uiRootForTest(t)
	index := readUIFile(t, root, "index.html")
	security := readUIFile(t, filepath.Join(root, "screens"), "security.html")
	audit := readUIFile(t, filepath.Join(root, "screens"), "activity.html")
	for _, contract := range []struct {
		name     string
		source   string
		required []string
	}{
		{"index.html", index, []string{`class="skip-link"`, `href="#screen-root"`, `id="screen-root" class="screen-root" tabindex="-1"`, `aria-label="Điều hướng chính"`, `aria-live="polite"`}},
		{"security.html", security, []string{`id="security-posture-banner"`, `aria-live="polite"`}},
		{"activity.html", audit, []string{`role="dialog"`, `aria-modal="true"`, `aria-labelledby="audit-detail-title"`, `aria-hidden="true"`}},
	} {
		for _, marker := range contract.required {
			if !strings.Contains(contract.source, marker) {
				t.Fatalf("%s missing accessibility contract %s", contract.name, marker)
			}
		}
	}
}

func TestQualityLayerSupportsAssistiveDisplayModes(t *testing.T) {
	root := uiRootForTest(t)
	quality := readUIFile(t, root, "quality.css")
	for _, marker := range []string{"prefers-contrast: more", "forced-colors: active", "@media print", ":focus-visible"} {
		if !strings.Contains(quality, marker) {
			t.Fatalf("quality.css missing assistive display contract %q", marker)
		}
	}
}

func TestOperationalOverlaysManageKeyboardFocus(t *testing.T) {
	root := uiRootForTest(t)
	app := readUIFile(t, root, "app.js")
	audit := readUIFile(t, root, "audit-workspace.js")
	security := readUIFile(t, root, "security-center.js")
	for name, contract := range map[string]struct {
		source  string
		markers []string
	}{
		"app.js":             {app, []string{"function trapKeyboardFocus", "stackDetailPreviousFocus", "closeStackDetail()"}},
		"audit-workspace.js": {audit, []string{"auditDetailPreviousFocus", "aria-busy", "is-error"}},
		"security-center.js": {security, []string{"securityReauthPreviousFocus", "securityModalPreviousFocus", "securityLoadFailures"}},
	} {
		for _, marker := range contract.markers {
			if !strings.Contains(contract.source, marker) {
				t.Fatalf("%s missing focus or failure-state contract %q", name, marker)
			}
		}
	}
}

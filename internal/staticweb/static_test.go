package staticweb

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func TestOperationalShellAssetsAreServed(t *testing.T) {
	root := t.TempDir()
	for name, content := range map[string]string{
		"index.html":            "<!doctype html><title>Remotee</title><div id=\"app-shell\"></div>",
		"login.html":            "<!doctype html><title>Login</title><form id=\"login-form\"></form>",
		"404.html":              "not found",
		"login.css":             ".login-screen{display:grid}",
		"login.js":              "document.querySelector('#login-form')",
		"tokens.css":            ":root{--canvas:#fff}",
		"shell.css":             ".app-shell{display:grid}",
		"dashboard.css":         ".dashboard-operations{display:grid}",
		"docker-operations.css": ".docker-workspace-shell{display:grid}",
		"security-access.css":   ".security-workspace{display:grid}",
		"activity-storage.css":  ".audit-workspace{display:grid}",
		"quality.css":           ".skip-link{position:fixed}",
		"security-center.js":    "function loadSecurityCenter(){}",
		"audit-workspace.js":    "function loadAudit(){}",
		"i18n-catalog.js":       "window.RemoteeI18nCatalog={}",
		"i18n.js":               "window.RemoteeI18n={}",
	} {
		if err := os.WriteFile(filepath.Join(root, name), []byte(content), 0o600); err != nil {
			t.Fatalf("write %s: %v", name, err)
		}
	}
	mux := http.NewServeMux()
	if err := Register(mux, root); err != nil {
		t.Fatalf("register static UI: %v", err)
	}
	assertAsset := func(route, mediaType string) {
		t.Helper()
		request := httptest.NewRequest(http.MethodGet, route, nil)
		response := httptest.NewRecorder()
		mux.ServeHTTP(response, request)
		if response.Code != http.StatusOK {
			t.Fatalf("GET %s status = %d", route, response.Code)
		}
		if contentType := response.Header().Get("Content-Type"); !strings.Contains(contentType, mediaType) {
			t.Fatalf("GET %s content type = %q", route, contentType)
		}
	}
	for _, route := range []string{"/assets/login.css", "/assets/tokens.css", "/assets/shell.css", "/assets/dashboard.css", "/assets/docker-operations.css", "/assets/security-access.css", "/assets/activity-storage.css", "/assets/quality.css"} {
		assertAsset(route, "text/css")
	}
	for _, route := range []string{"/assets/i18n-catalog.js", "/assets/i18n.js", "/assets/login.js", "/assets/security-center.js", "/assets/audit-workspace.js"} {
		assertAsset(route, "javascript")
	}
	appResponse := httptest.NewRecorder()
	mux.ServeHTTP(appResponse, httptest.NewRequest(http.MethodGet, "/dashboard", nil))
	if !strings.Contains(appResponse.Body.String(), `id="app-shell"`) || strings.Contains(appResponse.Body.String(), `id="login-form"`) {
		t.Fatal("authenticated routes must serve only the operational shell")
	}
	loginResponse := httptest.NewRecorder()
	mux.ServeHTTP(loginResponse, httptest.NewRequest(http.MethodGet, "/login", nil))
	if !strings.Contains(loginResponse.Body.String(), `id="login-form"`) || strings.Contains(loginResponse.Body.String(), `id="app-shell"`) {
		t.Fatal("login route must serve an isolated authentication document")
	}
}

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

func TestChatAndFriendsUseOneTimeLoadingInsteadOfPolling(t *testing.T) {
	_, testFile, _, ok := runtime.Caller(0)
	if !ok {
		t.Fatal("cannot locate staticweb test file")
	}
	uiRoot := filepath.Join(filepath.Dir(testFile), "..", "..", "ui")
	read := func(name string) string {
		t.Helper()
		path := filepath.Join(uiRoot, name)
		data, err := os.ReadFile(path)
		if err != nil {
			t.Fatalf("read %s: %v", path, err)
		}
		return string(data)
	}

	chatSource := read("chat.js")
	appSource := read("app.js")
	for _, forbidden := range []string{
		"chatPollingTimer",
		"pollChatUpdates",
		"friendsPollingTimer",
		"friendsReloadRequested",
	} {
		if strings.Contains(chatSource, forbidden) || strings.Contains(appSource, forbidden) {
			t.Fatalf("UI still contains background polling state %q", forbidden)
		}
	}
	for _, required := range []string{
		"let chatConversationsRequest = null;",
		"let chatConversationsLoaded = false;",
		"if (chatConversationsLoaded && !force)",
		"let friendsRequest = null;",
		"let friendsLoaded = false;",
		"if (friendsLoaded && !force)",
	} {
		if !strings.Contains(chatSource, required) && !strings.Contains(appSource, required) {
			t.Fatalf("UI is missing one-time loading guard %q", required)
		}
	}
	if strings.Contains(appSource, "if (!state.user) return;\n  loadFriends(true);\n});") {
		t.Fatal("returning to a visible tab must not reload friends automatically")
	}
	chatIntervalStart := strings.Index(chatSource, "chatMessagePollingTimer = window.setInterval")
	if chatIntervalStart < 0 {
		t.Fatal("chat message polling interval is missing")
	}
	chatIntervalEnd := strings.Index(chatSource[chatIntervalStart:], "}, 3000);")
	if chatIntervalEnd < 0 {
		t.Fatal("cannot locate chat message polling interval boundary")
	}
	chatInterval := chatSource[chatIntervalStart : chatIntervalStart+chatIntervalEnd]
	if strings.Contains(chatInterval, "loadChatConversations") {
		t.Fatal("chat message polling must not reload the conversations endpoint")
	}
	initialFriendsStart := strings.Index(appSource, "function loadInitialFriends()")
	if initialFriendsStart < 0 {
		t.Fatal("one-time friends loader is missing")
	}
	initialFriendsEnd := strings.Index(appSource[initialFriendsStart:], "async function updateActivityVisibility")
	if initialFriendsEnd < 0 {
		t.Fatal("cannot locate one-time friends loader boundary")
	}
	if strings.Contains(appSource[initialFriendsStart:initialFriendsStart+initialFriendsEnd], "setInterval") {
		t.Fatal("friends loader must not create a polling interval")
	}
}

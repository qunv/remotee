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

func TestViteApplicationAndAssetsAreServed(t *testing.T) {
	root := t.TempDir()
	assets := filepath.Join(root, "assets")
	if err := os.MkdirAll(filepath.Join(assets, "screens"), 0o700); err != nil {
		t.Fatal(err)
	}
	for name, content := range map[string]string{
		"index.html":                "<!doctype html><title>Remotee</title><div id=\"root\"></div><script type=\"module\" src=\"/assets/index-12345678.js\"></script>",
		"404.html":                  "not found",
		"assets/index-12345678.js":  "document.querySelector('#root')",
		"assets/index-12345678.css": "#root{min-height:100vh}",
		"assets/app.js":             "window.RemoteeLegacyBootstrap=function(){}",
	} {
		path := filepath.Join(root, filepath.FromSlash(name))
		if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
			t.Fatalf("mkdir %s: %v", name, err)
		}
		if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
			t.Fatalf("write %s: %v", name, err)
		}
	}

	mux := http.NewServeMux()
	if err := Register(mux, root); err != nil {
		t.Fatalf("register static UI: %v", err)
	}
	assertAsset := func(route, mediaType string) *httptest.ResponseRecorder {
		t.Helper()
		response := httptest.NewRecorder()
		mux.ServeHTTP(response, httptest.NewRequest(http.MethodGet, route, nil))
		if response.Code != http.StatusOK {
			t.Fatalf("GET %s status = %d", route, response.Code)
		}
		if contentType := response.Header().Get("Content-Type"); !strings.Contains(contentType, mediaType) {
			t.Fatalf("GET %s content type = %q", route, contentType)
		}
		return response
	}
	assertAsset("/assets/index-12345678.css", "text/css")
	hashed := assertAsset("/assets/index-12345678.js", "javascript")
	if cache := hashed.Header().Get("Cache-Control"); !strings.Contains(cache, "immutable") {
		t.Fatalf("hashed asset cache policy = %q", cache)
	}
	legacy := assertAsset("/assets/app.js", "javascript")
	if cache := legacy.Header().Get("Cache-Control"); strings.Contains(cache, "immutable") {
		t.Fatalf("legacy asset must not use immutable caching: %q", cache)
	}

	for _, route := range []string{"/dashboard", "/login"} {
		response := httptest.NewRecorder()
		mux.ServeHTTP(response, httptest.NewRequest(http.MethodGet, route, nil))
		if response.Code != http.StatusOK || !strings.Contains(response.Body.String(), `id="root"`) {
			t.Fatalf("GET %s must serve the React entry document", route)
		}
	}

	traversal := httptest.NewRecorder()
	mux.ServeHTTP(traversal, httptest.NewRequest(http.MethodGet, "/assets/../index.html", nil))
	if traversal.Code == http.StatusOK {
		t.Fatalf("asset traversal unexpectedly succeeded with status %d", traversal.Code)
	}
}

func TestStackCreatorNameIsRenderedAsReactText(t *testing.T) {
	_, testFile, _, ok := runtime.Caller(0)
	if !ok {
		t.Fatal("cannot locate staticweb test file")
	}
	path := filepath.Join(filepath.Dir(testFile), "..", "..", "ui", "src", "features", "containers", "StackDetailModal.tsx")
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read %s: %v", path, err)
	}
	source := string(data)
	if !strings.Contains(source, "detail.createdBy || '–'") {
		t.Fatal("React Stack detail must render the creator display name")
	}
	if strings.Contains(source, "dangerouslySetInnerHTML") {
		t.Fatal("React Stack detail must not inject creator data through innerHTML")
	}
}

func TestChatAndFriendsUseOneTimeLoadingInsteadOfPolling(t *testing.T) {
	_, testFile, _, ok := runtime.Caller(0)
	if !ok {
		t.Fatal("cannot locate staticweb test file")
	}
	uiRoot := filepath.Join(filepath.Dir(testFile), "..", "..", "ui", "legacy")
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

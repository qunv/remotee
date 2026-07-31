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
		"assets/i18n.js":            "window.RemoteeI18n={}",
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
	compatibility := assertAsset("/assets/i18n.js", "javascript")
	if cache := compatibility.Header().Get("Cache-Control"); strings.Contains(cache, "immutable") {
		t.Fatalf("stable compatibility asset must not use immutable caching: %q", cache)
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

func TestReactChatPollingAndFriendsLoadingContracts(t *testing.T) {
	_, testFile, _, ok := runtime.Caller(0)
	if !ok {
		t.Fatal("cannot locate staticweb test file")
	}
	root := filepath.Join(filepath.Dir(testFile), "..", "..", "ui")
	read := func(path ...string) string {
		t.Helper()
		file := filepath.Join(append([]string{root}, path...)...)
		data, err := os.ReadFile(file)
		if err != nil {
			t.Fatalf("read %s: %v", file, err)
		}
		return string(data)
	}

	conversations := read("src", "features", "chat", "hooks", "useChatConversations.ts")
	messages := read("src", "features", "chat", "hooks", "useChatMessages.ts")
	friends := read("src", "features", "friends", "hooks", "useFriends.ts")
	appSource := read("legacy", "retired", "app.js")
	if _, err := os.Stat(filepath.Join(root, "legacy", "chat.js")); !os.IsNotExist(err) {
		t.Fatal("legacy chat.js must be removed after the React migration")
	}
	for _, marker := range []string{"queryKey: chatConversationsKey", "refetchInterval: enabled ? 5_000 : false", "refetchIntervalInBackground: false"} {
		if !strings.Contains(conversations, marker) {
			t.Fatalf("React conversation polling missing %q", marker)
		}
	}
	for _, marker := range []string{"queryKey: chatMessagesKey(conversationId)", "refetchInterval: enabled && conversationId ? 3_000 : false", "chatApi.messages(conversationId!)"} {
		if !strings.Contains(messages, marker) {
			t.Fatalf("React message polling missing %q", marker)
		}
	}
	if strings.Contains(messages, "chatApi.conversations") {
		t.Fatal("message polling must not reload the conversations endpoint")
	}
	for _, marker := range []string{"queryKey: friendsQueryKey", "refetchInterval: 10_000", "refetchIntervalInBackground: false", "staleTime: 5_000"} {
		if !strings.Contains(friends, marker) {
			t.Fatalf("React Friends presence polling missing %q", marker)
		}
	}
	for _, forbidden := range []string{"let friendsRequest = null;", "let friendsLoaded = false;", "function loadInitialFriends()", "function loadFriends("} {
		if strings.Contains(appSource, forbidden) {
			t.Fatalf("legacy app still contains Friends loader ownership %q", forbidden)
		}
	}
}

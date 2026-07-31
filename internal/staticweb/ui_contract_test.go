package staticweb

import (
	"encoding/json"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"testing"
)

var (
	i18nTextKeyPattern    = regexp.MustCompile(`data-i18n="([^"]+)"`)
	i18nAttrsPattern      = regexp.MustCompile(`data-i18n-attrs="([^"]+)"`)
	i18nJavaScriptPattern = regexp.MustCompile(`(?:tr|translate|chatTr)\(\s*['"]([A-Za-z0-9_.-]+)['"]`)
)

func uiRootForTest(t *testing.T) string {
	t.Helper()
	_, testFile, _, ok := runtime.Caller(0)
	if !ok {
		t.Fatal("cannot locate UI contract test")
	}
	return filepath.Join(filepath.Dir(testFile), "..", "..", "ui", "legacy")
}

func readUIFile(t *testing.T, root, name string) string {
	t.Helper()
	data, err := os.ReadFile(filepath.Join(root, name))
	if err != nil {
		t.Fatalf("read %s: %v", name, err)
	}
	return string(data)
}

func readRetiredLegacyApp(t *testing.T) string {
	t.Helper()
	return readUIFile(t, filepath.Join(uiRootForTest(t), "retired"), "app.js")
}

func readRetiredLegacyIndex(t *testing.T) string {
	t.Helper()
	return readUIFile(t, filepath.Join(uiRootForTest(t), "retired"), "index.html")
}

func readRetiredLegacyLogin(t *testing.T, name string) string {
	t.Helper()
	return readUIFile(t, filepath.Join(uiRootForTest(t), "retired"), name)
}

func retiredLegacyHTMLFiles(t *testing.T) []string {
	t.Helper()
	root := filepath.Join(uiRootForTest(t), "retired")
	entries, err := os.ReadDir(root)
	if err != nil {
		t.Fatalf("read retired UI snapshots: %v", err)
	}
	files := make([]string, 0, len(entries))
	for _, entry := range entries {
		if !entry.IsDir() && filepath.Ext(entry.Name()) == ".html" {
			files = append(files, entry.Name())
		}
	}
	return files
}

func TestLegacyAppAssetIsRetired(t *testing.T) {
	legacyRoot := uiRootForTest(t)
	active := filepath.Join(legacyRoot, "app.js")
	if _, err := os.Stat(active); !os.IsNotExist(err) {
		t.Fatalf("active legacy app.js must be retired: %s", active)
	}
	retired := readRetiredLegacyApp(t)
	if !strings.Contains(retired, "RemoteeLegacyBootstrap") {
		t.Fatal("retired app.js must preserve migration history")
	}
	vite := readUIFile(t, reactUIRoot(t), "vite.config.ts")
	index := readRetiredLegacyIndex(t)
	for name, source := range map[string]string{"vite.config.ts": vite, "legacy index": index} {
		if strings.Contains(source, "/assets/app.js") || strings.Contains(source, "'app.js'") {
			t.Fatalf("%s still publishes the retired app.js asset", name)
		}
	}
}

func TestLegacyIndexAssetIsRetired(t *testing.T) {
	legacyRoot := uiRootForTest(t)
	active := filepath.Join(legacyRoot, "index.html")
	if _, err := os.Stat(active); !os.IsNotExist(err) {
		t.Fatalf("active legacy index must be retired: %s", active)
	}
	retired := readRetiredLegacyIndex(t)
	if !strings.Contains(retired, `id="app-shell"`) {
		t.Fatal("retired index.html must preserve migration history")
	}
	bootstrap := readUIFile(t, filepath.Join(reactUIRoot(t), "src", "features", "legacy"), "LegacyApplication.tsx")
	vite := readUIFile(t, reactUIRoot(t), "vite.config.ts")
	for _, forbidden := range []string{"legacy/index.html?raw", "extractLegacySurfaces", "legacySurfaces", "data-react-legacy-surfaces", "dangerouslySetInnerHTML"} {
		if strings.Contains(bootstrap, forbidden) {
			t.Fatalf("authenticated bootstrap still parses the retired index via %q", forbidden)
		}
	}
	if strings.Contains(vite, "legacy-index.html") || strings.Contains(vite, "resolve(legacyRoot, 'index.html')") {
		t.Fatal("Vite still publishes the retired legacy index")
	}
}

func TestLegacyLoginAssetsAreRetired(t *testing.T) {
	legacyRoot := uiRootForTest(t)
	for _, name := range []string{"login.html", "login.js", "login.css"} {
		active := filepath.Join(legacyRoot, name)
		if _, err := os.Stat(active); !os.IsNotExist(err) {
			t.Fatalf("active legacy login asset must be retired: %s", active)
		}
	}
	for name, marker := range map[string]string{
		"login.html": `id="login-form"`,
		"login.js":   "rememberLoginStorageKey",
		"login.css":  ".login-card",
	} {
		if !strings.Contains(readRetiredLegacyLogin(t, name), marker) {
			t.Fatalf("retired %s must preserve migration history marker %q", name, marker)
		}
	}
	vite := readUIFile(t, reactUIRoot(t), "vite.config.ts")
	for _, forbidden := range []string{"legacy-login.html", "'login.js'", "'login.css'", "resolve(legacyRoot, 'login.html')"} {
		if strings.Contains(vite, forbidden) {
			t.Fatalf("Vite still publishes retired login asset via %q", forbidden)
		}
	}
	for _, marker := range []string{"activeLegacyAssetPaths", "activeLegacyAssetPaths.has(decoded)"} {
		if !strings.Contains(vite, marker) {
			t.Fatalf("Vite dev compatibility server must enforce the publication allowlist via %q", marker)
		}
	}
}

func TestLegacyFilesScreenIsRetired(t *testing.T) {
	legacyRoot := uiRootForTest(t)
	active := filepath.Join(legacyRoot, "screens", "files.html")
	if _, err := os.Stat(active); !os.IsNotExist(err) {
		t.Fatalf("active legacy Files screen must be retired: %s", active)
	}
	retired := filepath.Join(legacyRoot, "retired", "files.html")
	if _, err := os.Stat(retired); err != nil {
		t.Fatalf("retired Files screen must remain available for migration history: %v", err)
	}
	app := readRetiredLegacyApp(t)
	for _, forbidden := range []string{"/assets/screens/files.html", "file-share-history-modal", "share-modal", "data-file-share", "/api/file-shares"} {
		if strings.Contains(app, forbidden) {
			t.Errorf("legacy Files runtime still contains retired ownership %q", forbidden)
		}
	}
}

func TestReactFilesOverlaysAreNotMountedInLegacyIndex(t *testing.T) {
	index := readRetiredLegacyIndex(t)
	for _, forbidden := range []string{"file-share-history-modal", "share-modal", "file-info-modal", "file-text-modal", "file-video-viewer-modal", "command-palette-backdrop"} {
		if strings.Contains(index, `id="`+forbidden+`"`) {
			t.Errorf("legacy index must not eagerly mount React overlay %q", forbidden)
		}
	}
}

func TestCommandPaletteIsOwnedByReactQuery(t *testing.T) {
	legacyRoot := uiRootForTest(t)
	reactRoot := reactUIRoot(t)
	featureRoot := filepath.Join(reactRoot, "src", "features", "command-palette")
	component := readUIFile(t, featureRoot, "CommandPalette.tsx")
	api := readUIFile(t, featureRoot, "command-palette-api.ts")
	model := readUIFile(t, featureRoot, "command-palette-model.ts")
	hook := readUIFile(t, filepath.Join(featureRoot, "hooks"), "useCommandPalette.ts")
	css := readUIFile(t, featureRoot, "command-palette.css")
	legacyIndex := readRetiredLegacyIndex(t)
	legacyApp := readRetiredLegacyApp(t)
	legacyStyles := readUIFile(t, legacyRoot, "styles.css")
	legacyApplication := readUIFile(t, filepath.Join(reactRoot, "src", "features", "legacy"), "LegacyApplication.tsx")
	vite := readUIFile(t, reactRoot, "vite.config.ts")

	for _, marker := range []string{"useCommandPalette", "useI18n", `role="dialog"`, `aria-modal="true"`, `data-i18n-ignore="true"`, "event.ctrlKey || event.metaKey", "setDebouncedQuery", "300", "window.RemoteeCommandPalette", "command-palette-confirm", "previousFocus.current"} {
		if !strings.Contains(component, marker) {
			t.Errorf("React Command Palette missing %q", marker)
		}
	}
	for _, endpoint := range []string{"/api/docker/containers", "/api/profiles", "/api/chat/conversations", "/api/audit", "/api/files/search"} {
		if !strings.Contains(api, endpoint) {
			t.Errorf("typed Command Palette API missing %q", endpoint)
		}
	}
	for _, marker := range []string{"CommandPaletteResult", "commandScore", "normalizeCommandText", "groupCommandResults"} {
		if !strings.Contains(model, marker) {
			t.Errorf("Command Palette model missing %q", marker)
		}
	}
	for _, marker := range []string{"useQuery", "staleTime", "signal", "containerCommand", "shareCommand", "bridge?.shareFile", "bridge?.containerAction"} {
		if !strings.Contains(hook, marker) {
			t.Errorf("Command Palette hook missing %q", marker)
		}
	}
	for _, marker := range []string{".command-palette-backdrop", "body.command-palette-open", "@media", "prefers-reduced-motion"} {
		if !strings.Contains(css, marker) {
			t.Errorf("React Command Palette CSS missing %q", marker)
		}
	}
	for _, forbidden := range []string{"commandPaletteLanguage()", "remotee-language-change"} {
		if strings.Contains(component, forbidden) {
			t.Errorf("React Command Palette still duplicates language state via %q", forbidden)
		}
	}
	for _, forbidden := range []string{"/assets/command-palette.js", `id="command-palette-backdrop"`} {
		if strings.Contains(legacyIndex, forbidden) || strings.Contains(legacyApplication, forbidden) || strings.Contains(vite, forbidden) {
			t.Errorf("active compatibility layer still contains Command Palette ownership %q", forbidden)
		}
	}
	for _, forbidden := range []string{".command-palette-backdrop", ".command-palette-result", "openShareModal("} {
		if strings.Contains(legacyStyles, forbidden) || strings.Contains(legacyApp, forbidden) {
			t.Errorf("legacy runtime still contains retired Command Palette ownership %q", forbidden)
		}
	}
	if _, err := os.Stat(filepath.Join(legacyRoot, "command-palette.js")); !os.IsNotExist(err) {
		t.Fatal("active legacy Command Palette script must be retired")
	}
	if _, err := os.Stat(filepath.Join(legacyRoot, "retired", "command-palette.js")); err != nil {
		t.Fatal("retired Command Palette script must remain available for migration history")
	}
}

func TestFeedbackRuntimeIsOwnedByReact(t *testing.T) {
	legacyRoot := uiRootForTest(t)
	reactRoot := reactUIRoot(t)
	legacyIndex := readRetiredLegacyIndex(t)
	legacyStyles := readUIFile(t, legacyRoot, "styles.css")
	legacyApplication := readUIFile(t, filepath.Join(reactRoot, "src", "features", "legacy"), "LegacyApplication.tsx")
	vite := readUIFile(t, reactRoot, "vite.config.ts")
	provider := readUIFile(t, filepath.Join(reactRoot, "src", "features", "feedback"), "FeedbackProvider.tsx")
	modalHost := readUIFile(t, filepath.Join(reactRoot, "src", "features", "feedback"), "modal-host.ts")
	feedbackCSS := readUIFile(t, filepath.Join(reactRoot, "src", "features", "feedback"), "feedback.css")

	for _, marker := range []string{"FeedbackProvider", "window.RemoteeUIFeedback", "window.systemToast", "window.systemConfirm", "window.systemPrompt", "id=\"toast-region\"", "id=\"system-dialog-backdrop\"", "dialogQueueRef", "previousFocus", "event.key === 'Escape'", "event.key === 'Tab'"} {
		if !strings.Contains(provider, marker) {
			t.Errorf("React Feedback Provider missing %q", marker)
		}
	}
	for _, marker := range []string{"modalHostState", "modalFocusableSelector", "RemoteeModalHostApi", "domain-modal-open", "previousFocus", "data-modal-host"} {
		if !strings.Contains(modalHost, marker) {
			t.Errorf("typed React modal host missing %q", marker)
		}
	}
	for _, marker := range []string{".toast-region", ".system-dialog-backdrop", "body.system-dialog-open", "toast-progress", "system-dialog-field"} {
		if !strings.Contains(feedbackCSS, marker) {
			t.Errorf("React feedback CSS missing %q", marker)
		}
	}
	for _, forbidden := range []string{"/assets/ui-feedback.js", "id=\"toast-region\""} {
		if strings.Contains(legacyIndex, forbidden) || strings.Contains(legacyApplication, forbidden) || strings.Contains(vite, forbidden) {
			t.Errorf("legacy feedback ownership still contains %q", forbidden)
		}
	}
	for _, forbidden := range []string{".toast-region", ".system-dialog-backdrop", "body.system-dialog-open"} {
		if strings.Contains(legacyStyles, forbidden) {
			t.Errorf("legacy styles still contain feedback ownership %q", forbidden)
		}
	}
	if !strings.Contains(legacyApplication, "<FeedbackProvider>") {
		t.Error("authenticated application must mount the React Feedback Provider")
	}
	if _, err := os.Stat(filepath.Join(legacyRoot, "ui-feedback.js")); !os.IsNotExist(err) {
		t.Fatal("active legacy feedback script must be retired")
	}
	if _, err := os.Stat(filepath.Join(legacyRoot, "retired", "ui-feedback.js")); err != nil {
		t.Fatal("retired feedback script must remain available for migration history")
	}
}

func TestUiPreferencesLifecycleIsOwnedByReact(t *testing.T) {
	reactRoot := reactUIRoot(t)
	featureRoot := filepath.Join(reactRoot, "src", "features", "preferences")
	provider := readUIFile(t, featureRoot, "UiPreferencesProvider.tsx")
	cache := readUIFile(t, featureRoot, "preferences-cache.ts")
	dom := readUIFile(t, featureRoot, "preferences-dom.ts")
	shell := readUIFile(t, filepath.Join(reactRoot, "src", "features", "shell"), "AuthenticatedShell.tsx")
	topbar := readUIFile(t, filepath.Join(reactRoot, "src", "features", "shell"), "Topbar.tsx")
	settingsHook := readUIFile(t, filepath.Join(reactRoot, "src", "features", "settings", "hooks"), "useSettingsPreferences.ts")
	notifications := readUIFile(t, filepath.Join(reactRoot, "src", "features", "notifications"), "NotificationProvider.tsx")
	legacy := readRetiredLegacyApp(t)
	compatibility := readUIFile(t, filepath.Join(reactRoot, "src", "features", "legacy"), "CompatibilityBridge.tsx")

	for _, marker := range []string{"useSettings", "settingsApi.update", "loadCachedPreferences", "persistCachedPreferences", "applyPreferencesToDocument", "broadcastPreferences", "window.RemoteePreferences", "prefers-color-scheme: dark", "350"} {
		if !strings.Contains(provider, marker) {
			t.Errorf("React UI Preferences Provider missing %q", marker)
		}
	}
	for _, marker := range []string{"remotee-ui-settings", "remotee-ui-settings-owner", "remotee-language", "remotee-theme", "accountStorageKey", "SameSite=Lax"} {
		if !strings.Contains(cache, marker) {
			t.Errorf("UI Preferences cache missing %q", marker)
		}
	}
	for _, marker := range []string{"root.dataset.theme", "root.dataset.accent", "root.dataset.density", "root.dataset.fontSize", "root.dataset.reduceMotion", "root.dataset.contacts", "--primary", "theme-color", "RemoteeFriends", "remotee-ui-settings-change"} {
		if !strings.Contains(dom, marker) {
			t.Errorf("UI Preferences DOM owner missing %q", marker)
		}
	}
	if !strings.Contains(shell, "<UiPreferencesProvider") {
		t.Error("authenticated shell must mount UiPreferencesProvider")
	}
	for _, forbidden := range []string{"remotee-i18n-ready"} {
		if strings.Contains(provider, forbidden) {
			t.Errorf("UI Preferences Provider still owns i18n readiness via %q", forbidden)
		}
	}
	for _, forbidden := range []string{"RemoteeI18n", "root.dataset.language", "root.lang"} {
		if strings.Contains(dom, forbidden) {
			t.Errorf("UI Preferences DOM owner still owns language via %q", forbidden)
		}
	}
	for _, marker := range []string{"useUiPreferences", "uiPreferences.toggleTheme", `id="theme-toggle"`, "aria-pressed={dark}"} {
		if !strings.Contains(topbar, marker) {
			t.Errorf("React Topbar theme control missing %q", marker)
		}
	}
	for _, marker := range []string{"RemoteePreferences?.get", "RemoteePreferences?.preview"} {
		if !strings.Contains(settingsHook, marker) {
			t.Errorf("Settings hook missing React preferences adapter %q", marker)
		}
	}
	if !strings.Contains(notifications, "useUiPreferences") {
		t.Error("Notification Provider must consume the React preferences context")
	}
	for _, forbidden := range []string{"normalizeUiSettings", "loadUiSettings", "persistUiSettings", "cachedUiSettingsForUser", "scheduleUserPreferencesSave", "applyTheme(", "applyUiSettings(", "userSettingsSaveTimer", "accentPalettes", "/api/settings/preferences", "prefers-color-scheme: dark", "$('#theme-toggle').addEventListener"} {
		if strings.Contains(legacy, forbidden) {
			t.Errorf("legacy app still contains UI Preferences ownership %q", forbidden)
		}
	}
	for _, delegate := range []string{"toggleTheme: () => window.RemoteePreferences?.toggleTheme()", "getUiSettings: () => window.RemoteePreferences?.get()", "window.RemoteePreferences?.preview"} {
		if !strings.Contains(compatibility, delegate) {
			t.Errorf("typed compatibility bridge missing preferences delegate %q", delegate)
		}
	}
}

func TestAuthenticatedI18nLifecycleIsOwnedByReact(t *testing.T) {
	legacyRoot := uiRootForTest(t)
	reactRoot := reactUIRoot(t)
	provider := readUIFile(t, filepath.Join(reactRoot, "src", "features", "i18n"), "I18nProvider.tsx")
	shell := readUIFile(t, filepath.Join(reactRoot, "src", "features", "shell"), "AuthenticatedShell.tsx")
	sidebar := readUIFile(t, filepath.Join(reactRoot, "src", "features", "shell"), "Sidebar.tsx")
	topbar := readUIFile(t, filepath.Join(reactRoot, "src", "features", "shell"), "Topbar.tsx")
	navigation := readUIFile(t, filepath.Join(reactRoot, "src", "features", "shell"), "NavigationProvider.tsx")
	commandPalette := readUIFile(t, filepath.Join(reactRoot, "src", "features", "command-palette"), "CommandPalette.tsx")
	legacyApplication := readUIFile(t, filepath.Join(reactRoot, "src", "features", "legacy"), "LegacyApplication.tsx")
	preferencesDOM := readUIFile(t, filepath.Join(reactRoot, "src", "features", "preferences"), "preferences-dom.ts")
	engine := readUIFile(t, legacyRoot, "i18n.js")
	login := readUIFile(t, filepath.Join(reactRoot, "src", "features", "login"), "LoginPage.tsx")

	for _, marker := range []string{
		"useUiPreferences", "runtime.setLanguage(language, { persist: false })", "#app-shell",
		"new MutationObserver", "window.queueMicrotask", "runtime.translate", "useI18n",
	} {
		if !strings.Contains(provider, marker) {
			t.Errorf("React i18n provider missing %q", marker)
		}
	}
	for _, forbidden := range []string{"document.documentElement", "observer.observe(document", "remotee-language-change", "remotee-i18n-ready"} {
		if strings.Contains(provider, forbidden) {
			t.Errorf("React i18n provider exceeds authenticated shell ownership via %q", forbidden)
		}
	}
	for _, marker := range []string{"<I18nProvider", "useI18n"} {
		if !strings.Contains(shell, marker) {
			t.Errorf("authenticated shell missing React i18n ownership %q", marker)
		}
	}
	for name, source := range map[string]string{"Sidebar": sidebar, "Topbar": topbar} {
		if !strings.Contains(source, "useI18n") {
			t.Errorf("%s must consume the React i18n context", name)
		}
		for _, forbidden := range []string{"data-i18n=", "data-i18n-attrs"} {
			if strings.Contains(source, forbidden) {
				t.Errorf("%s still delegates core shell translation through %q", name, forbidden)
			}
		}
	}
	for _, marker := range []string{"useI18n", "[language, refresh]"} {
		if !strings.Contains(navigation, marker) {
			t.Errorf("React navigation language refresh missing %q", marker)
		}
	}
	for _, forbidden := range []string{"remotee-language-change", "remotee-i18n-ready"} {
		if strings.Contains(navigation, forbidden) {
			t.Errorf("React navigation still duplicates language events via %q", forbidden)
		}
	}
	if !strings.Contains(commandPalette, "useI18n") || strings.Contains(commandPalette, "commandPaletteLanguage()") || strings.Contains(commandPalette, "remotee-language-change") {
		t.Error("Command Palette must consume React language context without a duplicate event-backed language state")
	}
	for _, marker := range []string{"i18nScripts", "loadI18nRuntime", "i18nReady", "/assets/i18n-catalog.js", "/assets/i18n.js"} {
		if !strings.Contains(legacyApplication, marker) {
			t.Errorf("authenticated bootstrap missing i18n sequencing %q", marker)
		}
	}
	for _, forbidden := range []string{"/assets/app.js", "loadLegacyRuntime", "RemoteeLegacyBootstrap", "RemoteeLegacyRuntimeLoaded"} {
		if strings.Contains(legacyApplication, forbidden) {
			t.Errorf("authenticated bootstrap still loads legacy runtime via %q", forbidden)
		}
	}
	for _, marker := range []string{"function translate(root = document)", "function syncDocumentLanguage", "remotee-language-change", "remotee-i18n-ready"} {
		if !strings.Contains(engine, marker) {
			t.Errorf("legacy i18n compatibility engine missing %q", marker)
		}
	}
	for _, forbidden := range []string{"new MutationObserver", "pendingMutation", "requestAnimationFrame(flushMutationTranslations)", "translate(document)", "startObserver", "observer.observe(document.documentElement"} {
		if strings.Contains(engine, forbidden) {
			t.Errorf("legacy i18n engine still owns global translation lifecycle %q", forbidden)
		}
	}
	for _, marker := range []string{"const [language, setLanguage]", "document.documentElement.lang = language", "window.localStorage.setItem('remotee-language', language)", `<option value="vi">`, `<option value="en">`} {
		if !strings.Contains(login, marker) {
			t.Errorf("React login language ownership missing %q", marker)
		}
	}
	for _, forbidden := range []string{"RemoteeI18n", "data-i18n", "remotee-language-change"} {
		if strings.Contains(login, forbidden) {
			t.Errorf("React login still depends on legacy i18n lifecycle via %q", forbidden)
		}
	}
	for _, forbidden := range []string{"RemoteeI18n", "root.dataset.language", "root.lang"} {
		if strings.Contains(preferencesDOM, forbidden) {
			t.Errorf("preferences DOM still owns language lifecycle %q", forbidden)
		}
	}
}

func TestNavigationLifecycleIsOwnedByReact(t *testing.T) {
	reactRoot := reactUIRoot(t)
	shellRoot := filepath.Join(reactRoot, "src", "features", "shell")
	provider := readUIFile(t, shellRoot, "NavigationProvider.tsx")
	lifecycle := readUIFile(t, shellRoot, "screen-lifecycle.ts")
	navigation := readUIFile(t, shellRoot, "navigation.ts")
	shell := readUIFile(t, shellRoot, "AuthenticatedShell.tsx")
	topbar := readUIFile(t, shellRoot, "Topbar.tsx")
	notifications := readUIFile(t, filepath.Join(reactRoot, "src", "features", "notifications"), "NotificationProvider.tsx")
	legacy := readRetiredLegacyApp(t)
	legacyApplication := readUIFile(t, filepath.Join(reactRoot, "src", "features", "legacy"), "LegacyApplication.tsx")

	for _, marker := range []string{
		"window.RemoteeNavigation", "window.addEventListener('popstate'", "document.addEventListener('click'",
		"remotee-navigation-change", "closeScreenModalHosts", "RemoteeModalHost?.closeHost", "history.pushState", "history.replaceState",
		"routeFromLocation", "routeForScreen", "mountScreen", "unmountScreen", "refreshScreen",
	} {
		if !strings.Contains(provider, marker) {
			t.Errorf("React Navigation Provider missing %q", marker)
		}
	}
	for _, marker := range []string{
		"ScreenLifecycleAdapter", "case 'dashboard': adapter.mountDashboard", "case 'files': adapter.mountFiles",
		"case 'profile': adapter.mountProfile", "case 'security': adapter.mountSecurity",
		"case 'dashboard': adapter.unmountDashboard", "case 'files': adapter.unmountFiles",
		"case 'dashboard': await adapter.refreshDashboard", "case 'security': await adapter.refreshSecurity",
	} {
		if !strings.Contains(lifecycle, marker) {
			t.Errorf("typed screen lifecycle missing %q", marker)
		}
	}
	for _, marker := range []string{"ScreenRoute", "NavigationOptions", "routeFromLocation", "routeForScreen", "pathForRoute", "canOpenScreen", "screenHeadings"} {
		if !strings.Contains(navigation, marker) {
			t.Errorf("typed navigation model missing %q", marker)
		}
	}
	for _, marker := range []string{"<NavigationProvider", "screens={screens}", "useNavigation", "registerScreenHost"} {
		if !strings.Contains(shell, marker) {
			t.Errorf("authenticated shell missing React navigation ownership %q", marker)
		}
	}
	for _, marker := range []string{"heading.kickerKey", "heading.titleKey", `id="page-kicker"`, `id="page-title"`} {
		if !strings.Contains(topbar, marker) {
			t.Errorf("React Topbar heading ownership missing %q", marker)
		}
	}
	if !strings.Contains(notifications, "useNavigation") {
		t.Error("Notification Provider must consume the React navigation context")
	}
	for _, forbidden := range []string{"window.addEventListener('popstate'", "remotee-navigation-change"} {
		if strings.Contains(notifications, forbidden) {
			t.Errorf("Notification Provider still duplicates route state via %q", forbidden)
		}
	}
	for _, forbidden := range []string{
		"const screenDefinitions", "function screenFromPath", "window.addEventListener('popstate'",
		"const nav = event.target.closest('[data-screen]')", "function loadScreenStyle", "function loadScreenScript",
		"ensureScreenStyles(screen)", "ensureScreenScripts(screen)", "mountReactScreen", "screenVersion",
		"RemoteeReactScreens?.unmountDashboard", "RemoteeReactScreens?.unmountFiles",
	} {
		if strings.Contains(legacy, forbidden) {
			t.Errorf("legacy app still owns navigation or screen lifecycle %q", forbidden)
		}
	}
	for _, forbidden := range []string{"RemoteeLegacyScreenAdapter", "beforeUnmountLegacyScreen", "syncLegacyRoute", "handleLegacyLocationChange"} {
		if strings.Contains(provider, forbidden) || strings.Contains(legacyApplication, forbidden) {
			t.Errorf("authenticated React runtime still depends on legacy navigation adapter %q", forbidden)
		}
	}
	for _, marker := range []string{"reactScreens", "screens={reactScreens}", "window.RemoteeReactScreens = reactScreens"} {
		if !strings.Contains(legacyApplication, marker) {
			t.Errorf("React application screen adapter missing %q", marker)
		}
	}
}

func TestNotificationsAndHealthMonitoringAreOwnedByReactQuery(t *testing.T) {
	legacyRoot := uiRootForTest(t)
	reactRoot := reactUIRoot(t)
	featureRoot := filepath.Join(reactRoot, "src", "features", "notifications")
	provider := readUIFile(t, featureRoot, "NotificationProvider.tsx")
	component := readUIFile(t, featureRoot, "NotificationCenter.tsx")
	api := readUIFile(t, featureRoot, "notification-api.ts")
	model := readUIFile(t, featureRoot, "notification-model.ts")
	styles := readUIFile(t, featureRoot, "notifications.css")
	shell := readUIFile(t, filepath.Join(reactRoot, "src", "features", "shell"), "AuthenticatedShell.tsx")
	legacyApp := readRetiredLegacyApp(t)
	compatibility := readUIFile(t, filepath.Join(reactRoot, "src", "features", "legacy"), "CompatibilityBridge.tsx")
	legacyIndex := readRetiredLegacyIndex(t)
	legacyStyles := readUIFile(t, legacyRoot, "styles.css")

	for _, marker := range []string{"useQuery", "notificationApi.health", "refetchInterval", "refetchIntervalInBackground", "window.RemoteeNotifications", "useNavigation", "useUiPreferences", "remotee-react-chat-open-pip", "persistNotificationState"} {
		if !strings.Contains(provider, marker) {
			t.Errorf("React Notification Provider missing %q", marker)
		}
	}
	for _, marker := range []string{"data-react-notification-center", "data-react-health-status", `id="notification-button"`, `id="notification-panel"`, `id="notification-list"`, "notification-show-all", "data-notification-pin"} {
		if !strings.Contains(component, marker) {
			t.Errorf("React Notification Center missing %q", marker)
		}
	}
	for _, endpoint := range []string{"/api/dashboard", "/api/system/metrics"} {
		if !strings.Contains(api, endpoint) {
			t.Errorf("typed notification health API missing %q", endpoint)
		}
	}
	for _, marker := range []string{"notificationReducer", "createNotificationState", "persistNotificationState", "transitionCondition", "metricConditionLevel", "notificationMaxItems", "remotee-notifications", "primary-network", "metrics-connection"} {
		if !strings.Contains(model, marker) {
			t.Errorf("notification model missing %q", marker)
		}
	}
	for _, marker := range []string{".notification-center", ".notification-panel", ".notification-item", ".notification-item.notification-chat", `:root[data-theme="dark"]`, "@media (max-width: 900px)"} {
		if !strings.Contains(styles, marker) {
			t.Errorf("React Notification Center CSS missing %q", marker)
		}
	}
	if !strings.Contains(shell, "<NotificationProvider") {
		t.Error("authenticated shell must mount NotificationProvider")
	}
	for _, forbidden := range []string{"notificationStorageKey", "renderNotifications", "startHealthNotificationPolling", "monitorSystemNotifications", "monitorDockerNotifications", "notificationConditions", "notificationOpen", "state.notifications", "healthNotificationTimer"} {
		if strings.Contains(legacyApp, forbidden) {
			t.Errorf("legacy app still contains Notification Center ownership %q", forbidden)
		}
	}
	for _, bridge := range []string{"RemoteeNotifications?.notifyChat", "RemoteeNotifications?.reportDocker", "RemoteeNotifications?.reportMetrics", "RemoteeNotifications?.reportMetricsError"} {
		if !strings.Contains(compatibility, bridge) {
			t.Errorf("typed compatibility bridge missing %q", bridge)
		}
	}
	if strings.Contains(legacyIndex, `id="notification-center"`) {
		t.Error("legacy index must not mount Notification Center markup")
	}
	for _, forbidden := range []string{".notification-center {", ".notification-panel {", ".notification-item {", ".notification-pin {"} {
		if strings.Contains(legacyStyles, forbidden) {
			t.Errorf("legacy styles still contain Notification Center ownership %q", forbidden)
		}
	}
}

func TestFriendsAndPresenceAreOwnedByReactQuery(t *testing.T) {
	legacyRoot := uiRootForTest(t)
	reactRoot := reactUIRoot(t)
	featureRoot := filepath.Join(reactRoot, "src", "features", "friends")
	provider := readUIFile(t, featureRoot, "FriendsProvider.tsx")
	api := readUIFile(t, featureRoot, "friends-api.ts")
	model := readUIFile(t, featureRoot, "friends-model.ts")
	query := readUIFile(t, filepath.Join(featureRoot, "hooks"), "useFriends.ts")
	mutations := readUIFile(t, filepath.Join(featureRoot, "hooks"), "useFriendMutations.ts")
	quick := readUIFile(t, filepath.Join(featureRoot, "components"), "FriendsQuickCenter.tsx")
	sidebar := readUIFile(t, filepath.Join(featureRoot, "components"), "FriendsSidebar.tsx")
	styles := readUIFile(t, featureRoot, "friends.css")
	shell := readUIFile(t, filepath.Join(reactRoot, "src", "features", "shell"), "AuthenticatedShell.tsx")
	membersActions := readUIFile(t, filepath.Join(reactRoot, "src", "features", "members", "hooks"), "useMemberActions.ts")
	profileActions := readUIFile(t, filepath.Join(reactRoot, "src", "features", "profile", "hooks"), "useProfileFriendship.ts")
	legacyApp := readRetiredLegacyApp(t)
	compatibility := readUIFile(t, filepath.Join(reactRoot, "src", "features", "legacy"), "CompatibilityBridge.tsx")
	legacyIndex := readRetiredLegacyIndex(t)
	legacyCSS := readUIFile(t, legacyRoot, "styles.css") + readUIFile(t, legacyRoot, "shell.css") + readUIFile(t, legacyRoot, "motion.css") + readUIFile(t, legacyRoot, "quality.css")

	for _, marker := range []string{"useFriends", "useFriendMutations", "window.RemoteeFriends", "friends-sidebar-open", "markAcceptancesRead", "event.key !== 'Escape'", "useChatShell"} {
		if !strings.Contains(provider, marker) {
			t.Errorf("React Friends Provider missing %q", marker)
		}
	}
	for _, endpoint := range []string{"/api/chat/friends", "/api/friends/requests", "/api/friends/notifications/read", "/api/friends/notifications/", "/api/chat/presence"} {
		if !strings.Contains(api, endpoint) {
			t.Errorf("typed Friends API missing %q", endpoint)
		}
	}
	for _, marker := range []string{"visibleFriendAcceptances", "friendAcceptanceLifetimeMs", "sortedFriends", "recentFriends", "friendsUnreadCount", "friendPresenceLabel"} {
		if !strings.Contains(model, marker) {
			t.Errorf("Friends model missing %q", marker)
		}
	}
	for _, marker := range []string{"useQuery", "friendsQueryKey", "refetchInterval: 10_000", "refetchIntervalInBackground: false", "staleTime: 5_000"} {
		if !strings.Contains(query, marker) {
			t.Errorf("Friends polling query missing %q", marker)
		}
	}
	for _, marker := range []string{"useMutation", "cancelQueries", "setQueryData", "invalidateQueries", "markNotificationsRead", "dismissNotification", "updatePresence"} {
		if !strings.Contains(mutations, marker) {
			t.Errorf("Friends mutations missing %q", marker)
		}
	}
	for _, marker := range []string{`id="friends-quick-center"`, `id="friends-sidebar-button"`, "FriendRequestItem", "FriendAcceptanceItem", "FriendPerson", "data-open-friends-sidebar"} {
		if !strings.Contains(quick, marker) {
			t.Errorf("React Friends quick center missing %q", marker)
		}
	}
	for _, marker := range []string{"data-react-friends=\"true\"", `id="friends-sidebar"`, `id="friends-search"`, `id="activity-visibility-toggle"`, "FriendRequestItem", "FriendAcceptanceItem", "FriendPerson"} {
		if !strings.Contains(sidebar, marker) {
			t.Errorf("React Friends sidebar missing %q", marker)
		}
	}
	for _, marker := range []string{".friends-sidebar", ".friends-quick-list", ".friend-request-item", ".friend-acceptance-item", ".presence-switch", "body.friends-sidebar-open", "@media print", "forced-colors"} {
		if !strings.Contains(styles, marker) {
			t.Errorf("React Friends CSS missing %q", marker)
		}
	}
	if !strings.Contains(shell, "<FriendsProvider") || !strings.Contains(shell, "<FriendsSidebar") {
		t.Error("authenticated shell must mount the Friends Provider and Sidebar")
	}
	for _, marker := range []string{"friendsQueryKey", "invalidateQueries"} {
		if !strings.Contains(membersActions, marker) || !strings.Contains(profileActions, marker) {
			t.Errorf("Members/Profile friendship mutations must invalidate Friends cache via %q", marker)
		}
	}
	for _, forbidden := range []string{"friendsRequest", "friendsLoaded", "friendsQuickOpen", "presenceUpdateInFlight", "presenceRevision", "friendActionsInFlight", "renderFriends", "loadFriends", "updateActivityVisibility", "state.friends", "friendAcceptances", "friendsSidebarOpen"} {
		if strings.Contains(legacyApp, forbidden) {
			t.Errorf("legacy app still contains Friends/Presence ownership %q", forbidden)
		}
	}
	for _, adapter := range []string{"RemoteeFriends?.refresh"} {
		if !strings.Contains(compatibility, adapter) {
			t.Errorf("typed compatibility bridge missing Friends adapter %q", adapter)
		}
	}
	for _, id := range []string{"friends-quick-center", "friends-sidebar", "activity-visibility-toggle"} {
		if strings.Contains(legacyIndex, `id="`+id+`"`) {
			t.Errorf("legacy index must not mount Friends surface %q", id)
		}
	}
	for _, forbidden := range []string{".friends-sidebar", ".friends-quick", ".friend-item", ".friend-request", ".friend-acceptance", ".presence-dot", ".presence-switch", ".self-presence"} {
		if strings.Contains(legacyCSS, forbidden) {
			t.Errorf("legacy CSS still contains Friends/Presence ownership %q", forbidden)
		}
	}
	if _, err := os.Stat(filepath.Join(reactRoot, "src", "features", "shell", "FriendsSidebar.tsx")); !os.IsNotExist(err) {
		t.Fatal("old shell-only FriendsSidebar host must be removed")
	}
}

func TestReactFilesUsesTypedDialogHosts(t *testing.T) {
	root := filepath.Join(reactUIRoot(t), "src", "features", "files")
	dialog := readUIFile(t, filepath.Join(root, "components"), "FileWorkspaceDialog.tsx")
	sharing := readUIFile(t, filepath.Join(root, "sharing", "components"), "SharingOverlays.tsx")
	for _, marker := range []string{"role=\"dialog\"", "aria-modal=\"true\"", "file-workspace-dialog-open", "previousFocus?.focus()"} {
		if !strings.Contains(dialog, marker) {
			t.Errorf("React Files dialog host missing %q", marker)
		}
	}
	for _, marker := range []string{"CreateShareDialog", "ShareHistoryDialog"} {
		if !strings.Contains(sharing, marker) {
			t.Errorf("React sharing overlays missing %q", marker)
		}
	}
}

func TestPrivateDriveRuntimeIsRetiredFromLegacy(t *testing.T) {
	legacyRoot := uiRootForTest(t)
	reactRoot := reactUIRoot(t)
	app := readRetiredLegacyApp(t)
	vite := readUIFile(t, reactRoot, "vite.config.ts")
	for _, forbidden := range []string{"/assets/private-drive.js", "/assets/private-drive.css", "RemoteePrivateDrive", "mountFilesCompatibility"} {
		if strings.Contains(app, forbidden) || strings.Contains(vite, forbidden) {
			t.Errorf("legacy Private Drive ownership still contains %q", forbidden)
		}
	}
	for _, active := range []string{filepath.Join(legacyRoot, "private-drive.js"), filepath.Join(legacyRoot, "private-drive.css")} {
		if _, err := os.Stat(active); !os.IsNotExist(err) {
			t.Fatalf("legacy Private Drive asset must be retired: %s", active)
		}
	}
	if _, err := os.Stat(filepath.Join(legacyRoot, "retired", "private-drive.js")); err != nil {
		t.Fatal("retired Private Drive runtime must remain available for migration history")
	}
}

func TestDashboardIsOwnedByReactQuery(t *testing.T) {
	root := reactUIRoot(t)
	dashboard := readUIFile(t, filepath.Join(root, "src", "features", "dashboard"), "DashboardPage.tsx")
	telemetry := readUIFile(t, filepath.Join(root, "src", "features", "dashboard", "components"), "TelemetryPanels.tsx")
	api := readUIFile(t, filepath.Join(root, "src", "features", "dashboard"), "dashboard-api.ts")
	bridge := readUIFile(t, filepath.Join(root, "src", "features", "dashboard"), "dashboard-bridge.tsx")
	lifecycle := readUIFile(t, filepath.Join(root, "src", "features", "shell"), "screen-lifecycle.ts")
	legacy := readRetiredLegacyApp(t)

	for _, marker := range []string{"useQuery", "data-react-dashboard=\"true\"", "GaugeCard id=\"cpu\"", "GaugeCard id=\"memory\"", "GaugeCard id=\"disk-load\"", "GaugeCard id=\"disk-use\"", "MetricChart kind=\"resource\"", "dashboard-memory-value", "dashboard-disk-load-value", "dashboard-disk-use-value"} {
		if !strings.Contains(dashboard, marker) {
			t.Errorf("React Dashboard missing %q", marker)
		}
	}
	for _, marker := range []string{"function MetricChart", "kind=\"network\"", "function GaugeCard", "function NetworkPanel"} {
		if !strings.Contains(telemetry, marker) {
			t.Errorf("React Dashboard telemetry component missing %q", marker)
		}
	}
	for _, endpoint := range []string{"/api/dashboard", "/api/system/metrics", "/api/system/metrics/history", "/api/settings", "/api/docker/stacks", "/api/audit", "/api/system/operations"} {
		if !strings.Contains(api, endpoint) {
			t.Errorf("typed Dashboard API missing %q", endpoint)
		}
	}
	for _, marker := range []string{"createRoot", "QueryClientProvider", "DashboardPage", "invalidateQueries"} {
		if !strings.Contains(bridge, marker) {
			t.Errorf("Dashboard bridge missing %q", marker)
		}
	}
	for _, marker := range []string{"case 'dashboard': adapter.mountDashboard", "case 'dashboard': adapter.unmountDashboard", "case 'dashboard': await adapter.refreshDashboard"} {
		if !strings.Contains(lifecycle, marker) {
			t.Errorf("React Dashboard lifecycle missing %q", marker)
		}
	}
	for _, forbidden := range []string{"/assets/screens/dashboard.html", "/assets/dashboard.css", "function loadDashboard()", "function renderDashboardOperations()", "function loadSystemMetrics()"} {
		if strings.Contains(legacy, forbidden) {
			t.Errorf("legacy Dashboard implementation still contains %q", forbidden)
		}
	}
}

func TestContainersDomainIsOwnedByReactQuery(t *testing.T) {
	root := reactUIRoot(t)
	featureRoot := filepath.Join(root, "src", "features", "containers")
	page := readUIFile(t, featureRoot, "ContainersPage.tsx")
	api := readUIFile(t, featureRoot, "docker-api.ts")
	bridge := readUIFile(t, featureRoot, "containers-bridge.tsx")
	editor := readUIFile(t, featureRoot, "StackEditorModal.tsx")
	detail := readUIFile(t, featureRoot, "StackDetailModal.tsx")
	lifecycle := readUIFile(t, filepath.Join(root, "src", "features", "shell"), "screen-lifecycle.ts")
	legacy := readRetiredLegacyApp(t)

	for _, marker := range []string{"useQuery", "data-react-containers=\"true\"", "StackWorkspace", "ContainerWorkspace", "ImageWorkspace", "StackEditorModal", "StackDetailModal"} {
		if !strings.Contains(page, marker) {
			t.Errorf("React Containers page missing %q", marker)
		}
	}
	for _, endpoint := range []string{"/api/docker/stacks", "/api/docker/stacks/import", "/api/docker/containers", "/api/docker/images", "/actions/", "/rollback"} {
		if !strings.Contains(api, endpoint) {
			t.Errorf("typed Docker API missing %q", endpoint)
		}
	}
	for _, marker := range []string{"createRoot", "QueryClientProvider", "ContainersPage", "invalidateQueries", "runContainerAction", "openStack"} {
		if !strings.Contains(bridge, marker) {
			t.Errorf("Containers bridge missing %q", marker)
		}
	}
	for _, marker := range []string{"stack-editor-form", "stack-compose-yaml", "stack-secret-list", "generateStackCompose", "useMutation"} {
		if !strings.Contains(editor, marker) {
			t.Errorf("React Stack editor missing %q", marker)
		}
	}
	for _, marker := range []string{"stack-detail-modal", "stack-log-output", "stack-topology-svg", "stack-version-list", "rollbackStack", "deleteStack"} {
		if !strings.Contains(detail, marker) {
			t.Errorf("React Stack detail missing %q", marker)
		}
	}
	for _, marker := range []string{"case 'containers': adapter.mountContainers", "case 'containers': adapter.unmountContainers", "case 'containers': await adapter.refreshContainers"} {
		if !strings.Contains(lifecycle, marker) {
			t.Errorf("React Containers lifecycle missing %q", marker)
		}
	}
	for _, marker := range []string{"RemoteeReactScreens?.runContainerAction", "requestSecurityReauthentication: requestSecurityReauthenticationBridge"} {
		if !strings.Contains(legacy, marker) {
			t.Errorf("legacy Containers compatibility bridge missing %q", marker)
		}
	}
	for _, forbidden := range []string{"/assets/screens/containers.html", "/assets/docker-operations.css", "function renderStacks()", "function loadStacks()", "function renderContainers()", "function loadContainers()", "function renderImages()", "function loadImages()", "function openStackEditor()", "function openStackDetail()"} {
		if strings.Contains(legacy, forbidden) {
			t.Errorf("legacy Docker implementation still contains %q", forbidden)
		}
	}
}

func TestChatDomainIsOwnedByReactQuery(t *testing.T) {
	root := reactUIRoot(t)
	featureRoot := filepath.Join(root, "src", "features", "chat")
	componentsRoot := filepath.Join(featureRoot, "components")
	hooksRoot := filepath.Join(featureRoot, "hooks")
	page := readUIFile(t, featureRoot, "ChatPage.tsx")
	api := readUIFile(t, featureRoot, "chat-api.ts")
	bridge := readUIFile(t, featureRoot, "chat-bridge.tsx")
	shell := readUIFile(t, featureRoot, "ChatShellContext.tsx")
	composer := readUIFile(t, componentsRoot, "MessageComposer.tsx")
	timeline := readUIFile(t, componentsRoot, "MessageTimeline.tsx")
	quick := readUIFile(t, componentsRoot, "ChatQuickCenter.tsx")
	typing := readUIFile(t, hooksRoot, "useChatTyping.ts")
	lifecycle := readUIFile(t, filepath.Join(root, "src", "features", "shell"), "screen-lifecycle.ts")
	legacyRoot := uiRootForTest(t)
	legacy := readRetiredLegacyApp(t)
	legacyIndex := readRetiredLegacyIndex(t)
	legacyCSS := readUIFile(t, legacyRoot, "styles.css")

	for _, marker := range []string{"data-react-chat=\"true\"", "WorkspaceHeader", "ConversationList", "MessageTimeline", "MessageComposer", "NewConversationDialog", "EditMessageDialog"} {
		if !strings.Contains(page, marker) {
			t.Errorf("React Chat page missing %q", marker)
		}
	}
	for _, endpoint := range []string{"/api/chat/users", "/api/chat/conversations", "/messages", "/uploads", "/typing", "/revoke"} {
		if !strings.Contains(api, endpoint) {
			t.Errorf("typed Chat API missing %q", endpoint)
		}
	}
	for _, marker := range []string{"createRoot", "QueryClientProvider", "ChatPage", "invalidateQueries", "openChatConversation", "startDirectChat"} {
		if !strings.Contains(bridge, marker) {
			t.Errorf("Chat bridge missing %q", marker)
		}
	}
	for _, marker := range []string{"useChatConversations", "FloatingChat", "notifyChat", "remotee-react-chat-open-pip"} {
		if !strings.Contains(shell, marker) {
			t.Errorf("Chat shell provider missing %q", marker)
		}
	}
	for _, marker := range []string{"PendingAttachments", "StoragePickerDialog", "useChatTyping", "maxLength={4000}"} {
		if !strings.Contains(composer, marker) {
			t.Errorf("Chat composer missing %q", marker)
		}
	}
	for _, marker := range []string{"MessageItem", "chatMessageSignature", "aria-live=\"polite\""} {
		if !strings.Contains(timeline, marker) {
			t.Errorf("Chat timeline missing %q", marker)
		}
	}
	for _, marker := range []string{"chat-quick-center", "chat-topbar-badge", "openPip", "Xem tất cả tin nhắn"} {
		if !strings.Contains(quick, marker) {
			t.Errorf("React Chat quick center missing %q", marker)
		}
	}
	for _, marker := range []string{"2_000", "2_500", "visibilitychange", "chatApi.typing"} {
		if !strings.Contains(typing, marker) {
			t.Errorf("React Chat typing lifecycle missing %q", marker)
		}
	}
	for _, marker := range []string{"case 'chat': adapter.mountChat", "case 'chat': adapter.unmountChat", "case 'chat': await adapter.refreshChat"} {
		if !strings.Contains(lifecycle, marker) {
			t.Errorf("React Chat lifecycle missing %q", marker)
		}
	}
	for _, marker := range []string{"notifyChat:", "RemoteeNotifications?.notifyChat"} {
		if !strings.Contains(legacy, marker) {
			t.Errorf("legacy Chat compatibility bridge missing %q", marker)
		}
	}
	for _, forbidden := range []string{"/assets/screens/chat.html", "/assets/chat.js", "stopChatPolling", "startChatPolling", "loadChat()", "openChatPip(", "startDirectChat("} {
		if strings.Contains(legacy, forbidden) {
			t.Errorf("legacy Chat runtime still contains %q", forbidden)
		}
	}
	for _, forbidden := range []string{`id="chat-pip"`, `id="chat-bubbles"`, `id="chat-image-lightbox"`, `id="samba-picker-modal"`, `/assets/chat.js`} {
		if strings.Contains(legacyIndex, forbidden) {
			t.Errorf("legacy index still contains Chat surface %q", forbidden)
		}
	}
	for _, forbidden := range []string{".chat-", "#chat-", "[data-chat", ".react-chat", "#react-chat"} {
		if strings.Contains(legacyCSS, forbidden) {
			t.Errorf("legacy stylesheet still contains Chat selector %q", forbidden)
		}
	}
}

func TestMembersDirectoryIsOwnedByReactQuery(t *testing.T) {
	root := reactUIRoot(t)
	featureRoot := filepath.Join(root, "src", "features", "members")
	page := readUIFile(t, featureRoot, "MembersPage.tsx")
	api := readUIFile(t, featureRoot, "members-api.ts")
	bridge := readUIFile(t, featureRoot, "members-bridge.tsx")
	model := readUIFile(t, featureRoot, "members-model.ts")
	card := readUIFile(t, filepath.Join(featureRoot, "components"), "MemberCard.tsx")
	grid := readUIFile(t, filepath.Join(featureRoot, "components"), "MemberGrid.tsx")
	hook := readUIFile(t, filepath.Join(featureRoot, "hooks"), "useMembers.ts")
	actions := readUIFile(t, filepath.Join(featureRoot, "hooks"), "useMemberActions.ts")
	lifecycle := readUIFile(t, filepath.Join(root, "src", "features", "shell"), "screen-lifecycle.ts")
	legacyRoot := uiRootForTest(t)
	legacy := readRetiredLegacyApp(t)
	legacyCSS := readUIFile(t, legacyRoot, "styles.css") + readUIFile(t, legacyRoot, "motion.css")

	for _, marker := range []string{"data-react-members=\"true\"", "WorkspaceHeader", "SearchField", "MemberGrid", "startDirectChat", "openProfile"} {
		if !strings.Contains(page, marker) {
			t.Errorf("React Members page missing %q", marker)
		}
	}
	for _, marker := range []string{"apiRequest", "/api/profiles", "/api/friends/requests", "/accept", "MemberProfile", "friendshipStatus", "avatarUrl"} {
		if !strings.Contains(api, marker) {
			t.Errorf("typed Members API missing %q", marker)
		}
	}
	for _, marker := range []string{"createRoot", "QueryClientProvider", "MembersPage", "membersQueryKey", "invalidateQueries"} {
		if !strings.Contains(bridge, marker) {
			t.Errorf("Members bridge missing %q", marker)
		}
	}
	for _, marker := range []string{"filterMembers", "friendshipLabel", "friendshipTone", "roleLabel"} {
		if !strings.Contains(model, marker) {
			t.Errorf("Members model missing %q", marker)
		}
	}
	for _, marker := range []string{"data-view-profile", "data-message-user", "data-member-friend-action", "MemberAvatar", "react-member-relationship"} {
		if !strings.Contains(card, marker) {
			t.Errorf("Member card missing %q", marker)
		}
	}
	for _, marker := range []string{"MemberCard", "onFriendAction, busyMemberId", "react-members-empty", "aria-live=\"polite\""} {
		if !strings.Contains(grid, marker) {
			t.Errorf("Member grid missing %q", marker)
		}
	}
	for _, marker := range []string{"useQuery", "membersQueryKey", "membersApi.list", "refetchInterval: 30_000"} {
		if !strings.Contains(hook, marker) {
			t.Errorf("Members query hook missing %q", marker)
		}
	}
	for _, marker := range []string{"useMutation", "sendFriendRequest", "acceptFriendRequest", "deleteFriendRequest", "friendsQueryKey", "invalidateQueries"} {
		if !strings.Contains(actions, marker) {
			t.Errorf("Members friendship mutation hook missing %q", marker)
		}
	}
	for _, marker := range []string{"case 'members': adapter.mountMembers", "case 'members': adapter.unmountMembers", "case 'members': await adapter.refreshMembers"} {
		if !strings.Contains(lifecycle, marker) {
			t.Errorf("React Members lifecycle missing %q", marker)
		}
	}
	for _, marker := range []string{"openProfile:", "refreshFriends:"} {
		if !strings.Contains(legacy, marker) {
			t.Errorf("legacy Members compatibility bridge missing %q", marker)
		}
	}
	for _, forbidden := range []string{"/assets/screens/members.html", "function renderMembers()", "function loadMembers()", "state.members", "#member-search"} {
		if strings.Contains(legacy, forbidden) {
			t.Errorf("legacy Members runtime still contains %q", forbidden)
		}
	}
	for _, forbidden := range []string{".member-card", ".member-avatar", ".members-grid", ".members-search", "#members-grid", "#member-search"} {
		if strings.Contains(legacyCSS, forbidden) {
			t.Errorf("legacy styles still contain Members selector %q", forbidden)
		}
	}
	if _, err := os.Stat(filepath.Join(legacyRoot, "screens", "members.html")); !os.IsNotExist(err) {
		t.Fatal("legacy Members screen must be retired from screens/")
	}
}

func TestProfileDomainIsOwnedByReactQuery(t *testing.T) {
	root := reactUIRoot(t)
	featureRoot := filepath.Join(root, "src", "features", "profile")
	page := readUIFile(t, featureRoot, "ProfilePage.tsx")
	api := readUIFile(t, featureRoot, "profile-api.ts")
	bridge := readUIFile(t, featureRoot, "profile-bridge.tsx")
	model := readUIFile(t, featureRoot, "profile-model.ts")
	hero := readUIFile(t, filepath.Join(featureRoot, "components"), "ProfileHero.tsx")
	edit := readUIFile(t, filepath.Join(featureRoot, "components"), "ProfileEditForm.tsx")
	password := readUIFile(t, filepath.Join(featureRoot, "components"), "ProfilePasswordForm.tsx")
	profileHook := readUIFile(t, filepath.Join(featureRoot, "hooks"), "useProfile.ts")
	mediaHook := readUIFile(t, filepath.Join(featureRoot, "hooks"), "useProfileMedia.ts")
	friendHook := readUIFile(t, filepath.Join(featureRoot, "hooks"), "useProfileFriendship.ts")
	lifecycle := readUIFile(t, filepath.Join(root, "src", "features", "shell"), "screen-lifecycle.ts")
	legacyRoot := uiRootForTest(t)
	legacy := readRetiredLegacyApp(t)
	legacyCSS := readUIFile(t, legacyRoot, "styles.css") + readUIFile(t, legacyRoot, "motion.css") + readUIFile(t, legacyRoot, "shell.css")

	for _, marker := range []string{"data-react-profile=\"true\"", "WorkspaceHeader", "ProfileHero", "ProfileDetails", "ProfileEditForm", "ProfilePasswordForm", "startDirectChat"} {
		if !strings.Contains(page, marker) {
			t.Errorf("React Profile page missing %q", marker)
		}
	}
	for _, endpoint := range []string{"/api/profiles/", "/api/profile", "/api/profile/media", "/api/profile/password", "/api/friends/requests", "/accept"} {
		if !strings.Contains(api, endpoint) {
			t.Errorf("typed Profile API missing %q", endpoint)
		}
	}
	for _, marker := range []string{"createRoot", "QueryClientProvider", "ProfilePage", "profileQueryKey", "activeProfileId", "invalidateQueries"} {
		if !strings.Contains(bridge, marker) {
			t.Errorf("Profile bridge missing %q", marker)
		}
	}
	for _, marker := range []string{"validateProfileMedia", "4 * 1024 * 1024", "8 * 1024 * 1024", "profileFriendAction", "profileInitials"} {
		if !strings.Contains(model, marker) {
			t.Errorf("Profile model missing %q", marker)
		}
	}
	for _, marker := range []string{"profile-avatar-input", "profile-cover-input", "data-profile-media-select", "data-profile-media-remove", "ProfileActions"} {
		if !strings.Contains(hero, marker) {
			t.Errorf("Profile hero missing %q", marker)
		}
	}
	for _, marker := range []string{"profile-form", "ProfileUpdateInput", "maxLength={2000}", "onSave"} {
		if !strings.Contains(edit, marker) {
			t.Errorf("Profile edit form missing %q", marker)
		}
	}
	for _, marker := range []string{"profile-password-form", "minLength={8}", "currentPassword", "newPassword", "onChangePassword"} {
		if !strings.Contains(password, marker) {
			t.Errorf("Profile password form missing %q", marker)
		}
	}
	for _, marker := range []string{"syncCurrentUser", "membersQueryKey", "profileQueryKey"} {
		if !strings.Contains(profileHook, marker) {
			t.Errorf("Profile current-user cache sync missing %q", marker)
		}
	}
	for _, marker := range []string{"validateProfileMedia", "uploadMedia", "removeMedia", "syncOwnProfileCaches"} {
		if !strings.Contains(mediaHook, marker) {
			t.Errorf("Profile media hook missing %q", marker)
		}
	}
	for _, marker := range []string{"useMutation", "sendFriendRequest", "acceptFriendRequest", "deleteFriendRequest", "friendsQueryKey"} {
		if !strings.Contains(friendHook, marker) {
			t.Errorf("Profile friendship hook missing %q", marker)
		}
	}
	for _, marker := range []string{"case 'profile': adapter.mountProfile", "case 'profile': adapter.unmountProfile", "case 'profile': await adapter.refreshProfile"} {
		if !strings.Contains(lifecycle, marker) {
			t.Errorf("React Profile lifecycle missing %q", marker)
		}
	}
	for _, marker := range []string{"syncCurrentUser:", "sidebarName.textContent = state.user.displayName", "syncCurrentUserAvatar()"} {
		if !strings.Contains(legacy, marker) {
			t.Errorf("legacy Profile compatibility bridge missing %q", marker)
		}
	}
	for _, forbidden := range []string{"/assets/screens/profile.html", "function renderProfile(", "function loadProfile(", "function saveProfile(", "function changeOwnPassword(", "profileMediaBusy", "state.profile =", "state.profile?."} {
		if strings.Contains(legacy, forbidden) {
			t.Errorf("legacy Profile runtime still contains %q", forbidden)
		}
	}
	for _, forbidden := range []string{".profile-card", ".profile-avatar", ".profile-cover", ".profile-workspace", ".profile-edit-panel", "#profile-", "[data-profile"} {
		if strings.Contains(legacyCSS, forbidden) {
			t.Errorf("legacy styles still contain Profile route selector %q", forbidden)
		}
	}
	if _, err := os.Stat(filepath.Join(legacyRoot, "screens", "profile.html")); !os.IsNotExist(err) {
		t.Fatal("legacy Profile screen must be retired from screens/")
	}
}

func TestAccessControlDomainIsOwnedByReactQuery(t *testing.T) {
	root := reactUIRoot(t)
	featureRoot := filepath.Join(root, "src", "features", "access")
	page := readUIFile(t, featureRoot, "AccessPage.tsx")
	api := readUIFile(t, featureRoot, "access-api.ts")
	model := readUIFile(t, featureRoot, "access-model.ts")
	bridge := readUIFile(t, featureRoot, "access-bridge.tsx")
	queries := readUIFile(t, filepath.Join(featureRoot, "hooks"), "useAccessControl.ts")
	userMutations := readUIFile(t, filepath.Join(featureRoot, "hooks"), "useUserMutations.ts")
	siteMutations := readUIFile(t, filepath.Join(featureRoot, "hooks"), "useSiteMutations.ts")
	users := readUIFile(t, filepath.Join(featureRoot, "components"), "UsersWorkspace.tsx")
	sites := readUIFile(t, filepath.Join(featureRoot, "components"), "SitesWorkspace.tsx")
	userEditor := readUIFile(t, filepath.Join(featureRoot, "components"), "UserEditorDialog.tsx")
	siteEditor := readUIFile(t, filepath.Join(featureRoot, "components"), "SiteEditorDialog.tsx")
	css := readUIFile(t, featureRoot, "access.css")
	lifecycle := readUIFile(t, filepath.Join(root, "src", "features", "shell"), "screen-lifecycle.ts")
	legacyRoot := uiRootForTest(t)
	legacy := readRetiredLegacyApp(t)
	legacyCSS := readUIFile(t, legacyRoot, "styles.css") + readUIFile(t, legacyRoot, "motion.css")

	for _, marker := range []string{"data-react-access=\"true\"", "useAccessControl", "AccessSummary", "PermissionMatrix", "SegmentedTabs", "UsersWorkspace", "SitesWorkspace", "UserEditorDialog", "SiteEditorDialog"} {
		if !strings.Contains(page, marker) {
			t.Errorf("React Access page missing %q", marker)
		}
	}
	for _, endpoint := range []string{"/api/users", "/api/users/", "/api/sites", "/api/sites/"} {
		if !strings.Contains(api, endpoint) {
			t.Errorf("typed Access API missing %q", endpoint)
		}
	}
	for _, marker := range []string{"permissionRows", "filterAccessUsers", "accessSummary", "siteScopeLabel", "activeSiteChoices"} {
		if !strings.Contains(model, marker) {
			t.Errorf("Access model missing %q", marker)
		}
	}
	for _, marker := range []string{"createRoot", "QueryClientProvider", "AccessPage", "accessUsersKey", "accessSitesKey", "invalidateQueries"} {
		if !strings.Contains(bridge, marker) {
			t.Errorf("Access bridge missing %q", marker)
		}
	}
	for _, marker := range []string{"useQuery", "accessApi.users", "accessApi.sites", "refetchIntervalInBackground: false"} {
		if !strings.Contains(queries, marker) {
			t.Errorf("Access query hooks missing %q", marker)
		}
	}
	for _, marker := range []string{"useMutation", "createUser", "updateUser", "deleteUser", "membersQueryKey", "syncCurrentUser"} {
		if !strings.Contains(userMutations, marker) {
			t.Errorf("Access user mutations missing %q", marker)
		}
	}
	for _, marker := range []string{"useMutation", "createSite", "updateSite", "deleteSite", "accessUsersKey"} {
		if !strings.Contains(siteMutations, marker) {
			t.Errorf("Access site mutations missing %q", marker)
		}
	}
	for _, marker := range []string{"users-table", "data-access-user-id", "data-edit-user", "data-delete-user", "data-view-profile", "data-message-user"} {
		if !strings.Contains(users, marker) {
			t.Errorf("Access users workspace missing %q", marker)
		}
	}
	for _, marker := range []string{"sites-list", "data-access-site-id", "data-edit-site", "data-delete-site"} {
		if !strings.Contains(sites, marker) {
			t.Errorf("Access sites workspace missing %q", marker)
		}
	}
	for _, marker := range []string{"react-user-form", "user-username", "user-site-accesses", "currentUserId", "role === 'admin'", "required={!editing}"} {
		if !strings.Contains(userEditor, marker) {
			t.Errorf("Access user editor missing %q", marker)
		}
	}
	for _, marker := range []string{"react-site-form", "site-key", "site-display-name", "disabled={editing}", "type=\"url\""} {
		if !strings.Contains(siteEditor, marker) {
			t.Errorf("Access site editor missing %q", marker)
		}
	}
	for _, marker := range []string{"case 'users': adapter.mountAccess", "case 'users': adapter.unmountAccess", "case 'users': await adapter.refreshAccess"} {
		if !strings.Contains(lifecycle, marker) {
			t.Errorf("React Access lifecycle missing %q", marker)
		}
	}
	for _, forbidden := range []string{"/assets/screens/users.html", "loadAccessControl", "state.users", "state.sites", "openUserModal", "saveUser(", "deleteUser(", "openSiteModal", "saveSite(", "deleteSite(", "#user-form", "#site-form"} {
		if strings.Contains(legacy, forbidden) {
			t.Errorf("legacy Access runtime still contains %q", forbidden)
		}
	}
	for _, forbidden := range []string{".access-workspace", ".access-header", ".access-overview", ".permission-matrix", ".users-table-panel", ".site-directory", ".site-card", ".site-access", ".profile-fields"} {
		if strings.Contains(legacyCSS, forbidden) {
			t.Errorf("legacy styles still contain Access selector %q", forbidden)
		}
	}
	if !strings.Contains(css, "@media") || !strings.Contains(css, ".react-access-modal") {
		t.Fatal("React Access CSS must define responsive modal and workspace behavior")
	}
	if _, err := os.Stat(filepath.Join(legacyRoot, "screens", "users.html")); !os.IsNotExist(err) {
		t.Fatal("legacy Access screen must be retired from screens/")
	}
	if _, err := os.Stat(filepath.Join(legacyRoot, "retired", "users.html")); err != nil {
		t.Fatal("retired Access template must remain available for migration history")
	}
}

func TestActivityDomainIsOwnedByReactQuery(t *testing.T) {
	root := reactUIRoot(t)
	featureRoot := filepath.Join(root, "src", "features", "activity")
	page := readUIFile(t, featureRoot, "ActivityPage.tsx")
	api := readUIFile(t, featureRoot, "activity-api.ts")
	model := readUIFile(t, featureRoot, "activity-model.ts")
	bridge := readUIFile(t, featureRoot, "activity-bridge.tsx")
	hooks := readUIFile(t, filepath.Join(featureRoot, "hooks"), "useActivity.ts")
	filters := readUIFile(t, filepath.Join(featureRoot, "components"), "ActivityFilters.tsx")
	table := readUIFile(t, filepath.Join(featureRoot, "components"), "ActivityTable.tsx")
	drawer := readUIFile(t, filepath.Join(featureRoot, "components"), "AuditDetailDrawer.tsx")
	integrity := readUIFile(t, filepath.Join(featureRoot, "components"), "IntegrityBanner.tsx")
	css := readUIFile(t, featureRoot, "activity.css")
	dashboard := readUIFile(t, filepath.Join(root, "src", "features", "dashboard"), "DashboardPage.tsx")
	lifecycle := readUIFile(t, filepath.Join(root, "src", "features", "shell"), "screen-lifecycle.ts")
	legacyRoot := uiRootForTest(t)
	legacy := readRetiredLegacyApp(t)
	storageCSS := readUIFile(t, filepath.Join(root, "src", "features", "files"), "storage-workspace.css")
	vite := readUIFile(t, reactUIRoot(t), "vite.config.ts")

	for _, marker := range []string{"data-react-activity=\"true\"", "useActivity", "IntegrityBanner", "ActivitySummary", "ActivityFilters", "ActivityTable", "AuditDetailDrawer"} {
		if !strings.Contains(page, marker) {
			t.Errorf("React Activity page missing %q", marker)
		}
	}
	for _, marker := range []string{"/api/audit", "/api/security/audit-integrity", "AuditEvent", "AuditIntegrity"} {
		if !strings.Contains(api, marker) {
			t.Errorf("typed Activity API missing %q", marker)
		}
	}
	for _, marker := range []string{"auditCategory", "filterAuditEvents", "auditActors", "auditSummary", "auditDetailsJson"} {
		if !strings.Contains(model, marker) {
			t.Errorf("Activity model missing %q", marker)
		}
	}
	for _, marker := range []string{"createRoot", "QueryClientProvider", "ActivityPage", "activityEventsKey", "activityIntegrityKey", "invalidateQueries"} {
		if !strings.Contains(bridge, marker) {
			t.Errorf("Activity bridge missing %q", marker)
		}
	}
	for _, marker := range []string{"useQuery", "activityApi.events", "activityApi.integrity", "refetchIntervalInBackground: false"} {
		if !strings.Contains(hooks, marker) {
			t.Errorf("Activity hooks missing %q", marker)
		}
	}
	for _, marker := range []string{"audit-search", "audit-category-filter", "audit-actor-filter", "audit-refresh-button"} {
		if !strings.Contains(filters, marker) {
			t.Errorf("Activity filters missing %q", marker)
		}
	}
	for _, marker := range []string{"audit-table-body", "data-audit-event-id", "data-inspect-audit", "audit.limitDetail"} {
		if !strings.Contains(table, marker) {
			t.Errorf("Activity table missing %q", marker)
		}
	}
	for _, marker := range []string{"role=\"dialog\"", "aria-modal=\"true\"", "keyboardEvent.key !== 'Escape'", "navigator.clipboard.writeText", "audit-detail-json"} {
		if !strings.Contains(drawer, marker) {
			t.Errorf("Activity detail drawer missing %q", marker)
		}
	}
	for _, marker := range []string{"entryCount", "headHash", "Chuỗi audit hợp lệ", "is-invalid"} {
		if !strings.Contains(integrity, marker) {
			t.Errorf("Activity integrity banner missing %q", marker)
		}
	}
	if !strings.Contains(dashboard, `data-screen="activity"`) {
		t.Fatal("Dashboard must retain the admin Activity route action")
	}
	for _, marker := range []string{"case 'activity': adapter.mountActivity", "case 'activity': adapter.unmountActivity", "case 'activity': await adapter.refreshActivity"} {
		if !strings.Contains(lifecycle, marker) {
			t.Errorf("React Activity lifecycle missing %q", marker)
		}
	}
	if !strings.Contains(legacy, "openAudit: async () => navigate('activity')") {
		t.Error("legacy command bridge must retain the Activity route action")
	}
	for _, forbidden := range []string{"/assets/screens/activity.html", "/assets/audit-workspace.js", "/assets/activity-storage.css", "loadAudit", "renderAudit", "openAuditDetail", "closeAuditDetail", "state.auditEvents", "audit-detail-drawer", "audit-category-filter"} {
		if strings.Contains(legacy, forbidden) {
			t.Errorf("legacy Activity runtime still contains %q", forbidden)
		}
	}
	if strings.Contains(storageCSS, ".audit-") {
		t.Fatal("Files workspace stylesheet must not retain Activity selectors")
	}
	for _, forbidden := range []string{"'activity-storage.css'", "'audit-workspace.js'"} {
		if strings.Contains(vite, forbidden) {
			t.Errorf("Vite compatibility assets still include %q", forbidden)
		}
	}
	if strings.Contains(vite, "'storage-workspace.css'") {
		t.Fatal("Vite must not publish the storage stylesheet outside the React bundle")
	}
	if !strings.Contains(css, "@media") || !strings.Contains(css, ".react-audit-detail-drawer") {
		t.Fatal("React Activity CSS must define responsive drawer and workspace behavior")
	}
	if _, err := os.Stat(filepath.Join(legacyRoot, "screens", "activity.html")); !os.IsNotExist(err) {
		t.Fatal("legacy Activity screen must be retired from screens/")
	}
	if _, err := os.Stat(filepath.Join(legacyRoot, "audit-workspace.js")); !os.IsNotExist(err) {
		t.Fatal("legacy Activity runtime must be retired from the asset root")
	}
	for _, retired := range []string{"activity.html", "audit-workspace.js"} {
		if _, err := os.Stat(filepath.Join(legacyRoot, "retired", retired)); err != nil {
			t.Fatalf("retired Activity asset %s must remain available for migration history", retired)
		}
	}
}

func TestSettingsDomainIsOwnedByReactQuery(t *testing.T) {
	root := reactUIRoot(t)
	featureRoot := filepath.Join(root, "src", "features", "settings")
	page := readUIFile(t, featureRoot, "SettingsPage.tsx")
	api := readUIFile(t, featureRoot, "settings-api.ts")
	model := readUIFile(t, featureRoot, "settings-model.ts")
	bridge := readUIFile(t, featureRoot, "settings-bridge.tsx")
	hook := readUIFile(t, filepath.Join(featureRoot, "hooks"), "useSettingsPreferences.ts")
	general := readUIFile(t, filepath.Join(featureRoot, "components"), "GeneralSettings.tsx")
	appearance := readUIFile(t, filepath.Join(featureRoot, "components"), "AppearanceSettings.tsx")
	monitoring := readUIFile(t, filepath.Join(featureRoot, "components"), "MonitoringSettings.tsx")
	account := readUIFile(t, filepath.Join(featureRoot, "components"), "AccountSettings.tsx")
	css := readUIFile(t, featureRoot, "settings.css")
	lifecycle := readUIFile(t, filepath.Join(root, "src", "features", "shell"), "screen-lifecycle.ts")
	legacyRoot := uiRootForTest(t)
	legacy := readRetiredLegacyApp(t)
	legacyCSS := readUIFile(t, legacyRoot, "styles.css")

	for _, marker := range []string{"data-react-settings=\"true\"", "useSettingsPreferences", "SettingsNavigation", "SettingsSaveStatus", "GeneralSettings", "AppearanceSettings", "MonitoringSettings", "AccountSettings"} {
		if !strings.Contains(page, marker) {
			t.Errorf("React Settings page missing %q", marker)
		}
	}
	for _, marker := range []string{"/api/settings", "/api/settings/preferences", "UiPreferences", "SettingsChangeHandler"} {
		if !strings.Contains(api, marker) {
			t.Errorf("typed Settings API missing %q", marker)
		}
	}
	for _, marker := range []string{"settingsDefaults", "normalizePreferences", "updatePreference", "warningThreshold", "criticalThreshold"} {
		if !strings.Contains(model, marker) {
			t.Errorf("Settings model missing %q", marker)
		}
	}
	for _, marker := range []string{"settingsApi.update", "window.setTimeout", "350", "remotee-ui-settings-change", "RemoteePreferences", ".preview", "invalidateQueries", "['dashboard', 'settings']"} {
		if !strings.Contains(hook, marker) {
			t.Errorf("Settings preference hook missing %q", marker)
		}
	}
	for _, marker := range []string{"createRoot", "QueryClientProvider", "SettingsPage", "settingsQueryKey", "invalidateQueries"} {
		if !strings.Contains(bridge, marker) {
			t.Errorf("Settings bridge missing %q", marker)
		}
	}
	for file, markers := range map[string][]string{
		"GeneralSettings":    {"settings-language", "security-settings-link"},
		"AppearanceSettings": {"settings-font-size", "settings-density", "settings-reduce-motion", "settings-show-contacts", "settings-accent-palette"},
		"MonitoringSettings": {"settings-dashboard-refresh", "settings-health-refresh", "settings-warning-threshold", "settings-critical-threshold"},
		"AccountSettings":    {"settings-open-profile", "settings-reset-local"},
	} {
		source := map[string]string{"GeneralSettings": general, "AppearanceSettings": appearance, "MonitoringSettings": monitoring, "AccountSettings": account}[file]
		for _, marker := range markers {
			if !strings.Contains(source, marker) {
				t.Errorf("%s missing %q", file, marker)
			}
		}
	}
	for _, marker := range []string{"case 'settings': adapter.mountSettings", "case 'settings': adapter.unmountSettings", "case 'settings': await adapter.refreshSettings"} {
		if !strings.Contains(lifecycle, marker) {
			t.Errorf("React Settings lifecycle missing %q", marker)
		}
	}
	for _, marker := range []string{"getUiSettings", "previewUiSettings", "RemoteePreferences?.get", "RemoteePreferences?.preview"} {
		if !strings.Contains(legacy, marker) {
			t.Errorf("legacy Settings compatibility bridge missing %q", marker)
		}
	}
	for _, forbidden := range []string{"template: '/assets/screens/settings.html'", "loadSettingsWorkspace", "syncSettingsControls", "settingsSaveState", "resetLocalSettings", "stopSettingsSectionNavigation", "initSettingsSectionNavigation", "updateUiSetting("} {
		if strings.Contains(legacy, forbidden) {
			t.Errorf("legacy Settings runtime still contains %q", forbidden)
		}
	}
	for _, forbidden := range []string{".settings-", ".theme-choice", ".theme-preview", ".accent-palette", "#settings-general", "#settings-appearance", "#settings-monitoring", "#settings-account"} {
		if strings.Contains(legacyCSS, forbidden) {
			t.Errorf("legacy styles still contain Settings selector %q", forbidden)
		}
	}
	if !strings.Contains(css, "@media") || !strings.Contains(css, ".react-settings-navigation") || !strings.Contains(css, ".react-settings-theme-grid") {
		t.Fatal("React Settings CSS must define responsive navigation and appearance controls")
	}
	if _, err := os.Stat(filepath.Join(legacyRoot, "screens", "settings.html")); !os.IsNotExist(err) {
		t.Fatal("legacy Settings screen must be retired from screens/")
	}
	if _, err := os.Stat(filepath.Join(legacyRoot, "retired", "settings.html")); err != nil {
		t.Fatal("retired Settings template must remain available for migration history")
	}
}

func TestSecurityDomainIsOwnedByReactQuery(t *testing.T) {
	root := reactUIRoot(t)
	featureRoot := filepath.Join(root, "src", "features", "security")
	page := readUIFile(t, featureRoot, "SecurityPage.tsx")
	api := readUIFile(t, featureRoot, "security-api.ts")
	model := readUIFile(t, featureRoot, "security-model.ts")
	bridge := readUIFile(t, featureRoot, "security-bridge.tsx")
	reauthManager := readUIFile(t, featureRoot, "security-reauth.ts")
	queries := readUIFile(t, filepath.Join(featureRoot, "hooks"), "useSecurityCenter.ts")
	mutations := readUIFile(t, filepath.Join(featureRoot, "hooks"), "useSecurityMutations.ts")
	reauthDialog := readUIFile(t, filepath.Join(featureRoot, "components"), "SecurityReauthDialog.tsx")
	tokenDialog := readUIFile(t, filepath.Join(featureRoot, "components"), "TokenDialog.tsx")
	sessionPanel := readUIFile(t, filepath.Join(featureRoot, "components"), "SessionsPanel.tsx")
	allowlistPanel := readUIFile(t, filepath.Join(featureRoot, "components"), "AllowlistPanel.tsx")
	vaultPanel := readUIFile(t, filepath.Join(featureRoot, "components"), "VaultPanel.tsx")
	auditPanel := readUIFile(t, filepath.Join(featureRoot, "components"), "AuditIntegrityPanel.tsx")
	css := readUIFile(t, featureRoot, "security.css")
	lifecycle := readUIFile(t, filepath.Join(root, "src", "features", "shell"), "screen-lifecycle.ts")
	legacyRoot := uiRootForTest(t)
	legacy := readRetiredLegacyApp(t)
	legacyIndex := readRetiredLegacyIndex(t)
	legacyCSS := readUIFile(t, legacyRoot, "styles.css") + readUIFile(t, legacyRoot, "quality.css") + readUIFile(t, legacyRoot, "motion.css")
	vite := readUIFile(t, root, "vite.config.ts")

	for _, marker := range []string{"data-react-security=\"true\"", "useSecurityCenter", "useSecurityMutations", "SecurityPosture", "SecuritySummary", "SessionsPanel", "NotificationsPanel", "TokensPanel", "AllowlistPanel", "VaultPanel", "AuditIntegrityPanel", "TokenDialog", "AllowlistDialog", "VaultDialog"} {
		if !strings.Contains(page, marker) {
			t.Errorf("React Security page missing %q", marker)
		}
	}
	for _, endpoint := range []string{"/api/security/reauth", "/api/security/sessions", "/api/security/sessions/revoke-others", "/api/security/notifications", "/api/security/tokens", "/api/security/allowlist", "/api/security/vault", "/api/security/audit-integrity"} {
		if !strings.Contains(api, endpoint) {
			t.Errorf("typed Security API missing %q", endpoint)
		}
	}
	for _, marker := range []string{"buildSecurityChecks", "postureLevel", "allowedTokenScopes", "users:manage", "security:manage", "audit:read"} {
		if !strings.Contains(model, marker) {
			t.Errorf("Security model missing %q", marker)
		}
	}
	for _, marker := range []string{"securityKeys.sessions", "securityKeys.notifications", "securityKeys.tokens", "enabled: admin", "refetchInterval: 30_000"} {
		if !strings.Contains(queries, marker) {
			t.Errorf("Security queries missing %q", marker)
		}
	}
	for _, marker := range []string{"revokeSession", "revokeOtherSessions", "markNotificationsRead", "createToken", "revokeToken", "createAllowlist", "deleteAllowlist", "upsertVault", "deleteVault", "invalidateQueries"} {
		if !strings.Contains(mutations, marker) {
			t.Errorf("Security mutations missing %q", marker)
		}
	}
	for _, marker := range []string{"createRoot", "QueryClientProvider", "SecurityPage", "securityKeys", "invalidateQueries"} {
		if !strings.Contains(bridge, marker) {
			t.Errorf("Security bridge missing %q", marker)
		}
	}
	for _, marker := range []string{"requestSecurityReauthentication", "waiting", "resolveSecurityReauthentication", "rejectSecurityReauthentication", "subscribeSecurityReauthentication"} {
		if !strings.Contains(reauthManager, marker) {
			t.Errorf("global re-auth manager missing %q", marker)
		}
	}
	for _, marker := range []string{"data-react-security-reauth", "security-reauth-modal", "security-reauth-form", "securityApi.reauthenticate", "previousFocus", "event.key !== 'Escape'"} {
		if !strings.Contains(reauthDialog, marker) {
			t.Errorf("React re-auth dialog missing %q", marker)
		}
	}
	for _, marker := range []string{"rawToken", "useState('')", "navigator.clipboard.writeText", "security-token-result", "security-token-raw"} {
		if !strings.Contains(tokenDialog, marker) {
			t.Errorf("copy-once token dialog missing %q", marker)
		}
	}
	if strings.Contains(queries, "rawToken") || strings.Contains(mutations, "rawToken") {
		t.Fatal("raw API tokens must not enter React Query state")
	}
	for file, markers := range map[string][]string{
		"SessionsPanel":       {"security-session-list", "data-security-revoke-session", "security-revoke-other-sessions"},
		"AllowlistPanel":      {"security-allowlist-list", "data-security-delete-allowlist", "security-current-ip"},
		"VaultPanel":          {"security-vault-list", "data-security-delete-secret"},
		"AuditIntegrityPanel": {"security-audit-integrity", "security-verify-audit"},
	} {
		source := map[string]string{"SessionsPanel": sessionPanel, "AllowlistPanel": allowlistPanel, "VaultPanel": vaultPanel, "AuditIntegrityPanel": auditPanel}[file]
		for _, marker := range markers {
			if !strings.Contains(source, marker) {
				t.Errorf("%s missing %q", file, marker)
			}
		}
	}
	for _, marker := range []string{"case 'security': adapter.mountSecurity", "case 'security': adapter.unmountSecurity", "case 'security': await adapter.refreshSecurity"} {
		if !strings.Contains(lifecycle, marker) {
			t.Errorf("React Security lifecycle missing %q", marker)
		}
	}
	if !strings.Contains(legacy, "RemoteeReactSecurity?.requestReauthentication") {
		t.Error("legacy compatibility bridge must retain React security re-auth delegation")
	}
	for _, forbidden := range []string{"template: '/assets/screens/security.html'", "/assets/security-center.js", "/assets/security-access.css", "loadSecurityCenter", "renderSecuritySessions", "submitSecurityReauth", "closeSecurityReauth", "securitySessions", "securityAuditIntegrity"} {
		if strings.Contains(legacy, forbidden) || strings.Contains(vite, forbidden) {
			t.Errorf("legacy Security ownership still contains %q", forbidden)
		}
	}
	for _, forbidden := range []string{".security-", "#security-", "[data-security"} {
		if strings.Contains(legacyCSS, forbidden) {
			t.Errorf("legacy shared CSS still contains Security selector %q", forbidden)
		}
	}
	if strings.Contains(legacyIndex, `id="security-reauth-modal"`) {
		t.Fatal("legacy index must not mount the global re-auth dialog")
	}
	if !strings.Contains(css, "@media") || !strings.Contains(css, ".react-security-posture") || !strings.Contains(css, ".react-security-modal-backdrop") {
		t.Fatal("React Security CSS must define responsive workspace and dialog behavior")
	}
	for _, active := range []string{filepath.Join(legacyRoot, "screens", "security.html"), filepath.Join(legacyRoot, "security-center.js"), filepath.Join(legacyRoot, "security-access.css")} {
		if _, err := os.Stat(active); !os.IsNotExist(err) {
			t.Fatalf("legacy Security asset must be retired: %s", active)
		}
	}
	for _, retired := range []string{"security.html", "security-center.js", "security-access.css"} {
		if _, err := os.Stat(filepath.Join(legacyRoot, "retired", retired)); err != nil {
			t.Fatalf("retired Security asset %s must remain available for migration history", retired)
		}
	}
}

func TestFirstLoginSettingsDefaultsDoNotRequireDangerousMutation(t *testing.T) {
	root := reactUIRoot(t)
	provider := readUIFile(t, filepath.Join(root, "src", "features", "preferences"), "UiPreferencesProvider.tsx")
	start := strings.Index(provider, "const data = settingsQuery.data;")
	if start < 0 {
		t.Fatal("React preferences database synchronization is missing")
	}
	remainder := provider[start:]
	end := strings.Index(remainder, "\n  useEffect(() => {")
	if end < 0 {
		t.Fatal("cannot isolate React preferences database synchronization")
	}
	loader := remainder[:end]
	if strings.Contains(loader, "settingsApi.update") || strings.Contains(loader, "mutateTheme") {
		t.Fatal("first-login preferences synchronization must not issue a dangerous mutation")
	}
	if !strings.Contains(loader, "data.hasUserPreferences") || !strings.Contains(loader, "loadCachedPreferences(user.username)") {
		t.Fatal("first-login preferences synchronization must apply account cache/defaults")
	}
}

func TestFilesReadBrowserIsOwnedByReactQuery(t *testing.T) {
	root := reactUIRoot(t)
	featureRoot := filepath.Join(root, "src", "features", "files")
	privateDriveRoot := filepath.Join(featureRoot, "private-drive")
	sharingRoot := filepath.Join(featureRoot, "sharing")
	page := readUIFile(t, featureRoot, "FilesPage.tsx")
	workspace := readUIFile(t, filepath.Join(featureRoot, "components"), "FilesWorkspace.tsx")
	overlays := readUIFile(t, filepath.Join(featureRoot, "components"), "FilesOverlays.tsx")
	dialog := readUIFile(t, filepath.Join(featureRoot, "components"), "FileWorkspaceDialog.tsx")
	workspaceData := readUIFile(t, filepath.Join(featureRoot, "hooks"), "useFilesWorkspaceData.ts")
	fileNavigation := readUIFile(t, filepath.Join(featureRoot, "hooks"), "useFileNavigation.ts")
	filesBridgeHook := readUIFile(t, filepath.Join(featureRoot, "hooks"), "useFilesBridge.ts")
	api := readUIFile(t, featureRoot, "files-api.ts")
	bridge := readUIFile(t, featureRoot, "files-bridge.tsx")
	browser := readUIFile(t, filepath.Join(featureRoot, "components"), "FileBrowser.tsx")
	actions := readUIFile(t, filepath.Join(featureRoot, "components"), "FileActions.tsx")
	info := readUIFile(t, filepath.Join(featureRoot, "components"), "FileInfoModal.tsx")
	preview := readUIFile(t, filepath.Join(featureRoot, "components"), "FilePreviewModal.tsx")
	filesCSS := readUIFile(t, featureRoot, "files.css")
	commandbar := readUIFile(t, filepath.Join(privateDriveRoot, "components"), "PrivateDriveCommandbar.tsx")
	privateDriveAPI := readUIFile(t, privateDriveRoot, "private-drive-api.ts")
	privateDriveHook := readUIFile(t, filepath.Join(privateDriveRoot, "hooks"), "usePrivateDrive.ts")
	privateDriveOverlays := readUIFile(t, filepath.Join(privateDriveRoot, "components"), "PrivateDriveOverlays.tsx")
	privateDriveViews := readUIFile(t, filepath.Join(privateDriveRoot, "components"), "PrivateDriveViewDialog.tsx")
	privateDriveInspector := readUIFile(t, filepath.Join(privateDriveRoot, "components"), "PrivateDriveInspectorDialog.tsx")
	fileRequestDialog := readUIFile(t, filepath.Join(privateDriveRoot, "components"), "FileRequestDialog.tsx")
	shareSettingsDialog := readUIFile(t, filepath.Join(privateDriveRoot, "components"), "ShareSettingsDialog.tsx")
	privateDriveCSS := readUIFile(t, privateDriveRoot, "private-drive.css")
	sharingAPI := readUIFile(t, sharingRoot, "sharing-api.ts")
	sharingModel := readUIFile(t, sharingRoot, "sharing-model.ts")
	sharingHook := readUIFile(t, filepath.Join(sharingRoot, "hooks"), "useFileSharing.ts")
	sharingOverlays := readUIFile(t, filepath.Join(sharingRoot, "components"), "SharingOverlays.tsx")
	createShare := readUIFile(t, filepath.Join(sharingRoot, "components"), "CreateShareDialog.tsx")
	shareHistory := readUIFile(t, filepath.Join(sharingRoot, "components"), "ShareHistoryDialog.tsx")
	lifecycle := readUIFile(t, filepath.Join(root, "src", "features", "shell"), "screen-lifecycle.ts")
	legacyRoot := uiRootForTest(t)
	legacy := readRetiredLegacyApp(t)
	vite := readUIFile(t, root, "vite.config.ts")

	composition := strings.Join([]string{page, workspace, overlays, workspaceData, filesBridgeHook, privateDriveOverlays, sharingOverlays}, "\n")
	for _, marker := range []string{"useInfiniteQuery", "data-react-files=\"true\"", "FileBrowser", "FileInfoModal", "FilePreviewModal", "PrivateDriveOverlays", "SharingOverlays", "remotee-react-files-navigate", "remotee-react-files-preview"} {
		if !strings.Contains(composition, marker) {
			t.Errorf("React Files composition missing %q", marker)
		}
	}
	if strings.Contains(filesBridgeHook, "syncFilesState") {
		t.Error("React Files bridge must not synchronize listing state back into legacy app.js")
	}
	for _, marker := range []string{"const current = `${window.location.pathname}${window.location.search}`", "else if (current !== target) window.history.pushState"} {
		if !strings.Contains(fileNavigation, marker) {
			t.Errorf("React Files navigation must avoid duplicate history entries via %q", marker)
		}
	}
	for _, endpoint := range []string{"/api/storage/volumes", "/api/files", "/api/files/search", "/api/files/info", "/api/files/text", "/api/files/media", "/api/files/download", "/api/files/video-progress", "/api/drive/office-preview"} {
		if !strings.Contains(api, endpoint) {
			t.Errorf("typed Files API missing %q", endpoint)
		}
	}
	for _, marker := range []string{"createRoot", "QueryClientProvider", "FilesPage", "invalidateQueries", "navigateFiles"} {
		if !strings.Contains(bridge, marker) {
			t.Errorf("Files bridge missing %q", marker)
		}
	}
	for _, marker := range []string{"function FileTable", "function FileGrid", "FileActions", "data-file-item-path"} {
		if !strings.Contains(browser, marker) {
			t.Errorf("React Files browser missing %q", marker)
		}
	}
	for _, marker := range []string{"data-react-file-info", "data-react-file-preview", "data-react-file-share", "data-react-file-delete", "data-react-private-drive-checksum", "data-react-private-drive-star", "data-react-private-drive-tags", "data-react-private-drive-inspector"} {
		if !strings.Contains(actions, marker) {
			t.Errorf("React Files actions missing %q", marker)
		}
	}
	for _, marker := range []string{"data-react-file-info-share", "onShareSettings", "onShareRevoke", "privateDriveApi.shareQrUrl"} {
		if !strings.Contains(info, marker) {
			t.Errorf("React File inspector missing sharing action %q", marker)
		}
	}
	for _, marker := range []string{"function TextPreview", "function ImagePreview", "function VideoPreview", "function DocumentPreview"} {
		if !strings.Contains(preview, marker) {
			t.Errorf("React Files preview missing %q", marker)
		}
	}
	for _, marker := range []string{"role=\"dialog\"", "aria-modal=\"true\"", "file-workspace-dialog-open", "previousFocus?.focus()"} {
		if !strings.Contains(dialog, marker) {
			t.Errorf("React Files dialog shell missing %q", marker)
		}
	}
	for _, marker := range []string{"private-drive-commandbar", "data-react-private-drive-commandbar", "data-private-drive-view", "onSearch"} {
		if !strings.Contains(commandbar, marker) {
			t.Errorf("React Private Drive commandbar missing %q", marker)
		}
	}
	for _, endpoint := range []string{"/api/drive/search", "/api/drive/recent", "/api/drive/tags", "/api/drive/metadata", "/api/drive/star", "/api/drive/trash", "/api/drive/versions", "/api/drive/checksum", "/api/drive/duplicates", "/api/drive/directories", "/api/drive/file-requests", "/api/drive/share-options", "/api/drive/share-qr"} {
		if !strings.Contains(privateDriveAPI, endpoint) {
			t.Errorf("typed Private Drive API missing %q", endpoint)
		}
	}
	for _, marker := range []string{"useMutation", "privateDriveKeys.root", "fileActions", "openShareSettings", "invalidateQueries"} {
		if !strings.Contains(privateDriveHook, marker) {
			t.Errorf("Private Drive controller missing %q", marker)
		}
	}
	for file, source := range map[string]string{
		"PrivateDriveViewDialog":      privateDriveViews,
		"PrivateDriveInspectorDialog": privateDriveInspector,
		"FileRequestDialog":           fileRequestDialog,
		"ShareSettingsDialog":         shareSettingsDialog,
	} {
		for _, marker := range []string{"useQuery", "useMutation", "PrivateDriveDialog"} {
			if !strings.Contains(source, marker) {
				t.Errorf("%s missing %q", file, marker)
			}
		}
	}
	for _, marker := range []string{"/api/file-shares", "fileSharingKeys", "history", "create", "revoke"} {
		if !strings.Contains(sharingAPI, marker) {
			t.Errorf("typed Files sharing API missing %q", marker)
		}
	}
	for _, marker := range []string{"fileShareStatusLabel", "filterFileShares", "defaultShareOptions", "hasCustomShareOptions"} {
		if !strings.Contains(sharingModel, marker) {
			t.Errorf("Files sharing model missing %q", marker)
		}
	}
	for _, marker := range []string{"useMutation", "fileSharingKeys.root", "invalidateQueries", "privateDriveKeys.root", "revoke"} {
		if !strings.Contains(sharingHook, marker) {
			t.Errorf("Files sharing controller missing %q", marker)
		}
	}
	for _, marker := range []string{"useMutation", "chatApi.users", "privateDriveApi.saveShareOptions", "react-create-share-form", "validPassword", "optionsWarning"} {
		if !strings.Contains(createShare, marker) {
			t.Errorf("Create Share dialog missing %q", marker)
		}
	}
	for _, marker := range []string{"useQuery", "fileSharingApi.history", "filterFileShares", "data-react-share-history-token", "onRevoke", "onSettings"} {
		if !strings.Contains(shareHistory, marker) {
			t.Errorf("Share History dialog missing %q", marker)
		}
	}
	for _, marker := range []string{"CreateShareDialog", "ShareHistoryDialog", "controller.close", "onSettings"} {
		if !strings.Contains(sharingOverlays, marker) {
			t.Errorf("Files sharing overlays missing %q", marker)
		}
	}
	for _, active := range []string{
		filepath.Join(featureRoot, "components", "LegacyFileWorkflows.tsx"),
		filepath.Join(privateDriveRoot, "private-drive-compat.ts"),
		filepath.Join(legacyRoot, "screens", "files.html"),
	} {
		if _, err := os.Stat(active); !os.IsNotExist(err) {
			t.Errorf("retired Files compatibility asset must not remain active: %s", active)
		}
	}
	if _, err := os.Stat(filepath.Join(legacyRoot, "retired", "files.html")); err != nil {
		t.Fatal("retired Files screen must remain available for migration history")
	}
	for _, source := range []string{page, workspace, overlays, browser, preview, privateDriveOverlays, sharingOverlays, createShare, shareHistory} {
		if strings.Contains(source, "dangerouslySetInnerHTML") {
			t.Fatal("React Files and sharing flows must be expressed as TSX components")
		}
	}
	for _, marker := range []string{"case 'files': adapter.mountFiles", "case 'files': adapter.unmountFiles", "case 'files': await adapter.refreshFiles"} {
		if !strings.Contains(lifecycle, marker) {
			t.Errorf("React Files lifecycle missing %q", marker)
		}
	}
	for _, marker := range []string{"RemoteeReactScreens?.navigateFiles", "RemoteeReactScreens?.previewFile", "RemoteeReactScreens?.shareFile"} {
		if !strings.Contains(legacy, marker) {
			t.Errorf("legacy Files command adapter missing %q", marker)
		}
	}
	for _, forbidden := range []string{"syncFilesState", "state.files", "state.filePath", "state.fileVolumeId"} {
		if strings.Contains(legacy, forbidden) {
			t.Errorf("legacy Files state synchronization still contains %q", forbidden)
		}
	}
	for _, forbidden := range []string{
		"template: '/assets/screens/files.html'", "/assets/screens/files.html", "/assets/private-drive.js", "/assets/private-drive.css",
		"RemoteePrivateDrive", "mountFilesCompatibility", "LegacyFileWorkflows", "private-drive-compat", "/api/file-shares",
		"file-share-history-modal", "share-modal", "data-file-share", "data-drive-share", "resetPrivateDriveShareOptions",
		"savePrivateDriveShareOptions", "openPrivateDrivePreview",
	} {
		if strings.Contains(legacy, forbidden) || strings.Contains(vite, forbidden) {
			t.Errorf("legacy Files ownership still contains %q", forbidden)
		}
	}
	if !strings.Contains(privateDriveCSS, "@media") || !strings.Contains(privateDriveCSS, ".react-private-drive-dialog") {
		t.Fatal("React Private Drive CSS must define responsive dialog behavior")
	}
	for _, marker := range []string{".react-create-share-dialog", ".react-share-history-dialog", "body.file-workspace-dialog-open", "@media"} {
		if !strings.Contains(filesCSS, marker) {
			t.Errorf("React Files sharing CSS missing %q", marker)
		}
	}
}

func TestFilesServerMutationsAreOwnedByReact(t *testing.T) {
	root := reactUIRoot(t)
	featureRoot := filepath.Join(root, "src", "features", "files")
	page := readUIFile(t, featureRoot, "FilesPage.tsx")
	overlays := readUIFile(t, filepath.Join(featureRoot, "components"), "FilesOverlays.tsx")
	operations := readUIFile(t, filepath.Join(featureRoot, "hooks"), "useFilesOperations.ts")
	api := readUIFile(t, featureRoot, "files-api.ts")
	mutations := readUIFile(t, filepath.Join(featureRoot, "hooks"), "useFileMutations.ts")
	upload := readUIFile(t, filepath.Join(featureRoot, "hooks"), "useFileUpload.ts")
	archive := readUIFile(t, filepath.Join(featureRoot, "hooks"), "useFileArchive.ts")
	clipboard := readUIFile(t, filepath.Join(featureRoot, "hooks"), "useFileClipboard.ts")
	editor := readUIFile(t, filepath.Join(featureRoot, "components"), "TextEditorModal.tsx")
	legacy := readRetiredLegacyApp(t)

	mutationComposition := strings.Join([]string{page, overlays, operations}, "\n")
	for _, marker := range []string{"useFilesOperations(navigation.volume, navigation.path, data.refresh)", "FileMutationModal", "MovePickerModal", "TextEditorModal", "TransferPanel", "FileDropOverlay"} {
		if !strings.Contains(mutationComposition, marker) {
			t.Errorf("React Files mutation composition missing %q", marker)
		}
	}
	for _, endpoint := range []string{"/api/files/directories", "/api/files/move", "/api/files/copy", "/api/files/text", "/api/files/archive", "/api/files/upload"} {
		if !strings.Contains(api, endpoint) && !strings.Contains(upload, endpoint) {
			t.Errorf("typed Files mutation API missing %q", endpoint)
		}
	}
	for _, marker := range []string{"useQueryClient", "createDirectory", "rename", "deleteItem", "confirmFileAction"} {
		if !strings.Contains(mutations, marker) {
			t.Errorf("React Files mutation hook missing %q", marker)
		}
	}
	for _, marker := range []string{"refreshWorkspace", "invalidate: refreshWorkspace"} {
		if !strings.Contains(operations, marker) {
			t.Errorf("React Files operations hook missing workspace refresh ownership %q", marker)
		}
	}
	for _, marker := range []string{"XMLHttpRequest", "FormData", "reauthRequired", "overwrite", "pause", "resume", "cancel"} {
		if !strings.Contains(upload, marker) {
			t.Errorf("React Files upload hook missing %q", marker)
		}
	}
	for _, marker := range []string{"startArchive", "archiveStatus", "cancelArchive", "archiveDownloadUrl"} {
		if !strings.Contains(archive, marker) {
			t.Errorf("React Files archive hook missing %q", marker)
		}
	}
	for _, marker := range []string{"selectCopy", "selectMove", "paste", "destinationPath"} {
		if !strings.Contains(clipboard, marker) {
			t.Errorf("React Files clipboard hook missing %q", marker)
		}
	}
	for _, marker := range []string{"revision", "ApiError", "setConflict(true)", "setQueryData", "react-text-editor-modal"} {
		if !strings.Contains(editor, marker) {
			t.Errorf("React Files text editor missing %q", marker)
		}
	}
	for _, forbidden := range []string{
		"legacyFileBrowser", "document.querySelector('[data-react-files=\"true\"]')", "fileApiUrl", "openDirectory", "loadFiles",
		"renderFiles", "loadClientFiles", "connectClientDrive", "activeUploadSession", "activeArchiveJob", "fileClipboard",
		"fileMovePickerState", "stopFileVolumePolling", "uploadFiles", "startFolderDownload", "handleExternalFileDrop",
	} {
		if strings.Contains(legacy, forbidden) {
			t.Errorf("legacy Files browser runtime still contains %q", forbidden)
		}
	}
}

func TestFileViewerLifecycleIsOwnedByReact(t *testing.T) {
	root := reactUIRoot(t)
	featureRoot := filepath.Join(root, "src", "features", "files")
	preview := readUIFile(t, filepath.Join(featureRoot, "components"), "FilePreviewModal.tsx")
	editor := readUIFile(t, filepath.Join(featureRoot, "components"), "TextEditorModal.tsx")
	bridge := readUIFile(t, featureRoot, "files-bridge.tsx")
	bridgeHook := readUIFile(t, filepath.Join(featureRoot, "hooks"), "useFilesBridge.ts")
	clientRoot := filepath.Join(featureRoot, "client-drive", "components")
	clientPreview := readUIFile(t, clientRoot, "ClientDrivePreviewModal.tsx")
	clientEditor := readUIFile(t, clientRoot, "ClientDriveTextEditorModal.tsx")
	clientOverlays := readUIFile(t, clientRoot, "ClientDriveOverlays.tsx")
	legacy := readRetiredLegacyApp(t)

	for _, marker := range []string{
		"function TextPreview", "function ImagePreview", "function VideoPreview", "function AudioPreview",
		"function DocumentPreview", "filesApi.videoProgress", "filesApi.saveVideoProgress", "onTimeUpdate={persist}", "onPause={persist}",
	} {
		if !strings.Contains(preview, marker) {
			t.Errorf("React server file preview missing %q", marker)
		}
	}
	for _, marker := range []string{"revision", "ApiError", "status === 409", "setConflict(true)", "setQueryData", "react-text-editor-modal"} {
		if !strings.Contains(editor, marker) {
			t.Errorf("React server text editor missing %q", marker)
		}
	}
	for _, marker := range []string{"previewFile", "remotee-react-files-preview"} {
		if !strings.Contains(bridge, marker) {
			t.Errorf("React Files bridge missing preview delegation %q", marker)
		}
	}
	for _, marker := range []string{"remotee-react-files-preview", "resolveItem", "onPreview", "onInfo"} {
		if !strings.Contains(bridgeHook, marker) {
			t.Errorf("React Files bridge hook missing preview ownership %q", marker)
		}
	}
	for _, marker := range []string{"readClientFile", "ClientPreviewContent", "URL.createObjectURL", "URL.revokeObjectURL", "client-drive-preview-modal"} {
		if !strings.Contains(clientPreview, marker) {
			t.Errorf("React Client Drive preview missing %q", marker)
		}
	}
	for _, marker := range []string{"readClientText", "writeClientText", "ClientDriveConflict", "client-drive-text-editor-modal"} {
		if !strings.Contains(clientEditor, marker) {
			t.Errorf("React Client Drive text editor missing %q", marker)
		}
	}
	for _, marker := range []string{"ClientDrivePreviewModal", "ClientDriveTextEditorModal"} {
		if !strings.Contains(clientOverlays, marker) {
			t.Errorf("React Client Drive overlays missing %q", marker)
		}
	}
	for _, marker := range []string{"function openFilePreview", "window.RemoteeNavigation?.getRoute?.()", "RemoteeReactScreens?.previewFile?.(route?.fileVolumeId || 'samba', normalized)"} {
		if !strings.Contains(legacy, marker) {
			t.Errorf("legacy Files compatibility preview adapter missing %q", marker)
		}
	}
	for _, forbidden := range []string{
		"activeTextDocument", "imageViewerState", "videoViewerPipMinimized", "videoViewerInlinePip", "videoProgressState",
		"videoProgressSaveTimer", "openTextEditor", "saveTextEditor", "closeTextEditor", "openImageViewer", "closeImageViewer",
		"openVideoViewer", "closeVideoViewer", "persistVideoProgress", "mountFileViewerControls", "file-video-player",
		"file-image-viewer-modal", "file-text-modal", "legacyFileViewer", "/api/files/video-progress", "fileMediaUrl",
		"file-context-menu", "file-info-modal", "file-move-picker-modal", "activeUploadSession", "activeArchiveJob",
	} {
		if strings.Contains(legacy, forbidden) {
			t.Errorf("legacy Files runtime still owns retired viewer lifecycle %q", forbidden)
		}
	}
}

func loadI18nMessages(t *testing.T, root string) map[string]map[string]any {
	t.Helper()
	catalog := readUIFile(t, root, "i18n-catalog.js")
	const prefix = "const messages = "
	start := strings.Index(catalog, prefix)
	if start < 0 {
		t.Fatal("i18n catalog does not expose JSON messages")
	}
	start += len(prefix)
	end := strings.Index(catalog[start:], ";\n  const legacy")
	if end < 0 {
		t.Fatal("i18n catalog messages terminator not found")
	}
	var messages map[string]map[string]any
	if err := json.Unmarshal([]byte(catalog[start:start+end]), &messages); err != nil {
		t.Fatalf("decode i18n messages: %v", err)
	}
	return messages
}

func TestI18nCatalogSupportsExactlyVietnameseAndEnglish(t *testing.T) {
	root := uiRootForTest(t)
	messages := loadI18nMessages(t, root)
	if len(messages) != 2 || messages["vi"] == nil || messages["en"] == nil {
		t.Fatalf("i18n locales = %v, want exactly vi and en", mapsKeys(messages))
	}
	if len(messages["vi"]) == 0 || len(messages["vi"]) != len(messages["en"]) {
		t.Fatalf("i18n key counts differ: vi=%d en=%d", len(messages["vi"]), len(messages["en"]))
	}
	for key, vietnamese := range messages["vi"] {
		english, ok := messages["en"][key]
		if !ok {
			t.Fatalf("English catalog missing key %q", key)
		}
		assertI18nValueShape(t, key, vietnamese, english)
	}
	bootstrap := readUIFile(t, filepath.Join(reactUIRoot(t), "src", "features", "legacy"), "LegacyApplication.tsx")
	catalogIndex := strings.Index(bootstrap, "'/assets/i18n-catalog.js'")
	engineIndex := strings.Index(bootstrap, "'/assets/i18n.js'")
	if catalogIndex < 0 || engineIndex <= catalogIndex {
		t.Fatal("authenticated bootstrap must load the i18n catalog before the compatibility engine")
	}
}

func assertI18nValueShape(t *testing.T, key string, vietnamese, english any) {
	t.Helper()
	viMap, viIsMap := vietnamese.(map[string]any)
	enMap, enIsMap := english.(map[string]any)
	if viIsMap != enIsMap {
		t.Fatalf("i18n key %q has different value types between vi and en", key)
	}
	if !viIsMap {
		if _, ok := vietnamese.(string); !ok {
			t.Fatalf("Vietnamese i18n key %q must be a string or plural object", key)
		}
		if _, ok := english.(string); !ok {
			t.Fatalf("English i18n key %q must be a string or plural object", key)
		}
		return
	}
	if len(viMap) != len(enMap) {
		t.Fatalf("plural key %q has different category counts", key)
	}
	for category, viValue := range viMap {
		enValue, ok := enMap[category]
		if !ok {
			t.Fatalf("English plural key %q missing category %q", key, category)
		}
		if _, ok := viValue.(string); !ok {
			t.Fatalf("Vietnamese plural key %q category %q is not a string", key, category)
		}
		if _, ok := enValue.(string); !ok {
			t.Fatalf("English plural key %q category %q is not a string", key, category)
		}
	}
}

func mapsKeys(values map[string]map[string]any) []string {
	keys := make([]string, 0, len(values))
	for key := range values {
		keys = append(keys, key)
	}
	return keys
}

func TestI18nEngineProvidesKeyedTranslationAndLocaleFormatting(t *testing.T) {
	root := uiRootForTest(t)
	engine := readUIFile(t, root, "i18n.js")
	for _, marker := range []string{"function t(key", "Intl.PluralRules", "data-i18n-attrs", "function translate(root = document)", "function syncDocumentLanguage", "formatRelativeTime", "Intl.Collator", "remotee-language-change", "remotee-i18n-ready"} {
		if !strings.Contains(engine, marker) {
			t.Fatalf("i18n.js missing keyed i18n contract %q", marker)
		}
	}
	for _, forbidden := range []string{"new MutationObserver", "pendingMutation", "requestAnimationFrame(flushMutationTranslations)", "translate(document)", "startObserver", "observer.observe(document.documentElement"} {
		if strings.Contains(engine, forbidden) {
			t.Fatalf("i18n.js still owns global mutation translation lifecycle %q", forbidden)
		}
	}
}

func TestUserFacingStorageBrandDoesNotExposeSamba(t *testing.T) {
	root := uiRootForTest(t)
	forbidden := []string{
		"Samba Workspace",
		"SAMBA WORKSPACE",
		"Tệp Samba",
		"Samba file",
		"Chọn tệp từ Samba",
		"Đính kèm tệp từ Samba",
		"Chọn tệp Samba",
		"Đường dẫn Samba",
		"Share Samba",
		" · Samba",
	}

	check := func(path, name string) {
		t.Helper()
		source := readUIFile(t, path, name)
		for _, marker := range forbidden {
			if strings.Contains(source, marker) {
				t.Errorf("%s exposes legacy storage brand %q", name, marker)
			}
		}
	}

	check(root, "i18n-catalog.js")
	retiredRoot := filepath.Join(root, "retired")
	for _, name := range []string{"app.js", "login.js"} {
		check(retiredRoot, name)
	}
	for _, name := range retiredLegacyHTMLFiles(t) {
		check(retiredRoot, name)
	}
}

func TestEveryReferencedI18nKeyExistsInBothCatalogs(t *testing.T) {
	root := uiRootForTest(t)
	messages := loadI18nMessages(t, root)
	references := map[string][]string{}

	collectHTML := func(path, name string) {
		t.Helper()
		source := readUIFile(t, path, name)
		for _, match := range i18nTextKeyPattern.FindAllStringSubmatch(source, -1) {
			references[match[1]] = append(references[match[1]], name)
		}
		for _, match := range i18nAttrsPattern.FindAllStringSubmatch(source, -1) {
			for _, binding := range strings.Split(match[1], ";") {
				parts := strings.SplitN(strings.TrimSpace(binding), ":", 2)
				if len(parts) == 2 && strings.TrimSpace(parts[1]) != "" {
					key := strings.TrimSpace(parts[1])
					references[key] = append(references[key], name)
				}
			}
		}
	}
	retiredRoot := filepath.Join(root, "retired")
	for _, name := range retiredLegacyHTMLFiles(t) {
		collectHTML(retiredRoot, name)
	}

	jsEntries, err := os.ReadDir(root)
	if err != nil {
		t.Fatalf("read UI root: %v", err)
	}
	for _, entry := range jsEntries {
		if entry.IsDir() || filepath.Ext(entry.Name()) != ".js" || entry.Name() == "i18n-catalog.js" {
			continue
		}
		source := readUIFile(t, root, entry.Name())
		for _, match := range i18nJavaScriptPattern.FindAllStringSubmatch(source, -1) {
			references[match[1]] = append(references[match[1]], entry.Name())
		}
	}

	for key, locations := range references {
		if _, ok := messages["vi"][key]; !ok {
			t.Errorf("Vietnamese catalog missing referenced key %q from %s", key, strings.Join(locations, ", "))
		}
		if _, ok := messages["en"][key]; !ok {
			t.Errorf("English catalog missing referenced key %q from %s", key, strings.Join(locations, ", "))
		}
	}
}

func TestFrontendLocaleFormattingIsCentralized(t *testing.T) {
	root := uiRootForTest(t)
	entries, err := os.ReadDir(root)
	if err != nil {
		t.Fatalf("read UI root: %v", err)
	}
	for _, entry := range entries {
		if entry.IsDir() || filepath.Ext(entry.Name()) != ".js" || entry.Name() == "i18n-catalog.js" || entry.Name() == "i18n.js" {
			continue
		}
		source := readUIFile(t, root, entry.Name())
		for _, forbidden := range []struct {
			pattern *regexp.Regexp
			label   string
		}{
			{regexp.MustCompile(`['"](?:vi-VN|en-US)['"]`), "hard-coded locale tag"},
			{regexp.MustCompile(`localeCompare\([^\n]*['"]vi['"]`), "hard-coded Vietnamese collation"},
			{regexp.MustCompile(`toLocale(?:String|LowerCase|DateString)\(['"]vi`), "hard-coded Vietnamese locale method"},
		} {
			if forbidden.pattern.MatchString(source) {
				t.Errorf("%s contains %s; use RemoteeI18n helpers", entry.Name(), forbidden.label)
			}
		}
	}
}

func TestAPIRequestsAdvertiseSelectedLanguage(t *testing.T) {
	api := readUIFile(t, filepath.Join(reactUIRoot(t), "src", "lib"), "api.ts")
	for _, marker := range []string{"Accept-Language", "currentLanguage()", "headers.set('Accept-Language'"} {
		if !strings.Contains(api, marker) {
			t.Fatalf("typed API client missing language contract %q", marker)
		}
	}
}

func TestLanguageSelectorsOfferOnlySupportedLocales(t *testing.T) {
	login := readUIFile(t, filepath.Join(reactUIRoot(t), "src", "features", "login"), "LoginPage.tsx")
	vi := strings.Index(login, `<option value="vi">`)
	en := strings.Index(login, `<option value="en">`)
	if vi < 0 || en <= vi {
		t.Fatal("React Login language selector must offer exactly vi then en")
	}

	settings := readUIFile(t, filepath.Join(reactUIRoot(t), "src", "features", "settings", "components"), "GeneralSettings.tsx")
	vi = strings.Index(settings, `<option value="vi">`)
	en = strings.Index(settings, `<option value="en">`)
	if vi < 0 || en <= vi {
		t.Fatal("React Settings language selector must offer exactly vi then en")
	}
}

func TestReactLoginIsIsolatedFromAuthenticatedUI(t *testing.T) {
	reactRoot := reactUIRoot(t)
	login := readUIFile(t, filepath.Join(reactRoot, "src", "features", "login"), "LoginPage.tsx")
	app := readUIFile(t, filepath.Join(reactRoot, "src"), "App.tsx")
	vite := readUIFile(t, reactRoot, "vite.config.ts")
	for _, required := range []string{"authApi.login", "safeNextPath", "rememberLoginStorageKey", `className="react-login-card"`, `autoComplete="username"`, `autoComplete="current-password"`} {
		if !strings.Contains(login, required) {
			t.Fatalf("React Login missing isolated ownership marker %q", required)
		}
	}
	for _, forbidden := range []string{"AuthenticatedShell", "RemoteeCommandBridge", "app-shell", "/assets/login.js", "/assets/login.css"} {
		if strings.Contains(login, forbidden) {
			t.Fatalf("React Login includes authenticated or retired compatibility marker %q", forbidden)
		}
	}
	for _, marker := range []string{"pathname === '/login'", "<LoginPage />"} {
		if !strings.Contains(app, marker) {
			t.Fatalf("React app does not route /login through LoginPage via %q", marker)
		}
	}
	for _, forbidden := range []string{"legacy-login.html", "'login.js'", "'login.css'"} {
		if strings.Contains(vite, forbidden) {
			t.Fatalf("Vite still publishes retired login compatibility asset %q", forbidden)
		}
	}
}

func TestOperationalDomainAssetsRemainSplitAndLazy(t *testing.T) {
	reactRoot := reactUIRoot(t)
	app := readRetiredLegacyApp(t)
	index := readRetiredLegacyIndex(t)
	privateDrive := readUIFile(t, filepath.Join(reactRoot, "src", "features", "files", "private-drive", "hooks"), "usePrivateDrive.ts")
	sharing := readUIFile(t, filepath.Join(reactRoot, "src", "features", "files", "sharing", "hooks"), "useFileSharing.ts")
	sharingAPI := readUIFile(t, filepath.Join(reactRoot, "src", "features", "files", "sharing"), "sharing-api.ts")
	filesCSS := readUIFile(t, filepath.Join(reactRoot, "src", "features", "files"), "files.css")
	if strings.Contains(app, "function loadSecurityCenter()") || strings.Contains(app, "function enhanceFilesScreen()") || strings.Contains(app, "RemoteePrivateDrive") {
		t.Fatal("domain implementations must not move back into app.js")
	}
	for _, marker := range []string{"privateDriveKeys.root", "fileActions", "openShareSettings"} {
		if !strings.Contains(privateDrive, marker) {
			t.Fatalf("React Private Drive entry point missing %q", marker)
		}
	}
	for _, marker := range []string{"fileSharingKeys.root", "invalidateQueries", "revoke"} {
		if !strings.Contains(sharing, marker) {
			t.Fatalf("React Files sharing entry point missing %q", marker)
		}
	}
	if !strings.Contains(sharingAPI, "/api/file-shares") {
		t.Fatal("typed React sharing API must own /api/file-shares")
	}
	if !strings.Contains(filesCSS, "@import './storage-workspace.css';") {
		t.Error("React Files bundle must import the Files-owned workspace stylesheet")
	}
	if strings.Contains(app, "/assets/storage-workspace.css") || strings.Contains(index, "/assets/storage-workspace.css") {
		t.Error("Files workspace stylesheet must be owned by the React Files bundle")
	}
	for _, forbidden := range []string{
		"/assets/private-drive.js", "/assets/private-drive.css", "/assets/screens/files.html",
		"/assets/security-center.js", "/assets/security-access.css", "/assets/screens/security.html",
		"/api/file-shares", "file-share-history-modal", "share-modal", "data-file-share", "data-drive-share",
	} {
		if strings.Contains(app, forbidden) || strings.Contains(index, forbidden) {
			t.Errorf("retired domain asset or runtime ownership must not be referenced: %q", forbidden)
		}
	}
	for _, forbidden := range []string{"function loadScreenStyle", "function loadScreenScript", "ensureScreenStyles(screen)", "ensureScreenScripts(screen)"} {
		if strings.Contains(app, forbidden) {
			t.Errorf("app.js still owns retired screen asset lifecycle %q", forbidden)
		}
	}
}

func TestLegacyCSSAndScreenAssetsAreBundleOnly(t *testing.T) {
	legacyRoot := uiRootForTest(t)
	reactRoot := reactUIRoot(t)
	vite := readUIFile(t, reactRoot, "vite.config.ts")
	rootStyles := readUIFile(t, filepath.Join(reactRoot, "src"), "styles.css")
	filesStyles := readUIFile(t, filepath.Join(reactRoot, "src", "features", "files"), "files.css")

	for _, name := range []string{"styles.css", "tokens.css", "shell.css", "quality.css", "motion.css"} {
		if _, err := os.Stat(filepath.Join(legacyRoot, name)); err != nil {
			t.Fatalf("compile-time compatibility stylesheet %s must remain available: %v", name, err)
		}
		if !strings.Contains(rootStyles, `../legacy/`+name) {
			t.Fatalf("React root bundle must import compile-time stylesheet %s", name)
		}
		if strings.Contains(vite, `"`+name+`"`) || strings.Contains(vite, `'`+name+`'`) {
			t.Fatalf("Vite must not publish standalone compatibility stylesheet %s", name)
		}
	}
	if !strings.Contains(filesStyles, "@import './storage-workspace.css';") {
		t.Fatal("React Files bundle must import its workspace stylesheet")
	}
	if _, err := os.Stat(filepath.Join(reactRoot, "src", "features", "files", "storage-workspace.css")); err != nil {
		t.Fatalf("React Files workspace stylesheet must remain available: %v", err)
	}
	if _, err := os.Stat(filepath.Join(legacyRoot, "storage-workspace.css")); !os.IsNotExist(err) {
		t.Fatal("Files workspace stylesheet must not remain under ui/legacy")
	}
	if strings.Contains(vite, "'storage-workspace.css'") || strings.Contains(vite, `"storage-workspace.css"`) {
		t.Fatal("Vite must not publish the Files workspace stylesheet standalone")
	}
	for _, marker := range []string{"activeLegacyAssetPaths", "activeLegacyAssetPaths.has(decoded)", "decoded.startsWith('symbol/')"} {
		if !strings.Contains(vite, marker) {
			t.Fatalf("Vite compatibility server missing explicit publication boundary %q", marker)
		}
	}
	if strings.Contains(vite, "'screens'") || strings.Contains(vite, `"screens"`) {
		t.Fatal("Vite must not copy or serve the retired screens directory")
	}
}

func TestOperationalStylesDeclareResponsiveLayouts(t *testing.T) {
	root := uiRootForTest(t)
	for _, name := range []string{"shell.css", "quality.css"} {
		source := readUIFile(t, root, name)
		if !strings.Contains(source, "@media") {
			t.Fatalf("%s must define responsive behavior", name)
		}
	}
	filesWorkspace := readUIFile(t, filepath.Join(reactUIRoot(t), "src", "features", "files"), "storage-workspace.css")
	if !strings.Contains(filesWorkspace, "@media") {
		t.Fatal("React Files workspace stylesheet must define responsive behavior")
	}
	for domain, file := range map[string]string{"Dashboard": "dashboard/dashboard.css", "Containers": "containers/containers.css", "Access": "access/access.css", "Activity": "activity/activity.css", "Settings": "settings/settings.css", "Security": "security/security.css"} {
		source := readUIFile(t, filepath.Join(reactUIRoot(t), "src", "features"), file)
		if !strings.Contains(source, "@media") {
			t.Fatalf("React %s CSS must define responsive behavior", domain)
		}
	}
}

func TestSidebarNavigationLabelsDoNotInheritLegacyIconSizing(t *testing.T) {
	shell := readUIFile(t, uiRootForTest(t), "shell.css")
	for _, marker := range []string{
		`.nav-item > span:not(.nav-icon)`,
		`font: inherit`,
		`width: auto`,
	} {
		if !strings.Contains(shell, marker) {
			t.Fatalf("shell.css missing sidebar label reset %q", marker)
		}
	}
}

func TestOperationalLandmarksExposeAccessibleState(t *testing.T) {
	reactRoot := reactUIRoot(t)
	shell := readUIFile(t, filepath.Join(reactRoot, "src", "features", "shell"), "AuthenticatedShell.tsx")
	sidebar := readUIFile(t, filepath.Join(reactRoot, "src", "features", "shell"), "Sidebar.tsx")
	securityPage := readUIFile(t, filepath.Join(reactRoot, "src", "features", "security"), "SecurityPage.tsx")
	securityPosture := readUIFile(t, filepath.Join(reactUIRoot(t), "src", "features", "security", "components"), "SecurityPosture.tsx")
	auditDrawer := readUIFile(t, filepath.Join(reactUIRoot(t), "src", "features", "activity", "components"), "AuditDetailDrawer.tsx")
	for _, contract := range []struct {
		name     string
		source   string
		required []string
	}{
		{"AuthenticatedShell.tsx", shell, []string{`className="skip-link"`, `href="#screen-root"`, `id="screen-root"`, `aria-live="polite"`}},
		{"Sidebar.tsx", sidebar, []string{`<nav className="navigation" aria-label=`, `aria-current={active ? 'page' : undefined}`}},
		{"SecurityPage.tsx", securityPage, []string{`data-react-security="true"`, `aria-busy={refreshing || mutations.busy}`}},
		{"SecurityPosture.tsx", securityPosture, []string{`aria-live="polite"`, `aria-busy={refreshing}`}},
		{"AuditDetailDrawer.tsx", auditDrawer, []string{`role="dialog"`, `aria-modal="true"`, `aria-labelledby="audit-detail-title"`, `aria-label={tx('audit.closeDetail'`}},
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

func TestReactDomainEscapeGuardsUseMountedReauthPresence(t *testing.T) {
	root := filepath.Join(reactUIRoot(t), "src", "features")
	for name, source := range map[string]string{
		"ContainersPage.tsx":        readUIFile(t, filepath.Join(root, "containers"), "ContainersPage.tsx"),
		"useFilesModalLifecycle.ts": readUIFile(t, filepath.Join(root, "files", "hooks"), "useFilesModalLifecycle.ts"),
	} {
		if !strings.Contains(source, `document.querySelector('#security-reauth-modal')`) {
			t.Errorf("%s must block Escape while the React re-auth host is mounted", name)
		}
		if strings.Contains(source, `!document.querySelector('#security-reauth-modal')?.classList.contains('hidden')`) {
			t.Errorf("%s must not treat an absent React re-auth host as open", name)
		}
	}
}

func TestOperationalOverlaysManageKeyboardFocus(t *testing.T) {
	audit := readUIFile(t, filepath.Join(reactUIRoot(t), "src", "features", "activity", "components"), "AuditDetailDrawer.tsx")
	securityReauth := readUIFile(t, filepath.Join(reactUIRoot(t), "src", "features", "security", "components"), "SecurityReauthDialog.tsx")
	securityDialogs := readUIFile(t, filepath.Join(reactUIRoot(t), "src", "features", "security", "components"), "SecurityDialogFrame.tsx")
	feedback := readUIFile(t, filepath.Join(reactUIRoot(t), "src", "features", "feedback"), "FeedbackProvider.tsx")
	modalHost := readUIFile(t, filepath.Join(reactUIRoot(t), "src", "features", "feedback"), "modal-host.ts")
	chatComposer := readUIFile(t, filepath.Join(reactUIRoot(t), "src", "features", "chat", "components"), "MessageComposer.tsx")
	chatDialogs := readUIFile(t, filepath.Join(reactUIRoot(t), "src", "features", "chat", "components"), "NewConversationDialog.tsx") + readUIFile(t, filepath.Join(reactUIRoot(t), "src", "features", "chat", "components"), "EditMessageDialog.tsx")
	containers := readUIFile(t, filepath.Join(reactUIRoot(t), "src", "features", "containers"), "ContainersPage.tsx")
	for name, contract := range map[string]struct {
		source  string
		markers []string
	}{
		"MessageComposer.tsx":      {chatComposer, []string{"onKeyDown", "event.key === 'Enter'", "!event.shiftKey", "event.currentTarget.form?.requestSubmit()"}},
		"Chat dialogs":             {chatDialogs, []string{"event.key === 'Escape'", "document.addEventListener('keydown'", "document.removeEventListener('keydown'"}},
		"ContainersPage.tsx":       {containers, []string{"closeOnEscape", "stopImmediatePropagation", "react-domain-modal-open"}},
		"AuditDetailDrawer.tsx":    {audit, []string{"previousFocus", "keyboardEvent.key !== 'Escape'", "stopImmediatePropagation", "react-domain-modal-open"}},
		"SecurityReauthDialog.tsx": {securityReauth, []string{"previousFocus", "event.key !== 'Escape'", "subscribeSecurityReauthentication", "data-react-security-reauth"}},
		"SecurityDialogFrame.tsx":  {securityDialogs, []string{"previousFocus", "event.key === 'Escape'", "role=\"dialog\"", "aria-modal=\"true\""}},
		"FeedbackProvider.tsx":     {feedback, []string{"previousFocus", "event.key === 'Escape'", "event.key === 'Tab'", "system-dialog-open", "dialogQueueRef"}},
		"modal-host.ts":            {modalHost, []string{"modalHostState", "modalFocusableSelector", "RemoteeModalHostApi", "previousFocus"}},
	} {
		for _, marker := range contract.markers {
			if !strings.Contains(contract.source, marker) {
				t.Fatalf("%s missing focus or failure-state contract %q", name, marker)
			}
		}
	}
}

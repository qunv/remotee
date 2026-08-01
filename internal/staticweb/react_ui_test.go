package staticweb

import (
	"encoding/json"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func reactUIRoot(t *testing.T) string {
	t.Helper()
	_, testFile, _, ok := runtime.Caller(0)
	if !ok {
		t.Fatal("cannot locate React UI contract test")
	}
	return filepath.Join(filepath.Dir(testFile), "..", "..", "ui")
}

func TestReactTechnologyStackContract(t *testing.T) {
	root := reactUIRoot(t)
	data, err := os.ReadFile(filepath.Join(root, "package.json"))
	if err != nil {
		t.Fatal(err)
	}
	var manifest struct {
		Dependencies    map[string]string `json:"dependencies"`
		DevDependencies map[string]string `json:"devDependencies"`
	}
	if err := json.Unmarshal(data, &manifest); err != nil {
		t.Fatalf("decode package.json: %v", err)
	}
	contracts := map[string]struct {
		version string
		major   string
	}{
		"react":                 {manifest.Dependencies["react"], "19"},
		"react-dom":             {manifest.Dependencies["react-dom"], "19"},
		"@tanstack/react-query": {manifest.Dependencies["@tanstack/react-query"], "5"},
		"lucide-react":          {manifest.Dependencies["lucide-react"], "1"},
		"typescript":            {manifest.DevDependencies["typescript"], "7"},
		"vite":                  {manifest.DevDependencies["vite"], "8"},
		"tailwindcss":           {manifest.DevDependencies["tailwindcss"], "4"},
		"@tailwindcss/vite":     {manifest.DevDependencies["@tailwindcss/vite"], "4"},
	}
	for name, contract := range contracts {
		version := strings.TrimLeft(contract.version, "^~>=< ")
		if version == "" || !strings.HasPrefix(version, contract.major+".") {
			t.Errorf("%s version = %q, want major %s", name, contract.version, contract.major)
		}
	}

	markers := map[string][]string{
		"vite.config.ts":                                                            {"@tailwindcss/vite", "@vitejs/plugin-react", "legacyCompatibilityPlugin"},
		"src/main.tsx":                                                              {"createRoot", "QueryClientProvider"},
		"src/features/login/LoginPage.tsx":                                          {"useMutation", "authApi.login", "lucide-react"},
		"src/lib/api.ts":                                                            {"reauthRequired", "requestSecurityReauthentication", "REAUTH_UNAVAILABLE", "apiRequest<T>(path, options, true)", "redirectToLogin", "response.status === 401", "authApi", "logout"},
		"src/features/shell/AuthenticatedShell.tsx":                                 {"id=\"app-shell\"", "id=\"screen-root\"", "<UiPreferencesProvider", "<I18nProvider", "<NavigationProvider", "useI18n", "useNavigation", "screens={screens}", "<NotificationProvider", "<ChatShellProvider", "<FriendsProvider", "<CompatibilityBridge", "authApi.logout", "queryClient.clear", "<Sidebar", "<Topbar", "<FriendsSidebar", "<SecurityReauthDialog", "<CommandPalette", "memo(function ScreenHost"},
		"src/features/shell/Sidebar.tsx":                                            {"data-screen={item.screen}", "id=\"logout-button\"", "onClick={onLogout}", "aria-busy={loggingOut}", "navigationGroups", "useI18n"},
		"src/features/shell/Topbar.tsx":                                             {"id=\"page-kicker\"", "id=\"page-title\"", "heading.kickerKey", "heading.titleKey", "id=\"command-palette-trigger\"", "useUiPreferences", "useI18n", "uiPreferences.toggleTheme", "lucide-react"},
		"src/features/shell/navigation.ts":                                          {"ScreenName", "ScreenRoute", "NavigationOptions", "navigationGroups", "screenHeadings", "routeFromLocation", "routeForScreen", "pathForRoute", "canOpenScreen"},
		"src/features/shell/NavigationProvider.tsx":                                 {"window.RemoteeNavigation", "window.addEventListener('popstate'", "document.addEventListener('click'", "remotee-navigation-change", "closeScreenModalHosts", "RemoteeModalHost?.closeHost", "useI18n", "mountScreen", "unmountScreen", "refreshScreen"},
		"src/features/i18n/I18nProvider.tsx":                                        {"useUiPreferences", "runtime.setLanguage", "#app-shell", "new MutationObserver", "window.queueMicrotask", "runtime.translate", "useI18n"},
		"src/features/shell/screen-lifecycle.ts":                                    {"ScreenLifecycleAdapter", "mountScreen", "unmountScreen", "refreshScreen", "adapter.mountDashboard", "adapter.mountFiles", "adapter.mountSecurity"},
		"src/features/legacy/CompatibilityBridge.tsx":                               {"useLayoutEffect", "window.RemoteeCommandBridge", "apiRequest", "useNavigation", "screens.navigateFiles", "screens.previewFile", "screens.shareFile", "syncCurrentUser", "RemoteeNotifications", "RemoteeFriends"},
		"src/features/command-palette/CommandPalette.tsx":                           {"useCommandPalette", "useI18n", "command-palette-backdrop", "role=\"dialog\"", "window.RemoteeCommandPalette", "setDebouncedQuery", "event.ctrlKey || event.metaKey"},
		"src/features/command-palette/command-palette-api.ts":                       {"apiRequest", "/api/docker/containers", "/api/files/search", "/api/profiles", "/api/chat/conversations", "/api/audit"},
		"src/features/command-palette/command-palette-model.ts":                     {"CommandPaletteResult", "commandScore", "groupCommandResults"},
		"src/features/command-palette/hooks/useCommandPalette.ts":                   {"useQuery", "staleTime", "containerCommand", "shareCommand", "bridge?.shareFile"},
		"src/features/feedback/FeedbackProvider.tsx":                                {"window.RemoteeUIFeedback", "window.systemToast", "window.systemConfirm", "window.systemPrompt", "system-dialog-backdrop", "toast-region", "dialogQueueRef", "useLayoutEffect"},
		"src/features/feedback/feedback-types.ts":                                   {"RemoteeFeedbackApi", "FeedbackPromptOptions", "RemoteeModalHostApi"},
		"src/features/feedback/modal-host.ts":                                       {"createModalHost", "modalHostState", "modalFocusableSelector", "domain-modal-open"},
		"src/features/preferences/UiPreferencesProvider.tsx":                        {"useSettings", "settingsApi.update", "window.RemoteePreferences", "matchMedia", "broadcastPreferences", "350"},
		"src/features/preferences/preferences-cache.ts":                             {"remotee-ui-settings", "remotee-ui-settings-owner", "remotee-language", "remotee-theme", "loadCachedPreferences", "persistCachedPreferences"},
		"src/features/preferences/preferences-dom.ts":                               {"applyPreferencesToDocument", "root.dataset.theme", "root.dataset.density", "--primary", "theme-color", "RemoteeFriends", "broadcastPreferences"},
		"src/features/notifications/NotificationProvider.tsx":                       {"useQuery", "notificationApi.health", "refetchInterval", "window.RemoteeNotifications", "useNavigation", "useUiPreferences"},
		"src/features/notifications/NotificationCenter.tsx":                         {"data-react-notification-center", "data-react-health-status", "id=\"notification-panel\"", "id=\"notification-list\"", "data-notification-pin"},
		"src/features/notifications/notification-api.ts":                            {"apiRequest", "/api/dashboard", "/api/system/metrics", "Promise.allSettled", "signal"},
		"src/features/notifications/notification-model.ts":                          {"notificationReducer", "transitionCondition", "metricConditionLevel", "notificationMaxItems", "window.localStorage"},
		"src/features/notifications/notification-types.ts":                          {"NotificationItem", "NotificationConditionLevel", "RemoteeNotificationsApi"},
		"src/features/friends/FriendsProvider.tsx":                                  {"useFriends", "useFriendMutations", "window.RemoteeFriends", "friends-sidebar-open", "markAcceptancesRead", "useChatShell"},
		"src/features/friends/friends-api.ts":                                       {"apiRequest", "/api/chat/friends", "/api/friends/requests", "/api/friends/notifications", "/api/chat/presence"},
		"src/features/friends/friends-model.ts":                                     {"visibleFriendAcceptances", "sortedFriends", "recentFriends", "friendsUnreadCount", "friendPresenceLabel"},
		"src/features/friends/hooks/useFriends.ts":                                  {"useQuery", "friendsQueryKey", "refetchInterval: 10_000", "refetchIntervalInBackground: false"},
		"src/features/friends/hooks/useFriendMutations.ts":                          {"useMutation", "friendsQueryKey", "markNotificationsRead", "dismissNotification", "updatePresence"},
		"src/features/friends/components/FriendsQuickCenter.tsx":                    {"id=\"friends-quick-center\"", "id=\"friends-sidebar-button\"", "FriendRequestItem", "FriendAcceptanceItem", "FriendPerson"},
		"src/features/friends/components/FriendsSidebar.tsx":                        {"data-react-friends=\"true\"", "id=\"friends-sidebar\"", "id=\"friends-search\"", "activity-visibility-toggle"},
		"src/features/dashboard/DashboardPage.tsx":                                  {"useQuery", "data-react-dashboard", "MetricChart", "GaugeCard"},
		"src/features/dashboard/dashboard-model.ts":                                 {"defaultPreferences", "buildAttention", "severityFor"},
		"src/features/dashboard/components/DashboardSummary.tsx":                    {"HealthBanner", "WorkloadTable", "AttentionList"},
		"src/features/dashboard/components/TelemetryPanels.tsx":                     {"MetricChart", "GaugeCard", "NetworkPanel"},
		"src/features/dashboard/dashboard-api.ts":                                   {"apiRequest", "/api/dashboard", "/api/system/metrics", "/api/docker/stacks"},
		"src/features/dashboard/dashboard-bridge.tsx":                               {"createRoot", "QueryClientProvider", "DashboardPage", "invalidateQueries"},
		"src/features/containers/ContainersPage.tsx":                                {"useQuery", "data-react-containers", "StackWorkspace", "ContainerWorkspace", "ImageWorkspace"},
		"src/features/containers/docker-api.ts":                                     {"apiRequest", "/api/docker/stacks", "/api/docker/containers", "/api/docker/images", "restoreStackBackup", "/restore", "drillStackBackup", "/drill", "saveStackRestoreDrillPolicy", "/drill-policy", "createStackNotificationRoute", "testStackNotificationRoute", "retryStackNotificationDelivery"},
		"src/features/containers/StackAutomationPane.tsx":                           {"BackupDrillPolicyControls", "BackupRunRow", "NotificationRoutingCard", "promptAction", "restoreStackBackup", "drillStackBackup", "saveStackRestoreDrillPolicy", "createStackNotificationRoute", "testStackNotificationRoute", "retryStackNotificationDelivery", "notificationSummary"},
		"src/features/containers/IntegrationProfilesCard.tsx":                       {"IntegrationKind", "slack", "telegram", "smtp", "Credentials JSON (write-only)", "webhookUrl", "botToken", "fromAddress"},
		"src/features/containers/containers-bridge.tsx":                             {"createRoot", "QueryClientProvider", "ContainersPage", "invalidateQueries"},
		"src/features/containers/StackEditorModal.tsx":                              {"useMutation", "stack-editor-form", "generateStackCompose", "stack-secret-list"},
		"src/features/containers/StackDetailModal.tsx":                              {"useQuery", "stack-detail-modal", "stack-log-output", "stack-topology-svg", "stack-version-list"},
		"src/features/files/FilesPage.tsx":                                          {"useFilesWorkspaceData", "useFilesOperations", "useFileSharing", "FilesWorkspace", "SharingOverlays"},
		"src/features/files/components/FilesWorkspace.tsx":                          {"data-react-files", "FileBrowser", "PrivateDriveCommandbar", "FileSharingController", "QueryNotice"},
		"src/features/files/components/FilesOverlays.tsx":                           {"FilePreviewModal", "FileInfoModal", "FileMutationModal", "TransferPanel", "FileSharingController"},
		"src/features/files/hooks/useFilesWorkspaceData.ts":                         {"useInfiniteQuery", "filesApi.list", "fetchNextPage"},
		"src/features/files/files-api.ts":                                           {"apiRequest", "/api/storage/volumes", "/api/files", "/api/files/info", "/api/files/text", "/api/files/media"},
		"src/features/files/files-bridge.tsx":                                       {"createRoot", "QueryClientProvider", "FilesPage", "invalidateQueries", "navigateFiles", "previewFile", "remotee-react-files-preview", "shareFile", "remotee-react-files-share"},
		"src/features/files/components/FileBrowser.tsx":                             {"FileTable", "FileGrid", "FileActions"},
		"src/features/files/private-drive/components/PrivateDriveCommandbar.tsx":    {"private-drive-commandbar", "data-react-private-drive-commandbar", "data-private-drive-view"},
		"src/features/files/private-drive/private-drive-api.ts":                     {"apiRequest", "/api/drive/search", "/api/drive/trash", "/api/drive/versions", "/api/drive/file-requests"},
		"src/features/files/private-drive/hooks/usePrivateDrive.ts":                 {"useMutation", "privateDriveKeys.root", "fileActions", "openShareSettings"},
		"src/features/files/private-drive/components/PrivateDriveOverlays.tsx":      {"PrivateDriveViewDialog", "PrivateDriveInspectorDialog", "FileRequestDialog", "ShareSettingsDialog"},
		"src/features/files/components/FilePreviewModal.tsx":                        {"TextPreview", "ImagePreview", "VideoPreview", "DocumentPreview", "filesApi.videoProgress", "filesApi.saveVideoProgress"},
		"src/features/files/client-drive/components/ClientDrivePreviewModal.tsx":    {"readClientFile", "ClientPreviewContent", "URL.createObjectURL", "URL.revokeObjectURL", "client-drive-preview-modal"},
		"src/features/files/client-drive/components/ClientDriveTextEditorModal.tsx": {"readClientText", "writeClientText", "ClientDriveConflict", "client-drive-text-editor-modal"},
		"src/features/files/client-drive/components/ClientDriveOverlays.tsx":        {"ClientDrivePreviewModal", "ClientDriveTextEditorModal"},
		"src/features/files/components/FileMutationModal.tsx":                       {"react-file-mutation-modal", "onCreate", "onRename"},
		"src/features/files/components/MovePickerModal.tsx":                         {"react-file-move-modal", "destinationPath", "useQuery"},
		"src/features/files/components/TextEditorModal.tsx":                         {"react-text-editor-modal", "revision", "ApiError", "status === 409", "setQueryData"},
		"src/features/files/hooks/useFilesBridge.ts":                                {"remotee-react-files-preview", "onPreview", "resolveItem"},
		"src/features/files/components/TransferPanel.tsx":                           {"react-file-transfer-panel", "onPause", "downloadUrl"},
		"src/features/files/hooks/useFileMutations.ts":                              {"useMutation", "createDirectory", "deleteItem", "confirmFileAction"},
		"src/features/files/hooks/useFileUpload.ts":                                 {"XMLHttpRequest", "FormData", "reauthRequired", "overwrite"},
		"src/features/files/hooks/useFileArchive.ts":                                {"startArchive", "archiveStatus", "cancelArchive"},
		"src/features/files/hooks/useFileClipboard.ts":                              {"selectCopy", "selectMove", "destinationPath"},
		"src/features/files/components/FileWorkspaceDialog.tsx":                     {"FileWorkspaceDialog", "file-workspace-dialog-open", "aria-modal"},
		"src/features/files/sharing/sharing-api.ts":                                 {"apiRequest", "/api/file-shares", "fileSharingKeys"},
		"src/features/files/sharing/hooks/useFileSharing.ts":                        {"useMutation", "fileSharingKeys.root", "invalidateQueries", "revoke", "remotee-react-files-share"},
		"src/features/files/sharing/components/CreateShareDialog.tsx":               {"useMutation", "chatApi.users", "privateDriveApi.saveShareOptions", "react-create-share-form"},
		"src/features/files/sharing/components/ShareHistoryDialog.tsx":              {"useQuery", "fileSharingApi.history", "data-react-share-history-token"},
		"src/features/files/sharing/components/SharingOverlays.tsx":                 {"CreateShareDialog", "ShareHistoryDialog"},
		"src/features/chat/ChatPage.tsx":                                            {"data-react-chat", "WorkspaceHeader", "ConversationList", "MessageTimeline", "MessageComposer"},
		"src/features/chat/chat-api.ts":                                             {"apiRequest", "/api/chat/conversations", "/messages", "/uploads", "/typing"},
		"src/features/chat/chat-bridge.tsx":                                         {"createRoot", "QueryClientProvider", "ChatPage", "openChatConversation", "startDirectChat"},
		"src/features/chat/ChatShellContext.tsx":                                    {"useChatConversations", "FloatingChat", "notifyChat", "remotee-react-chat-open-pip"},
		"src/features/chat/components/MessageComposer.tsx":                          {"PendingAttachments", "StoragePickerDialog", "useChatTyping"},
		"src/features/chat/components/NewConversationDialog.tsx":                    {"chatApi.users", "SearchField", "memberIds"},
		"src/features/chat/hooks/useChatMutations.ts":                               {"useMutation", "createConversation", "sendMessage", "revokeMessage"},
		"src/features/members/MembersPage.tsx":                                      {"useMembers", "data-react-members", "WorkspaceHeader", "MemberGrid", "startDirectChat"},
		"src/features/members/members-api.ts":                                       {"apiRequest", "/api/profiles", "MemberProfile"},
		"src/features/members/members-bridge.tsx":                                   {"createRoot", "QueryClientProvider", "MembersPage", "refreshMembers"},
		"src/features/members/components/MemberCard.tsx":                            {"data-view-profile", "data-message-user", "MemberAvatar", "friendshipLabel"},
		"src/features/members/hooks/useMembers.ts":                                  {"useQuery", "membersQueryKey", "refetchInterval"},
		"src/features/members/hooks/useMemberActions.ts":                            {"useMutation", "sendFriendRequest", "acceptFriendRequest", "deleteFriendRequest", "friendsQueryKey"},
		"src/features/profile/ProfilePage.tsx":                                      {"useProfile", "data-react-profile", "WorkspaceHeader", "ProfileHero", "ProfileEditForm", "ProfilePasswordForm"},
		"src/features/profile/profile-api.ts":                                       {"apiRequest", "/api/profiles/", "/api/profile/media", "/api/profile/password"},
		"src/features/profile/profile-bridge.tsx":                                   {"createRoot", "QueryClientProvider", "ProfilePage", "activeProfileId", "refreshProfile"},
		"src/features/profile/hooks/useProfile.ts":                                  {"useQuery", "profileQueryKey", "membersQueryKey", "syncCurrentUser"},
		"src/features/profile/hooks/useProfileMedia.ts":                             {"useMutation", "validateProfileMedia", "uploadMedia", "removeMedia"},
		"src/features/profile/hooks/useProfileFriendship.ts":                        {"useMutation", "sendFriendRequest", "acceptFriendRequest", "deleteFriendRequest"},
		"src/features/profile/components/ProfileHero.tsx":                           {"profile-avatar-input", "profile-cover-input", "data-profile-media-select", "ProfileActions"},
		"src/features/profile/components/ProfilePasswordForm.tsx":                   {"profile-password-form", "currentPassword", "newPassword", "minLength={8}"},
		"src/features/access/AccessPage.tsx":                                        {"useAccessControl", "data-react-access", "AccessSummary", "PermissionMatrix", "UsersWorkspace", "SitesWorkspace", "UserEditorDialog", "SiteEditorDialog"},
		"src/features/access/access-api.ts":                                         {"apiRequest", "/api/users", "/api/sites", "UserEditorInput", "SiteEditorInput"},
		"src/features/access/access-bridge.tsx":                                     {"createRoot", "QueryClientProvider", "AccessPage", "refreshAccess"},
		"src/features/access/hooks/useAccessControl.ts":                             {"useQuery", "accessUsersKey", "accessSitesKey", "refetchInterval"},
		"src/features/access/hooks/useUserMutations.ts":                             {"useMutation", "createUser", "updateUser", "deleteUser", "membersQueryKey"},
		"src/features/access/hooks/useSiteMutations.ts":                             {"useMutation", "createSite", "updateSite", "deleteSite", "accessUsersKey"},
		"src/features/access/components/UserEditorDialog.tsx":                       {"react-user-form", "user-site-accesses", "currentUserId", "role === 'admin'"},
		"src/features/access/components/SiteEditorDialog.tsx":                       {"react-site-form", "site-key", "site-display-name", "SiteEditorInput"},
		"src/features/activity/ActivityPage.tsx":                                    {"useActivity", "data-react-activity", "IntegrityBanner", "ActivitySummary", "ActivityFilters", "ActivityTable", "AuditDetailDrawer"},
		"src/features/activity/activity-api.ts":                                     {"apiRequest", "/api/audit", "/api/security/audit-integrity", "AuditEvent", "AuditIntegrity"},
		"src/features/activity/activity-bridge.tsx":                                 {"createRoot", "QueryClientProvider", "ActivityPage", "refreshActivity"},
		"src/features/activity/hooks/useActivity.ts":                                {"useQuery", "activityEventsKey", "activityIntegrityKey", "refetchInterval"},
		"src/features/activity/components/ActivityTable.tsx":                        {"audit-table-body", "data-audit-event-id", "data-inspect-audit"},
		"src/features/activity/components/AuditDetailDrawer.tsx":                    {"role=\"dialog\"", "keyboardEvent.key !== 'Escape'", "navigator.clipboard.writeText", "audit-detail-json"},
		"src/features/settings/SettingsPage.tsx":                                    {"useSettingsPreferences", "data-react-settings", "SettingsNavigation", "SettingsSaveStatus", "GeneralSettings", "AppearanceSettings", "MonitoringSettings", "AccountSettings"},
		"src/features/settings/settings-api.ts":                                     {"apiRequest", "/api/settings", "/api/settings/preferences", "UiPreferences"},
		"src/features/settings/settings-bridge.tsx":                                 {"createRoot", "QueryClientProvider", "SettingsPage", "refreshSettings"},
		"src/features/settings/hooks/useSettingsPreferences.ts":                     {"useMutation", "settingsApi.update", "remotee-ui-settings-change", "RemoteePreferences", ".preview", "350"},
		"src/features/security/SecurityPage.tsx":                                    {"useSecurityCenter", "useSecurityMutations", "data-react-security", "SecurityPosture", "SecuritySummary", "SessionsPanel", "NotificationsPanel", "TokensPanel", "AllowlistPanel", "VaultPanel", "AuditIntegrityPanel"},
		"src/features/security/security-api.ts":                                     {"apiRequest", "/api/security/reauth", "/api/security/sessions", "/api/security/tokens", "/api/security/allowlist", "/api/security/vault", "/api/security/audit-integrity"},
		"src/features/security/security-bridge.tsx":                                 {"createRoot", "QueryClientProvider", "SecurityPage", "refreshSecurity"},
		"src/features/security/security-reauth.ts":                                  {"requestSecurityReauthentication", "subscribeSecurityReauthentication", "resolveSecurityReauthentication", "rejectSecurityReauthentication"},
		"src/features/security/hooks/useSecurityCenter.ts":                          {"useQuery", "securityKeys", "enabled: admin", "refetchInterval"},
		"src/features/security/hooks/useSecurityMutations.ts":                       {"useMutation", "revokeSession", "createToken", "createAllowlist", "upsertVault", "invalidateQueries"},
		"src/features/security/components/SecurityReauthDialog.tsx":                 {"data-react-security-reauth", "security-reauth-form", "securityApi.reauthenticate", "previousFocus"},
		"src/features/security/components/TokenDialog.tsx":                          {"rawToken", "navigator.clipboard.writeText", "security-token-result", "security-token-raw"},
		"src/features/legacy/LegacyApplication.tsx":                                 {"useQuery", "authApi.me", "i18nScripts", "loadI18nRuntime", "i18nReady", "reactScreens", "screens={reactScreens}", "<AuthenticatedShell", "RemoteeReactScreens", "RemoteeReactSecurity", "mountContainers", "mountFiles", "mountChat", "mountMembers", "mountProfile", "mountAccess", "mountActivity", "mountSettings", "mountSecurity"},
		"src/components/ui/WorkspaceHeader.tsx":                                     {"ui-workspace-header", "eyebrow", "actions"},
		"src/components/ui/SegmentedTabs.tsx":                                       {"ui-segmented-tabs", "dataAttribute", "onChange"},
		"src/components/ui/SearchField.tsx":                                         {"search-control", "lucide-react"},
		"src/styles.css":                                                            {"@import \"tailwindcss\"", "components/ui/ui.css"},
	}
	for name, required := range markers {
		source, err := os.ReadFile(filepath.Join(root, name))
		if err != nil {
			t.Fatalf("read %s: %v", name, err)
		}
		for _, marker := range required {
			if !strings.Contains(string(source), marker) {
				t.Errorf("%s missing %q", name, marker)
			}
		}
	}

	shellFiles := []string{
		filepath.Join("shell", "AuthenticatedShell.tsx"),
		filepath.Join("shell", "Sidebar.tsx"),
		filepath.Join("shell", "Topbar.tsx"),
		filepath.Join("shell", "NavigationProvider.tsx"),
		filepath.Join("i18n", "I18nProvider.tsx"),
		filepath.Join("notifications", "NotificationCenter.tsx"),
		filepath.Join("friends", "components", "FriendsQuickCenter.tsx"),
		filepath.Join("friends", "components", "FriendsSidebar.tsx"),
	}
	var shellSource strings.Builder
	for _, name := range shellFiles {
		source, err := os.ReadFile(filepath.Join(root, "src", "features", name))
		if err != nil {
			t.Fatal(err)
		}
		shellSource.Write(source)
	}
	if strings.Contains(shellSource.String(), "dangerouslySetInnerHTML") {
		t.Fatal("authenticated React shell must be expressed as TSX components")
	}
	for _, id := range []string{"app-shell", "logout-button", "page-kicker", "page-title", "command-palette-trigger", "docker-status", "notification-center", "friends-sidebar", "screen-root"} {
		if !strings.Contains(shellSource.String(), `id="`+id+`"`) {
			t.Errorf("authenticated React shell missing DOM compatibility id %q", id)
		}
	}

	if err := filepath.WalkDir(filepath.Join(root, "src"), func(path string, entry os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if entry.IsDir() {
			return nil
		}
		extension := filepath.Ext(path)
		if extension == ".js" || extension == ".jsx" {
			t.Errorf("React source must use TypeScript: %s", path)
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
}

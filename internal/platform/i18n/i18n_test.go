package i18n

import (
	"net/http/httptest"
	"testing"
)

func TestResolveAcceptLanguage(t *testing.T) {
	tests := []struct {
		header string
		want   Language
	}{
		{"", Vietnamese},
		{"vi-VN", Vietnamese},
		{"en-US", English},
		{"fr-FR, en;q=0.8, vi;q=0.5", English},
		{"en;q=0.2, vi;q=0.9", Vietnamese},
		{"en;q=0, vi;q=0", Vietnamese},
	}
	for _, test := range tests {
		if got := Resolve(test.header); got != test.want {
			t.Fatalf("Resolve(%q) = %q, want %q", test.header, got, test.want)
		}
	}
}

func TestLocalizeError(t *testing.T) {
	request := httptest.NewRequest("GET", "/api/files", nil)
	request.Header.Set("Accept-Language", "en-US")
	message, key := LocalizeError(request, "Không tìm thấy tệp hoặc thư mục.")
	if message != "The file or folder was not found." || key != "files.notFound" {
		t.Fatalf("unexpected localized error: message=%q key=%q", message, key)
	}
	message, key = LocalizeError(request, "custom message")
	if message != "custom message" || key != "" {
		t.Fatalf("unexpected unknown error result: message=%q key=%q", message, key)
	}
}

func TestLocalizeHTTPErrorFallsBackForLegacyVietnamese(t *testing.T) {
	request := httptest.NewRequest("GET", "/api/private-drive", nil)
	request.Header.Set("Accept-Language", "en-US")
	message, key := LocalizeHTTPError(request, 403, "Vai trò hiện tại không được thực hiện thao tác này.")
	if message != "You do not have permission to perform this action." || key != "api.forbidden" {
		t.Fatalf("unexpected generic fallback: message=%q key=%q", message, key)
	}
}

func TestTextUsesRequestLanguage(t *testing.T) {
	request := httptest.NewRequest("GET", "/api/dashboard", nil)
	request.Header.Set("Accept-Language", "en-US")
	if got := Text(request, "dashboard.daemonNoResponse"); got != "The Docker daemon is not responding." {
		t.Fatalf("unexpected English message: %q", got)
	}
	request.Header.Set("Accept-Language", "vi-VN")
	if got := Text(request, "dashboard.daemonNoResponse"); got != "Docker daemon không phản hồi." {
		t.Fatalf("unexpected Vietnamese message: %q", got)
	}
	if got := Text(request, "audit.deletedUser"); got != "Người dùng đã xoá" {
		t.Fatalf("unexpected Vietnamese audit actor: %q", got)
	}
	request.Header.Set("Accept-Language", "en-US")
	if got := Text(request, "audit.readFailed"); got != "Unable to read the activity log." {
		t.Fatalf("unexpected English audit error: %q", got)
	}
	if got := Text(request, "stack.createDeployed"); got != "Stack created and deployed." {
		t.Fatalf("unexpected English stack message: %q", got)
	}
	if got := Text(request, "security.sessionRevoked"); got != "Sign-in session revoked." {
		t.Fatalf("unexpected English security message: %q", got)
	}
}

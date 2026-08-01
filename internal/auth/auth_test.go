package auth

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/qunv/remotee/internal/platform/config"
	cryptox "github.com/qunv/remotee/internal/platform/crypto"
	"github.com/qunv/remotee/internal/platform/httpx"
)

func TestExternalAPINestedRouteScopes(t *testing.T) {
	tests := []struct{ method, path, want string }{
		{http.MethodGet, "/api/v1/projects/shop", "projects:read"},
		{http.MethodGet, "/api/v1/projects/shop/stacks", "stacks:read"},
		{http.MethodGet, "/api/v1/projects/shop/stacks/api", "stacks:read"},
		{http.MethodGet, "/api/v1/projects/shop/stacks/api/deployments", "deployments:read"},
		{http.MethodPost, "/api/v1/projects/shop/stacks/api/deployments", "deployments:write"},
		{http.MethodPost, "/api/v1/projects/shop/stacks/api/webhooks", "webhooks:manage"},
		{http.MethodGet, "/api/v1/projects/shop/integrations", "integrations:manage"},
		{http.MethodPost, "/api/mcp/v1", "mcp:invoke"},
	}
	for _, test := range tests {
		request := httptest.NewRequest(test.method, test.path, nil)
		if got := requiredScope(request); got != test.want {
			t.Fatalf("%s %s scope=%q want=%q", test.method, test.path, got, test.want)
		}
	}
}

func TestSessionCookieSecurityFlags(t *testing.T) {
	service := &Service{cfg: config.Config{Security: config.SecurityConfig{SecureCookies: true}}}
	expires := time.Now().Add(time.Hour)
	cookie := service.sessionCookie("session-token", 3600, expires)
	if cookie.Name != CookieName || cookie.Path != "/" || !cookie.HttpOnly || !cookie.Secure ||
		cookie.SameSite != http.SameSiteLaxMode || cookie.MaxAge != 3600 || !cookie.Expires.Equal(expires) {
		t.Fatalf("cookie = %#v", cookie)
	}
}

func TestLocalSessionCookieCanUseHTTP(t *testing.T) {
	service := &Service{cfg: config.Config{Security: config.SecurityConfig{SecureCookies: false}}}
	if cookie := service.sessionCookie("session-token", 1, time.Now()); cookie.Secure {
		t.Fatalf("local cookie unexpectedly secure: %#v", cookie)
	}
}

func TestAuthenticationActivityQueriesThrottleWrites(t *testing.T) {
	if !strings.Contains(resolveSessionQuery, "sess.last_seen_at<NOW()-INTERVAL '30 seconds'") || strings.Contains(resolveSessionQuery, "CASE WHEN") {
		t.Fatalf("session activity query does not throttle writes:\n%s", resolveSessionQuery)
	}
	if !strings.Contains(resolveTokenQuery, "token.last_used_at<NOW()-INTERVAL '5 minutes'") {
		t.Fatalf("token activity query does not throttle writes:\n%s", resolveTokenQuery)
	}
	for name, query := range map[string]string{"session": resolveSessionQuery, "token": resolveTokenQuery} {
		if !strings.Contains(query, "WITH candidate AS MATERIALIZED") || !strings.Contains(query, "touched AS") {
			t.Fatalf("%s query lost single-round-trip activity update:\n%s", name, query)
		}
	}
}

func TestUnsafeRequestOriginPolicy(t *testing.T) {
	for _, test := range []struct {
		name       string
		origin     string
		referer    string
		fetchSite  string
		trustProxy bool
		forwarded  string
		wantError  bool
	}{
		{name: "same origin", origin: "http://manager.example", wantError: false},
		{name: "cross origin", origin: "https://attacker.example", wantError: true},
		{name: "null origin", origin: "null", wantError: true},
		{name: "same origin referer", referer: "http://manager.example/settings", wantError: false},
		{name: "cross origin referer", referer: "https://attacker.example/form", wantError: true},
		{name: "fetch metadata cross site", fetchSite: "cross-site", wantError: true},
		{name: "trusted proxy origin", origin: "https://manager.example", trustProxy: true, forwarded: "https", wantError: false},
		{name: "non browser client", wantError: false},
	} {
		t.Run(test.name, func(t *testing.T) {
			request := httptest.NewRequest(http.MethodPost, "http://manager.example/api/settings", strings.NewReader("{}"))
			request.Host = "manager.example"
			request.Header.Set("Origin", test.origin)
			request.Header.Set("Referer", test.referer)
			request.Header.Set("Sec-Fetch-Site", test.fetchSite)
			if test.forwarded != "" {
				request.Header.Set("X-Forwarded-Proto", test.forwarded)
				request.Header.Set("X-Forwarded-Host", "manager.example")
			}
			err := validateUnsafeRequestOrigin(request, test.trustProxy)
			var appError *httpx.Error
			if test.wantError {
				if !errors.As(err, &appError) || appError.Status != http.StatusForbidden {
					t.Fatalf("error = %v", err)
				}
			} else if err != nil {
				t.Fatalf("unexpected error = %v", err)
			}
		})
	}

	safe := httptest.NewRequest(http.MethodGet, "http://manager.example/api/settings", nil)
	safe.Header.Set("Origin", "https://attacker.example")
	if err := validateUnsafeRequestOrigin(safe, false); err != nil {
		t.Fatalf("safe method rejected: %v", err)
	}
}

func TestSessionCredentialSeparatesPublicIDFromBearerToken(t *testing.T) {
	first, err := newSessionCredential()
	if err != nil {
		t.Fatal(err)
	}
	second, err := newSessionCredential()
	if err != nil {
		t.Fatal(err)
	}
	if first.ID == "" || len(first.ID) != 36 || first.Token == "" || len(first.Token) < 60 {
		t.Fatalf("credential has unexpected shape: id=%q tokenLength=%d", first.ID, len(first.Token))
	}
	if first.ID == first.Token || first.TokenHash != cryptox.SHA256Hex(first.Token) {
		t.Fatalf("public ID and bearer token are not separated: %+v", first)
	}
	if first.ID == second.ID || first.Token == second.Token || first.TokenHash == second.TokenHash {
		t.Fatal("session credentials are not unique")
	}
}

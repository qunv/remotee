package auth

import (
	"net/http"
	"testing"
	"time"

	"github.com/qunv/server-manager/remotee/internal/platform/config"
)

func TestSessionCookieSecurityFlags(t *testing.T) {
	service := &Service{cfg: config.Config{Security: config.SecurityConfig{SecureCookies: true}}}
	expires := time.Now().Add(time.Hour)
	cookie := service.sessionCookie("session-key", 3600, expires)
	if cookie.Name != CookieName || cookie.Path != "/" || !cookie.HttpOnly || !cookie.Secure ||
		cookie.SameSite != http.SameSiteLaxMode || cookie.MaxAge != 3600 || !cookie.Expires.Equal(expires) {
		t.Fatalf("cookie = %#v", cookie)
	}
}

func TestLocalSessionCookieCanUseHTTP(t *testing.T) {
	service := &Service{cfg: config.Config{Security: config.SecurityConfig{SecureCookies: false}}}
	if cookie := service.sessionCookie("session-key", 1, time.Now()); cookie.Secure {
		t.Fatalf("local cookie unexpectedly secure: %#v", cookie)
	}
}

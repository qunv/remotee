package auth

import (
	"net/http"
	"testing"
	"time"

	"github.com/qunv/server-manager/remotee/internal/platform/config"
	cryptox "github.com/qunv/server-manager/remotee/internal/platform/crypto"
)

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

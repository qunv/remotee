package agent

import (
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func testService(t *testing.T) *Service {
	t.Helper()
	root := t.TempDir()
	service, err := New(Config{
		Listen: ":0", Token: "agent-test-token-0123456789", StackRoot: root,
		DockerHost: "tcp://127.0.0.1:1",
	}, slog.Default())
	if err != nil {
		t.Fatal(err)
	}
	return service
}

func TestAgentRequiresExactBearerToken(t *testing.T) {
	handler := testService(t).Handler()
	for _, authorization := range []string{"", "Bearer wrong", "Basic agent-test-token-0123456789"} {
		request := httptest.NewRequest(http.MethodPost, "/v1/compose/validate", strings.NewReader(`{}`))
		request.Header.Set("Authorization", authorization)
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, request)
		if response.Code != http.StatusUnauthorized {
			t.Fatalf("authorization=%q status=%d", authorization, response.Code)
		}
	}
}

func TestAgentRejectsUnknownAndOversizedPayloads(t *testing.T) {
	handler := testService(t).Handler()
	for name, body := range map[string]string{
		"unknown":   `{"key":"demo","unknown":true}`,
		"trailing":  `{"key":"demo"}{}`,
		"oversized": `{"composeYaml":"` + strings.Repeat("x", (4<<20)+1) + `"}`,
	} {
		t.Run(name, func(t *testing.T) {
			request := httptest.NewRequest(http.MethodPost, "/v1/compose/validate", strings.NewReader(body))
			request.Header.Set("Authorization", "Bearer agent-test-token-0123456789")
			response := httptest.NewRecorder()
			handler.ServeHTTP(response, request)
			if response.Code != http.StatusBadRequest {
				t.Fatalf("status=%d body=%s", response.Code, response.Body.String())
			}
		})
	}
}

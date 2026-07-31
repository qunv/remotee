package stacks

import (
	"net/http/httptest"
	"strings"
	"testing"
	"unicode/utf8"
)

func TestRedactDeploymentTextMasksSecretsAndBoundsOutput(t *testing.T) {
	value := "token=super-secret and nested=super-secret-value " + strings.Repeat("á", 40)
	result := redactDeploymentText(value, map[string]string{
		"short": "super-secret",
		"long":  "super-secret-value",
	}, 50)
	if strings.Contains(result, "super-secret") {
		t.Fatalf("secret leaked in %q", result)
	}
	if !strings.Contains(result, "[REDACTED]") || !strings.Contains(result, "[truncated]") {
		t.Fatalf("unexpected redacted output %q", result)
	}
	if !utf8.ValidString(result) {
		t.Fatalf("truncated output is not valid UTF-8: %q", result)
	}
}

func TestTrackedDeploymentActions(t *testing.T) {
	for _, action := range []string{"start", "rebuild", "redeploy"} {
		if !trackedDeploymentAction(action) {
			t.Fatalf("%s should create deployment history", action)
		}
	}
	for _, action := range []string{"stop", "restart", "pull", "down"} {
		if trackedDeploymentAction(action) {
			t.Fatalf("%s should remain a lifecycle action", action)
		}
	}
}

func TestParseDeploymentLimit(t *testing.T) {
	cases := map[string]int{"": 25, "1": 10, "40": 40, "1000": 100, "invalid": 25}
	for input, want := range cases {
		if got := parseDeploymentLimit(input); got != want {
			t.Fatalf("parseDeploymentLimit(%q)=%d, want %d", input, got, want)
		}
	}
}

func TestDeploymentIdempotencyKey(t *testing.T) {
	request := httptest.NewRequest("POST", "/api/docker/stacks/1/actions/start", nil)
	if value, err := deploymentIdempotencyKey(request); err != nil || value != "" {
		t.Fatalf("empty key = %q, %v", value, err)
	}
	request.Header.Set("Idempotency-Key", "deploy:stack-01")
	if value, err := deploymentIdempotencyKey(request); err != nil || value != "deploy:stack-01" {
		t.Fatalf("valid key = %q, %v", value, err)
	}
	for _, invalid := range []string{"short", "contains space", strings.Repeat("x", 129)} {
		request.Header.Set("Idempotency-Key", invalid)
		if _, err := deploymentIdempotencyKey(request); err == nil {
			t.Fatalf("invalid key %q was accepted", invalid)
		}
	}
}

func TestDeploymentViewCapabilities(t *testing.T) {
	queued := deploymentView(Deployment{ID: 1, Status: "queued"})
	if queued["cancellable"] != true || queued["retryable"] != false {
		t.Fatalf("queued capabilities = %#v", queued)
	}
	failed := deploymentView(Deployment{ID: 2, Status: "failed"})
	if failed["cancellable"] != false || failed["retryable"] != true {
		t.Fatalf("failed capabilities = %#v", failed)
	}
	runningCancel := deploymentView(Deployment{ID: 3, Status: "running", CancelRequested: "now"})
	if runningCancel["cancellable"] != false {
		t.Fatalf("cancel-requested deployment remains cancellable: %#v", runningCancel)
	}
}

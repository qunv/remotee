package stacks

import (
	"context"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestSafeChildPathRejectsEscape(t *testing.T) {
	root := t.TempDir()
	if _, err := safeChildPath(root, "app/Dockerfile"); err != nil {
		t.Fatalf("safe path rejected: %v", err)
	}
	for _, value := range []string{"../Dockerfile", "app/../../secret"} {
		if _, err := safeChildPath(root, value); err == nil {
			t.Fatalf("escaped path accepted: %q", value)
		}
	}
}

func TestTarBuildContextRejectsSymlinks(t *testing.T) {
	root := t.TempDir()
	if err := os.WriteFile(filepath.Join(root, "Dockerfile"), []byte("FROM scratch\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink("Dockerfile", filepath.Join(root, "link")); err != nil {
		t.Skipf("symlink unavailable: %v", err)
	}
	archive, err := tarBuildContext(root)
	if err != nil {
		t.Fatal(err)
	}
	defer archive.Close()
	if _, err := io.Copy(io.Discard, archive); err == nil || !strings.Contains(err.Error(), "symbolic links") {
		t.Fatalf("expected symlink rejection, got %v", err)
	}
}

func TestScheduledTaskTerminalStateDistinguishesTimeoutAndCancel(t *testing.T) {
	if status, _ := scheduledTaskTerminalState(context.DeadlineExceeded, false); status != "failed" {
		t.Fatalf("timeout status=%q", status)
	}
	if status, _ := scheduledTaskTerminalState(context.Canceled, false); status != "failed" {
		t.Fatalf("system cancellation status=%q", status)
	}
	if status, _ := scheduledTaskTerminalState(context.Canceled, true); status != "cancelled" {
		t.Fatalf("user cancellation status=%q", status)
	}
}

func TestImageRepositoryValidation(t *testing.T) {
	for _, value := range []string{"remotee/app", "registry.example.com/team/app", "localhost:5000/team/app"} {
		if !validImageRepository(value) {
			t.Fatalf("valid repository rejected: %q", value)
		}
	}
	for _, value := range []string{"", "/app", "app/", "registry.example.com/team/app:latest", "https://registry/app", "team/app@sha256:abc", "team//app", "team/app name"} {
		if validImageRepository(value) {
			t.Fatalf("invalid repository accepted: %q", value)
		}
	}
}

func TestTaggedImageAndRegistryAddress(t *testing.T) {
	repository, tag, err := splitTaggedImageReference("registry.example.com/team/app:abc123")
	if err != nil {
		t.Fatal(err)
	}
	if repository != "registry.example.com/team/app" || tag != "abc123" {
		t.Fatalf("repository=%q tag=%q", repository, tag)
	}
	if registryServerAddress(repository) != "registry.example.com" {
		t.Fatal("custom registry host not detected")
	}
	if registryServerAddress("library/app") != "https://index.docker.io/v1/" {
		t.Fatal("Docker Hub address not selected")
	}
	if _, _, err := splitTaggedImageReference("registry.example.com/team/app"); err == nil {
		t.Fatal("untagged image reference accepted")
	}
}

func TestRouteTargetPublished(t *testing.T) {
	config := map[string]any{"services": map[string]any{
		"web": map[string]any{"ports": []any{
			map[string]any{"published": float64(8080), "target": float64(80)},
			"127.0.0.1:9090:90/tcp",
		}},
	}}
	if !routeTargetPublished(config, map[string]string{}, "web", 8080) || !routeTargetPublished(config, map[string]string{}, "web", 9090) {
		t.Fatal("published route port was not recognized")
	}
	if routeTargetPublished(config, map[string]string{}, "web", 80) || routeTargetPublished(config, map[string]string{}, "missing", 8080) {
		t.Fatal("unpublished route target accepted")
	}
	config = map[string]any{"services": map[string]any{"web": map[string]any{"ports": []any{"${APP_PORT:-8080}:80"}}}}
	if !routeTargetPublished(config, map[string]string{"APP_PORT": "8181"}, "web", 8181) {
		t.Fatal("environment-backed published port was not recognized")
	}
}

func TestPublicGitHostnameRejectsInternalAndReservedAddresses(t *testing.T) {
	for _, host := range []string{
		"localhost", "app.localhost", "service.local", "127.0.0.1", "10.0.0.1",
		"169.254.169.254", "192.168.1.10", "100.64.0.1", "192.0.2.1", "203.0.113.1",
		"::1", "fc00::1", "fe80::1", "2001:db8::1",
	} {
		if publicGitHostname(host) {
			t.Fatalf("internal or reserved Git host accepted: %q", host)
		}
	}
	for _, host := range []string{"github.com", "gitlab.com", "8.8.8.8", "2606:4700:4700::1111"} {
		if !publicGitHostname(host) {
			t.Fatalf("public Git host rejected: %q", host)
		}
	}
}

func TestRenderCaddyfile(t *testing.T) {
	config := renderCaddyfile([]StackRoute{
		{Domain: "plain.example.com", TargetPort: 8080, TLSMode: "off", Enabled: true},
		{Domain: "internal.example.com", TargetPort: 9090, TLSMode: "internal", Enabled: true},
		{Domain: "disabled.example.com", TargetPort: 7070, TLSMode: "auto", Enabled: false},
	})
	for _, expected := range []string{"http://plain.example.com", "host.docker.internal:8080", "internal.example.com", "tls internal"} {
		if !strings.Contains(config, expected) {
			t.Fatalf("Caddyfile missing %q:\n%s", expected, config)
		}
	}
	if strings.Contains(config, "disabled.example.com") {
		t.Fatal("disabled route rendered")
	}
}

func TestParsePreviewEvents(t *testing.T) {
	tests := []struct {
		name, provider, body, externalID, revision, namespace string
		forked, closing                                       bool
	}{
		{name: "generic", provider: "generic", body: `{"action":"open","externalId":"feature-12","revision":"abcdef012345","sourceNamespace":"team/app"}`, externalID: "feature-12", revision: "abcdef012345", namespace: "team/app"},
		{name: "github fork", provider: "github", body: `{"action":"closed","pull_request":{"number":42,"head":{"sha":"1234567890abcdef","repo":{"full_name":"fork/app","fork":true}}}}`, externalID: "42", revision: "1234567890abcdef", namespace: "fork/app", forked: true, closing: true},
		{name: "gitlab", provider: "gitlab", body: `{"object_attributes":{"iid":7,"action":"update","last_commit":{"id":"fedcba9876543210"},"source":{"path_with_namespace":"team/source"},"source_project_id":11,"target_project_id":10}}`, externalID: "7", revision: "fedcba9876543210", namespace: "team/source", forked: true},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			event, err := parsePreviewEvent(test.provider, []byte(test.body))
			if err != nil {
				t.Fatal(err)
			}
			if event.ExternalID != test.externalID || event.Revision != test.revision || event.Namespace != test.namespace || event.Forked != test.forked || event.Closing != test.closing {
				t.Fatalf("event=%+v", event)
			}
		})
	}
}

func TestParsePreviewEventRejectsMissingRevision(t *testing.T) {
	if _, err := parsePreviewEvent("generic", []byte(`{"action":"open","externalId":"12"}`)); err == nil {
		t.Fatal("preview event without revision accepted")
	}
	closed, err := parsePreviewEvent("generic", []byte(`{"action":"close","externalId":"12"}`))
	if err != nil || !closed.Closing {
		t.Fatalf("closing event rejected: %+v %v", closed, err)
	}
}

func TestAgentEndpointValidation(t *testing.T) {
	for _, value := range []string{"https://agent.example.com", "http://127.0.0.1:8090", "http://10.0.0.2:8090", "http://agent:8090", "http://localhost:8090"} {
		if err := validateAgentEndpoint(value); err != nil {
			t.Fatalf("valid endpoint %q rejected: %v", value, err)
		}
	}
	for _, value := range []string{"http://8.8.8.8:8090", "http://agent.example.com:8090", "ftp://agent.example.com", "https://user@example.com", "https://agent.example.com?token=x"} {
		if err := validateAgentEndpoint(value); err == nil {
			t.Fatalf("invalid endpoint accepted: %q", value)
		}
	}
}

func TestMatchingRepositoryDigest(t *testing.T) {
	digests := []string{
		"remotee/old@sha256:1111",
		"registry.example.com/team/app@sha256:2222",
	}
	if got := matchingRepositoryDigest("registry.example.com/team/app:preview", digests); got != digests[1] {
		t.Fatalf("digest=%q", got)
	}
	if got := matchingRepositoryDigest("remotee/new:preview", digests); got != "" {
		t.Fatalf("unexpected digest=%q", got)
	}
}

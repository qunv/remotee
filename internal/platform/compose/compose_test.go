package compose

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestRunnerPinsSafeDockerEnvironment(t *testing.T) {
	binary := filepath.Join(t.TempDir(), "fake-docker")
	if err := os.WriteFile(binary, []byte("#!/bin/sh\nprintf '%s|%s|%s' \"$DOCKER_HOST\" \"$DOCKER_BUILDKIT\" \"$COMPOSE_INTERACTIVE_NO_CLI\"\n"), 0o700); err != nil {
		t.Fatal(err)
	}
	runner := New()
	runner.Binary = binary
	runner.DockerHost = "tcp://docker-proxy:2375"
	result, err := runner.RunWithTimeout(t.Context(), t.TempDir(), time.Second, "version")
	if err != nil {
		t.Fatal(err)
	}
	if strings.TrimSpace(result.Stdout) != "tcp://docker-proxy:2375|0|1" {
		t.Fatalf("environment = %q", result.Stdout)
	}
}

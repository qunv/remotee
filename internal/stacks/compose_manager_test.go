package stacks

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

func TestWriteProjectFilesAndSecretCleanup(t *testing.T) {
	directory := t.TempDir()
	if err := writeProjectFiles(directory, "services:\n  app:\n    image: busybox\n", map[string]string{
		"PLAIN": "value", "ESCAPED": "line one\nline two",
	}, map[string]string{"token": "secret", "remove": "old"}); err != nil {
		t.Fatal(err)
	}
	if err := writeProjectFiles(directory, "services:\n  app:\n    image: busybox\n", map[string]string{
		"PLAIN": "changed",
	}, map[string]string{"token": "new"}); err != nil {
		t.Fatal(err)
	}
	environment, err := os.ReadFile(filepath.Join(directory, ".env"))
	if err != nil {
		t.Fatal(err)
	}
	if string(environment) != "PLAIN=\"changed\"\n" {
		t.Fatalf(".env = %q", environment)
	}
	if data, err := os.ReadFile(filepath.Join(directory, "secrets", "token")); err != nil || string(data) != "new" {
		t.Fatalf("token = %q, %v", data, err)
	}
	if _, err := os.Stat(filepath.Join(directory, "secrets", "remove")); !os.IsNotExist(err) {
		t.Fatalf("stale secret still exists: %v", err)
	}
	for _, path := range []string{"compose.yaml", ".env", "secrets", "secrets/token"} {
		info, err := os.Stat(filepath.Join(directory, path))
		if err != nil {
			t.Fatal(err)
		}
		if info.Mode().Perm()&0o077 != 0 {
			t.Fatalf("%s permissions = %o", path, info.Mode().Perm())
		}
	}
}

func TestComposePolicy(t *testing.T) {
	root := t.TempDir()
	allowed := map[string]any{"services": map[string]any{
		"web": map[string]any{"volumes": []any{map[string]any{
			"type": "bind", "source": filepath.Join(root, "data"), "target": "/data",
		}}},
	}}
	if err := composePolicy(allowed, root, false); err != nil {
		t.Fatal(err)
	}
	cases := []struct {
		name   string
		config map[string]any
		needle string
	}{
		{"privileged", map[string]any{"services": map[string]any{"app": map[string]any{"privileged": true}}}, "privileged"},
		{"host network", map[string]any{"services": map[string]any{"app": map[string]any{"network_mode": "host"}}}, "network_mode=host"},
		{"docker socket", map[string]any{"services": map[string]any{"app": map[string]any{"volumes": []any{map[string]any{"type": "bind", "source": "/var/run/docker.sock", "target": "/var/run/docker.sock"}}}}}, "Docker socket"},
		{"outside bind", map[string]any{"services": map[string]any{"app": map[string]any{"volumes": []any{map[string]any{"type": "bind", "source": "/etc", "target": "/host"}}}}}, "bind mount"},
	}
	for _, test := range cases {
		t.Run(test.name, func(t *testing.T) {
			err := composePolicy(test.config, root, false)
			if err == nil || !strings.Contains(err.Error(), test.needle) {
				t.Fatalf("policy error = %v", err)
			}
			if err := composePolicy(test.config, root, true); err != nil {
				t.Fatalf("admin policy = %v", err)
			}
		})
	}
}

func TestParseComposeObjects(t *testing.T) {
	array := parseComposeObjects(`[{"Name":"one"},{"Name":"two"}]`)
	if len(array) != 2 {
		t.Fatalf("array = %#v", array)
	}
	ndjson := parseComposeObjects("{\"Name\":\"one\"}\n{\"Name\":\"two\"}\n")
	if len(ndjson) != 2 {
		t.Fatalf("ndjson = %#v", ndjson)
	}
}

func TestMergeAndMaskSecrets(t *testing.T) {
	merged := mergeSecrets(map[string]string{
		"kept": keepSecretMarker, "changed": "new", "removed": keepSecretMarker,
	}, map[string]string{"kept": "old", "changed": "old"})
	if !reflect.DeepEqual(merged, map[string]string{"kept": "old", "changed": "new"}) {
		t.Fatalf("merged = %#v", merged)
	}
	masked, names := maskedSecrets(merged)
	if masked["kept"] != keepSecretMarker || !reflect.DeepEqual(names, []string{"changed", "kept"}) {
		t.Fatalf("masked=%#v names=%#v", masked, names)
	}
}

func TestReplacePathPrefix(t *testing.T) {
	value := map[string]any{"services": map[string]any{"app": map[string]any{
		"volumes": []any{map[string]any{"source": "/tmp/validate/data", "target": "/data"}},
	}}}
	replacePathPrefix(value, "/tmp/validate", "/opt/stacks/app")
	data, _ := json.Marshal(value)
	if !strings.Contains(string(data), "/opt/stacks/app/data") {
		t.Fatalf("replaced config = %s", data)
	}
}

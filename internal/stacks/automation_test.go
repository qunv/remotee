package stacks

import (
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestAutomationSignature(t *testing.T) {
	secret := []byte("test-secret-value")
	body := []byte(`{"event":"deployment.succeeded"}`)
	signature := automationSignature(secret, body)
	if !strings.HasPrefix(signature, "sha256=") || !verifyAutomationSignature(secret, body, signature) {
		t.Fatalf("signature verification failed: %s", signature)
	}
	if verifyAutomationSignature(secret, []byte("changed"), signature) {
		t.Fatal("signature accepted a changed body")
	}
}

func TestValidateAutomationURL(t *testing.T) {
	for _, value := range []string{"https://hooks.example.com/remotee", "http://127.0.0.1:8080/hook"} {
		if err := validateAutomationURL(value, true); err != nil {
			t.Fatalf("valid URL %q: %v", value, err)
		}
	}
	for _, value := range []string{"file:///etc/passwd", "http://169.254.169.254/latest", "http://8.8.8.8/hook", "https://user:pass@example.com"} {
		if err := validateAutomationURL(value, true); err == nil {
			t.Fatalf("invalid URL %q was accepted", value)
		}
	}
	if err := validateAutomationURL("http://127.0.0.1/hook", false); err == nil {
		t.Fatal("plain HTTP was accepted when disabled")
	}
}

func TestEventMatches(t *testing.T) {
	patterns := []string{"deployment.*", "backup.failed", "stack.health.incident.*"}
	for _, value := range []string{"deployment.queued", "deployment.succeeded", "backup.failed", "stack.health.incident.opened"} {
		if !eventMatches(patterns, value) {
			t.Fatalf("event %q did not match", value)
		}
	}
	if eventMatches(patterns, "backup.succeeded") {
		t.Fatal("unexpected event match")
	}
}

func TestBackupCommandsDoNotEmbedSecrets(t *testing.T) {
	for _, engine := range []string{"postgres", "mysql", "mariadb", "mongodb"} {
		filename, image, command, err := backupCommand(BackupSchedule{Engine: engine}, 42)
		if err != nil || filename == "" || image == "" || command == "" {
			t.Fatalf("backup command %s: %q %q %q %v", engine, filename, image, command, err)
		}
		if strings.Contains(command, "super-secret") || !strings.Contains(command, "/run/remotee/password") {
			t.Fatalf("unsafe backup command for %s: %s", engine, command)
		}
	}
	if _, _, _, err := backupCommand(BackupSchedule{Engine: "unknown"}, 1); err == nil {
		t.Fatal("unsupported backup engine was accepted")
	}
}

func TestRestoreCommandsDoNotEmbedSecrets(t *testing.T) {
	for _, engine := range []string{"postgres", "mysql", "mariadb", "mongodb"} {
		image, command, err := restoreCommand(BackupSchedule{Engine: engine}, "restore")
		if err != nil || image == "" || command == "" {
			t.Fatalf("restore command %s: %q %q %v", engine, image, command, err)
		}
		if !strings.Contains(command, "/run/remotee/password") || !strings.Contains(command, "$TARGET_DB") {
			t.Fatalf("unsafe restore command for %s: %s", engine, command)
		}
	}
	if _, _, err := restoreCommand(BackupSchedule{Engine: "unknown"}, "restore"); err == nil {
		t.Fatal("unsupported restore engine was accepted")
	}
}

func TestRestoreDrillCommandsUseIsolatedTargetsAndCleanup(t *testing.T) {
	for _, engine := range []string{"postgres", "mysql", "mariadb", "mongodb"} {
		image, command, err := restoreCommand(BackupSchedule{Engine: engine}, "drill")
		if err != nil || image == "" || command == "" {
			t.Fatalf("drill command %s: %q %q %v", engine, image, command, err)
		}
		for _, required := range []string{"$TARGET_DB", "cleanup", "trap cleanup"} {
			if !strings.Contains(command, required) {
				t.Fatalf("drill command %s is missing %q: %s", engine, required, command)
			}
		}
		if engine == "mongodb" && strings.Contains(command, "--password=") {
			t.Fatalf("MongoDB drill exposes its password in process arguments: %s", command)
		}
	}
	if _, _, err := restoreCommand(BackupSchedule{Engine: "postgres"}, "invalid"); err == nil {
		t.Fatal("unsupported restore mode was accepted")
	}
	target := drillTargetDatabaseName(42, time.Unix(1700000000, 123).UTC())
	if !resourceNamePattern.MatchString(target) || !strings.HasPrefix(target, "remotee_drill_42_") || len(target) > 63 {
		t.Fatalf("unsafe drill target %q", target)
	}
}

func TestSafeLocalBackupArtifactAndChecksum(t *testing.T) {
	project := t.TempDir()
	backupDirectory := filepath.Join(project, "backups", "7")
	if err := os.MkdirAll(backupDirectory, 0o700); err != nil {
		t.Fatal(err)
	}
	artifact := filepath.Join(backupDirectory, "backup.dump")
	data := []byte("verified backup artifact")
	if err := os.WriteFile(artifact, data, 0o600); err != nil {
		t.Fatal(err)
	}
	path, err := safeLocalBackupArtifact(project, 7, artifact)
	if err != nil || path == "" {
		t.Fatalf("safe artifact: %q %v", path, err)
	}
	checksum, err := fileSHA256(artifact)
	if err != nil {
		t.Fatal(err)
	}
	if actual, err := verifyRestoreArtifact(path, int64(len(data)), checksum); err != nil || actual != checksum {
		t.Fatalf("verify artifact: %q %v", actual, err)
	}
	outside := filepath.Join(project, "outside.dump")
	if err := os.WriteFile(outside, data, 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := safeLocalBackupArtifact(project, 7, outside); err == nil {
		t.Fatal("artifact outside the managed directory was accepted")
	}
	link := filepath.Join(backupDirectory, "link.dump")
	if err := os.Symlink(artifact, link); err != nil {
		t.Fatal(err)
	}
	if _, err := safeLocalBackupArtifact(project, 7, link); err == nil {
		t.Fatal("symlink artifact was accepted")
	}
}

func TestDownloadS3ObjectUsesSigningAndExactSize(t *testing.T) {
	data := []byte("downloaded backup")
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet || !strings.Contains(r.Header.Get("Authorization"), "Credential=access/") {
			t.Errorf("unsigned S3 request: method=%s authorization=%q", r.Method, r.Header.Get("Authorization"))
			http.Error(w, "invalid request", http.StatusBadRequest)
			return
		}
		_, _ = w.Write(data)
	}))
	defer server.Close()
	service := &Service{httpClient: server.Client()}
	destination := BackupDestination{Endpoint: server.URL, Bucket: "backups", Region: "us-east-1", AccessKey: "access", SecretKey: "secret"}
	target := filepath.Join(t.TempDir(), "artifact")
	if err := service.downloadS3Object(t.Context(), destination, "stack/backup.dump", target, int64(len(data))); err != nil {
		t.Fatal(err)
	}
	stored, err := os.ReadFile(target)
	if err != nil || string(stored) != string(data) {
		t.Fatalf("downloaded artifact = %q, %v", stored, err)
	}
}

func TestS3SigningProducesAuthorization(t *testing.T) {
	requestURL, err := s3ObjectURL(BackupDestination{Endpoint: "https://s3.example.com", Bucket: "backups"}, "stack/file.dump")
	if err != nil {
		t.Fatal(err)
	}
	request, err := http.NewRequest(http.MethodPut, requestURL, strings.NewReader("data"))
	if err != nil {
		t.Fatal(err)
	}
	hash := sha256.Sum256([]byte("data"))
	checksum := hex.EncodeToString(hash[:])
	request.Header.Set("X-Amz-Content-Sha256", checksum)
	signS3Request(request, BackupDestination{Region: "us-east-1", AccessKey: "access", SecretKey: "secret"}, checksum, time.Date(2026, 8, 1, 0, 0, 0, 0, time.UTC))
	if !strings.Contains(request.Header.Get("Authorization"), "Credential=access/20260801/us-east-1/s3/aws4_request") {
		t.Fatalf("authorization = %q", request.Header.Get("Authorization"))
	}
	if request.Header.Get("X-Amz-Date") != "20260801T000000Z" {
		t.Fatalf("x-amz-date = %q", request.Header.Get("X-Amz-Date"))
	}
}

func TestCanonicalQueryString(t *testing.T) {
	values := url.Values{"z": {"space value"}, "a": {"2", "1"}}
	if got := canonicalQueryString(values); got != "a=1&a=2&z=space%20value" {
		t.Fatalf("canonical query = %q", got)
	}
}

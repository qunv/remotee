package stacks

import (
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"net/url"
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

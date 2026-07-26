package privatedrive

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestFileRequestLifecyclePreservesLegacyState(t *testing.T) {
	store, err := New(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	created, err := store.CreateFileRequest(t.Context(), FileRequest{
		DestinationPath: "incoming", Title: "Upload documents", Description: "Please upload",
		AllowedExtensions: "pdf,txt", MaxFileSize: 1024, MaxTotalSize: 4096, MaxFiles: 3,
		RequireSender: true, ExpiresAt: time.Now().Add(time.Hour).UTC().Format(time.RFC3339),
		CreatedBy: 7, Accent: "#123456", CompanyName: "Example",
	}, "secret-pass")
	if err != nil {
		t.Fatal(err)
	}
	if created.Token == "" || !created.PasswordProtected || !created.Active {
		t.Fatalf("created = %#v", created)
	}
	valid, err := store.VerifyFileRequestPassword(t.Context(), created.Token, "secret-pass")
	if err != nil || !valid {
		t.Fatalf("password valid=%v err=%v", valid, err)
	}
	valid, err = store.VerifyFileRequestPassword(t.Context(), created.Token, "wrong")
	if err != nil || valid {
		t.Fatalf("wrong password valid=%v err=%v", valid, err)
	}
	if err := store.RecordFileRequestSubmission(t.Context(), FileRequestSubmission{
		Token: created.Token, SenderName: "Sender", SenderEmail: "sender@example.test",
		Files: []string{"document.pdf"}, TotalSize: 512,
	}); err != nil {
		t.Fatal(err)
	}
	items, err := store.ListFileRequests(t.Context(), 7, false)
	if err != nil || len(items) != 1 {
		t.Fatalf("items=%#v err=%v", items, err)
	}
	if items[0].SubmissionCount != 1 || items[0].ReceivedBytes != 512 {
		t.Fatalf("aggregates = %#v", items[0])
	}
	var raw json.RawMessage
	if err := store.WithState(t.Context(), false, func(state *State) error {
		raw = append(raw[:0], state.FileRequests[created.Token]...)
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	var legacy map[string]any
	if err := json.Unmarshal(raw, &legacy); err != nil {
		t.Fatal(err)
	}
	if legacy["passwordHash"] == "" || legacy["passwordSalt"] == "" || legacy["destinationPath"] != "incoming" {
		t.Fatalf("legacy state = %#v", legacy)
	}
	ok, err := store.DeactivateFileRequest(t.Context(), created.Token, 7, false)
	if err != nil || !ok {
		t.Fatalf("deactivate ok=%v err=%v", ok, err)
	}
	_, found, err := store.FindFileRequest(t.Context(), created.Token)
	if err != nil || found {
		t.Fatalf("deactivated found=%v err=%v", found, err)
	}
}

func TestCommitRequestUploadNeverOverwrites(t *testing.T) {
	directory := t.TempDir()
	existing := filepath.Join(directory, "report.txt")
	if err := os.WriteFile(existing, []byte("existing"), 0o600); err != nil {
		t.Fatal(err)
	}
	temporary := filepath.Join(directory, "temporary")
	if err := os.WriteFile(temporary, []byte("new"), 0o600); err != nil {
		t.Fatal(err)
	}
	target, err := commitRequestUpload(temporary, directory, "report.txt")
	if err != nil {
		t.Fatal(err)
	}
	if filepath.Base(target) != "report - 1.txt" {
		t.Fatalf("target = %q", target)
	}
	contents, err := os.ReadFile(existing)
	if err != nil || string(contents) != "existing" {
		t.Fatalf("existing contents=%q err=%v", contents, err)
	}
	contents, err = os.ReadFile(target)
	if err != nil || string(contents) != "new" {
		t.Fatalf("target contents=%q err=%v", contents, err)
	}
}

func TestFileRequestExpiry(t *testing.T) {
	store, err := New(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	_, err = store.CreateFileRequest(context.Background(), FileRequest{
		DestinationPath: "incoming", Title: "Expired", CreatedBy: 1,
		ExpiresAt: time.Now().Add(-time.Minute).UTC().Format(time.RFC3339),
	}, "")
	if err == nil {
		t.Fatal("expected expired request validation error")
	}
}

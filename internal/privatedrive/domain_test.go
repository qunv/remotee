package privatedrive

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/qunv/server-manager/remotee/internal/platform/filesystem"
)

func domainStore(t *testing.T) (*Store, string) {
	t.Helper()
	root := t.TempDir()
	store, err := New(root)
	if err != nil {
		t.Fatal(err)
	}
	return store, root
}

func TestResolvePathMatchesPrivateDrivePolicy(t *testing.T) {
	store, root := domainStore(t)
	if err := os.MkdirAll(filepath.Join(root, "docs"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "docs", "note.txt"), []byte("note"), 0o600); err != nil {
		t.Fatal(err)
	}
	target, err := store.resolvePath("docs/note.txt", false)
	if err != nil || target.Relative != "docs/note.txt" {
		t.Fatalf("resolve = %+v, %v", target, err)
	}
	for _, value := range []string{"", "/etc/passwd", `C:\secret`, "../secret", ".private-drive/state.json", ".server-manager-chat/file", "docs/../note.txt"} {
		if _, err := store.resolvePath(value, false); err == nil {
			t.Fatalf("resolvePath(%q) unexpectedly succeeded", value)
		}
	}
	outside := t.TempDir()
	if err := os.Symlink(outside, filepath.Join(root, "escape")); err == nil {
		if _, err := store.resolvePath("escape", false); err == nil {
			t.Fatal("symlink unexpectedly resolved")
		}
	}
}

func TestMetadataStarTagsRecentLifecycle(t *testing.T) {
	store, root := domainStore(t)
	path := filepath.Join(root, "notes.txt")
	if err := os.WriteFile(path, []byte("notes"), 0o600); err != nil {
		t.Fatal(err)
	}
	target, err := store.resolvePath("notes.txt", false)
	if err != nil {
		t.Fatal(err)
	}
	actor := Actor{ID: 7, Username: "operator", DisplayName: "Operator"}
	if err := store.UpdateStar(t.Context(), actor, target, true); err != nil {
		t.Fatal(err)
	}
	longTag := strings.Repeat("x", 41)
	originalTags := []any{" zeta ", "alpha", "alpha", 42.0, longTag, ""}
	responseTags, err := store.UpdateTags(t.Context(), actor, target, originalTags)
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(responseTags, originalTags) {
		t.Fatalf("response tags = %#v", responseTags)
	}
	metadata, err := store.Metadata(t.Context(), actor.ID, target)
	if err != nil {
		t.Fatal(err)
	}
	if metadata["starred"] != true || !reflect.DeepEqual(metadata["tags"], []string{"alpha", "zeta"}) {
		t.Fatalf("metadata = %#v", metadata)
	}
	events := metadata["events"].([]Event)
	if len(events) != 2 || events[0].Action != "files.tags.update" || events[1].Action != "files.star" {
		t.Fatalf("metadata events = %#v", events)
	}
	recent, err := store.Recent(t.Context(), actor.ID, 100)
	if err != nil {
		t.Fatal(err)
	}
	if len(recent) != 1 || recent[0]["path"] != "notes.txt" || recent[0]["starred"] != true || recent[0]["exists"] != true {
		t.Fatalf("recent = %#v", recent)
	}
	if !reflect.DeepEqual(recent[0]["tags"], []string{"alpha", "zeta"}) {
		t.Fatalf("recent tags = %#v", recent[0]["tags"])
	}
	tags, err := store.ListTags(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	if !reflect.DeepEqual(tags, []TagSummary{{Name: "alpha", Count: 1}, {Name: "zeta", Count: 1}}) {
		t.Fatalf("tags = %#v", tags)
	}
}

func TestVersionLifecycleRestoreAndConfinement(t *testing.T) {
	store, root := domainStore(t)
	path := filepath.Join(root, "notes.txt")
	if err := os.WriteFile(path, []byte("version one"), 0o640); err != nil {
		t.Fatal(err)
	}
	target, err := store.resolvePath("notes.txt", false)
	if err != nil {
		t.Fatal(err)
	}
	actor := Actor{ID: 1, Username: "admin", DisplayName: "Administrator"}
	manual, err := store.CreateVersion(t.Context(), actor, target, "manual")
	if err != nil {
		t.Fatal(err)
	}
	if manual.Reason != "manual" || manual.OriginalPath != "notes.txt" || manual.Checksum == "" {
		t.Fatalf("manual version = %+v", manual)
	}
	stored, err := store.VersionPath(t.Context(), target, manual.ID)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(filepath.ToSlash(stored), "/.private-drive/versions/") {
		t.Fatalf("version path = %q", stored)
	}
	if err := filesystem.AtomicWrite(path, 0o640, 0, strings.NewReader("version two")); err != nil {
		t.Fatal(err)
	}
	restored, err := store.RestoreVersion(t.Context(), actor, target, manual.ID)
	if err != nil {
		t.Fatal(err)
	}
	if restored["versionId"] != manual.ID || restored["path"] != "notes.txt" {
		t.Fatalf("restored = %#v", restored)
	}
	contents, err := os.ReadFile(path)
	if err != nil || string(contents) != "version one" {
		t.Fatalf("restored contents = %q, %v", contents, err)
	}
	versions, err := store.ListVersions(t.Context(), target)
	if err != nil {
		t.Fatal(err)
	}
	if len(versions) != 2 || versions[0].Reason != "before-restore" || versions[1].Reason != "manual" {
		t.Fatalf("versions = %#v", versions)
	}
	checksum, err := Checksum(t.Context(), path)
	if err != nil || checksum != manual.Checksum {
		t.Fatalf("checksum = %q, %v; want %q", checksum, err, manual.Checksum)
	}

	if err := store.WithState(t.Context(), true, func(state *State) error {
		identity, _, identityErr := identityForPath(path)
		if identityErr != nil {
			return identityErr
		}
		state.Versions[identity] = append(state.Versions[identity], Version{
			ID: "tampered", Identity: identity, OriginalPath: "notes.txt", StoragePath: "secret.txt",
		})
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if _, err := store.VersionPath(t.Context(), target, "tampered"); err == nil || !strings.Contains(err.Error(), "không hợp lệ") {
		t.Fatalf("tampered storage path error = %v", err)
	}
}

func TestDuplicatesExcludePrivateStorageAndSymlinks(t *testing.T) {
	store, root := domainStore(t)
	for _, name := range []string{"a.bin", "b.bin"} {
		if err := os.WriteFile(filepath.Join(root, name), []byte("duplicate"), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(filepath.Join(root, "unique.bin"), []byte("unique"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := store.WithState(t.Context(), true, func(*State) error { return nil }); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, storageName, "ignored.bin"), []byte("duplicate"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(filepath.Join(root, "a.bin"), filepath.Join(root, "link.bin")); err != nil && !errors.Is(err, os.ErrPermission) {
		t.Logf("symlink unavailable: %v", err)
	}
	groups, err := store.Duplicates(t.Context(), 50000)
	if err != nil {
		t.Fatal(err)
	}
	if len(groups) != 1 || len(groups[0].Items) != 2 || groups[0].WastedBytes != uint64(len("duplicate")) {
		t.Fatalf("duplicate groups = %#v", groups)
	}
}

func TestPrependRecentPreservesUnknownFields(t *testing.T) {
	state := defaultState()
	raw := json.RawMessage(`{"identity":"one","path":"old","custom":{"keep":true}}`)
	state.Recent["1"] = []json.RawMessage{raw}
	if err := state.PrependRecent(1, "two", "new", "new", "files.star", false); err != nil {
		t.Fatal(err)
	}
	if len(state.Recent["1"]) != 2 || !strings.Contains(string(state.Recent["1"][1]), `"custom"`) {
		t.Fatalf("recent = %s", state.Recent["1"])
	}
}

func TestChecksumHonorsCancellation(t *testing.T) {
	path := filepath.Join(t.TempDir(), "large.bin")
	if err := os.WriteFile(path, make([]byte, 2*1024*1024), 0o600); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := Checksum(ctx, path); !errors.Is(err, context.Canceled) {
		t.Fatalf("checksum cancellation = %v", err)
	}
}

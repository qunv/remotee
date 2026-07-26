package privatedrive

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"syscall"
	"testing"
	"time"
)

func TestStatePreservesUnknownFields(t *testing.T) {
	root := t.TempDir()
	storage := filepath.Join(root, storageName)
	if err := os.MkdirAll(storage, 0o700); err != nil {
		t.Fatal(err)
	}
	initial := `{
  "version": 1,
  "stars": {},
  "tags": {},
  "recent": {},
  "trash": [],
  "versions": {},
  "events": [],
  "shareOptions": {},
  "fileRequests": {},
  "fileRequestSubmissions": [],
  "futureField": {"enabled": true}
}`
	if err := os.WriteFile(filepath.Join(storage, "state.json"), []byte(initial), 0o600); err != nil {
		t.Fatal(err)
	}
	store, err := New(root)
	if err != nil {
		t.Fatal(err)
	}
	if err := store.WithState(t.Context(), true, func(state *State) error {
		state.Stars["1"] = []string{"device:inode"}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(filepath.Join(storage, "state.json"))
	if err != nil {
		t.Fatal(err)
	}
	var raw map[string]json.RawMessage
	if err := json.Unmarshal(data, &raw); err != nil {
		t.Fatal(err)
	}
	if _, ok := raw["futureField"]; !ok {
		t.Fatal("unknown state field was discarded")
	}
	var stars map[string][]string
	if err := json.Unmarshal(raw["stars"], &stars); err != nil {
		t.Fatal(err)
	}
	if got := stars["1"]; len(got) != 1 || got[0] != "device:inode" {
		t.Fatalf("stars = %#v", stars)
	}
}

func TestCachedStateReadDoesNotWaitForFileLock(t *testing.T) {
	root := t.TempDir()
	store, err := New(root)
	if err != nil {
		t.Fatal(err)
	}
	if err := store.WithState(t.Context(), true, func(state *State) error {
		state.Stars["1"] = []string{"cached"}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	storage, err := store.storagePath()
	if err != nil {
		t.Fatal(err)
	}
	lockFile, err := os.OpenFile(filepath.Join(storage, "state.lock"), os.O_CREATE|os.O_RDWR, 0o600)
	if err != nil {
		t.Fatal(err)
	}
	defer lockFile.Close()
	if err := syscall.Flock(int(lockFile.Fd()), syscall.LOCK_EX); err != nil {
		t.Fatal(err)
	}
	defer syscall.Flock(int(lockFile.Fd()), syscall.LOCK_UN)

	ctx, cancel := context.WithTimeout(t.Context(), 100*time.Millisecond)
	defer cancel()
	if err := store.WithState(ctx, false, func(state *State) error {
		if len(state.Stars["1"]) != 1 || state.Stars["1"][0] != "cached" {
			t.Fatalf("cached state = %#v", state.Stars)
		}
		return nil
	}); err != nil {
		t.Fatalf("cached read waited for state lock: %v", err)
	}
}

func TestCachedStateAllowsConcurrentReaders(t *testing.T) {
	store, err := New(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if err := store.WithState(t.Context(), false, func(*State) error { return nil }); err != nil {
		t.Fatal(err)
	}
	entered := make(chan struct{}, 2)
	release := make(chan struct{})
	errorsCh := make(chan error, 2)
	for range 2 {
		go func() {
			errorsCh <- store.WithState(t.Context(), false, func(*State) error {
				entered <- struct{}{}
				<-release
				return nil
			})
		}()
	}
	for range 2 {
		select {
		case <-entered:
		case <-time.After(time.Second):
			close(release)
			t.Fatal("read-only state callbacks were serialized")
		}
	}
	close(release)
	for range 2 {
		if err := <-errorsCh; err != nil {
			t.Fatal(err)
		}
	}
}

func TestStateCacheReloadsAfterExternalReplacement(t *testing.T) {
	root := t.TempDir()
	store, err := New(root)
	if err != nil {
		t.Fatal(err)
	}
	if err := store.WithState(t.Context(), true, func(state *State) error {
		state.Stars["1"] = []string{"before"}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	storage, err := store.storagePath()
	if err != nil {
		t.Fatal(err)
	}
	external := defaultState()
	external.Stars["1"] = []string{"after"}
	if err := writeState(filepath.Join(storage, "state.json"), external); err != nil {
		t.Fatal(err)
	}
	if err := store.WithState(t.Context(), false, func(state *State) error {
		if len(state.Stars["1"]) != 1 || state.Stars["1"][0] != "after" {
			t.Fatalf("stale state cache = %#v", state.Stars)
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
}

func TestFailedStateWriteDoesNotMutateCache(t *testing.T) {
	store, err := New(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	if err := store.WithState(t.Context(), true, func(state *State) error {
		state.Stars["1"] = []string{"original"}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	expected := errors.New("stop")
	err = store.WithState(t.Context(), true, func(state *State) error {
		state.Stars["1"][0] = "mutated"
		return expected
	})
	if !errors.Is(err, expected) {
		t.Fatalf("failed write error = %v", err)
	}
	if err := store.WithState(t.Context(), false, func(state *State) error {
		if state.Stars["1"][0] != "original" {
			t.Fatalf("failed write leaked into cache: %#v", state.Stars)
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
}

func TestStateLockHonorsContextCancellation(t *testing.T) {
	root := t.TempDir()
	store, err := New(root)
	if err != nil {
		t.Fatal(err)
	}
	storage, err := store.ensureStorage()
	if err != nil {
		t.Fatal(err)
	}
	lockFile, err := os.OpenFile(filepath.Join(storage, "state.lock"), os.O_CREATE|os.O_RDWR, 0o600)
	if err != nil {
		t.Fatal(err)
	}
	defer lockFile.Close()
	if err := syscall.Flock(int(lockFile.Fd()), syscall.LOCK_EX); err != nil {
		t.Fatal(err)
	}
	defer syscall.Flock(int(lockFile.Fd()), syscall.LOCK_UN)

	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()
	started := time.Now()
	err = store.WithState(ctx, false, func(*State) error { return nil })
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("WithState error = %v, want deadline exceeded", err)
	}
	if elapsed := time.Since(started); elapsed > time.Second {
		t.Fatalf("lock cancellation took too long: %v", elapsed)
	}
}

func TestVersionedWriteCreatesSnapshotStateAndEvent(t *testing.T) {
	root := t.TempDir()
	path := filepath.Join(root, "notes.txt")
	original := []byte("before")
	if err := os.WriteFile(path, original, 0o640); err != nil {
		t.Fatal(err)
	}
	fixed := time.Unix(1700000000, 123456789)
	if err := os.Chtimes(path, fixed, fixed); err != nil {
		t.Fatal(err)
	}
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	identity, revision, err := fileIdentityAndRevision(path, info)
	if err != nil {
		t.Fatal(err)
	}
	store, err := New(root)
	if err != nil {
		t.Fatal(err)
	}
	actor := Actor{ID: 7, Username: "operator", DisplayName: "Operator"}
	result, err := store.VersionedWrite(t.Context(), VersionedWriteRequest{
		AbsolutePath: path, RelativePath: "notes.txt", ExpectedRevision: revision,
		Content: []byte("after"), Reason: "text-edit", Actor: actor, MaximumBytes: 2 << 20,
	})
	if err != nil {
		t.Fatal(err)
	}
	if result.Revision == revision || result.Size != 5 || result.Version.Identity != identity {
		t.Fatalf("unexpected result: %+v", result)
	}
	updated, err := os.ReadFile(path)
	if err != nil || string(updated) != "after" {
		t.Fatalf("updated content = %q, %v", updated, err)
	}

	var state State
	if err := store.WithState(t.Context(), false, func(value *State) error {
		state = *value
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	updatedInfo, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	updatedIdentity, _, err := fileIdentityAndRevision(path, updatedInfo)
	if err != nil {
		t.Fatal(err)
	}
	versions := state.Versions[updatedIdentity]
	if len(versions) != 1 || updatedIdentity == identity {
		t.Fatalf("versions = %#v, old identity=%q current identity=%q", state.Versions, identity, updatedIdentity)
	}
	version := versions[0]
	if version.Reason != "text-edit" || version.CreatedBy != actor.ID || version.CreatedByName != actor.DisplayName {
		t.Fatalf("version metadata = %+v", version)
	}
	snapshot, err := store.Root().ResolveNoSymlinks(version.StoragePath)
	if err != nil {
		t.Fatal(err)
	}
	snapshotData, err := os.ReadFile(snapshot)
	if err != nil || string(snapshotData) != "before" {
		t.Fatalf("snapshot = %q, %v", snapshotData, err)
	}
	hash := sha256.Sum256(original)
	if version.Checksum != hex.EncodeToString(hash[:]) {
		t.Fatalf("checksum = %q", version.Checksum)
	}
	if len(state.Events) != 1 || state.Events[0].Action != "files.version.create" || state.Events[0].Path != "notes.txt" {
		t.Fatalf("events = %#v", state.Events)
	}
}

func TestVersionedWriteConflictDoesNotCreateVersion(t *testing.T) {
	root := t.TempDir()
	path := filepath.Join(root, "notes.txt")
	if err := os.WriteFile(path, []byte("before"), 0o600); err != nil {
		t.Fatal(err)
	}
	store, err := New(root)
	if err != nil {
		t.Fatal(err)
	}
	_, err = store.VersionedWrite(t.Context(), VersionedWriteRequest{
		AbsolutePath: path, RelativePath: "notes.txt", ExpectedRevision: "stale",
		Content: []byte("after"), Reason: "text-edit", Actor: Actor{ID: 1}, MaximumBytes: 2 << 20,
	})
	if !errors.Is(err, ErrRevisionConflict) {
		t.Fatalf("VersionedWrite error = %v, want conflict", err)
	}
	if data, err := os.ReadFile(path); err != nil || string(data) != "before" {
		t.Fatalf("source changed on conflict: %q, %v", data, err)
	}
	if err := store.WithState(t.Context(), false, func(state *State) error {
		if len(state.Versions) != 0 || len(state.Events) != 0 {
			t.Fatalf("state changed on conflict: %+v", state)
		}
		return nil
	}); err != nil {
		t.Fatal(err)
	}
}

func TestStateLockRejectsSymlink(t *testing.T) {
	root := t.TempDir()
	storage := filepath.Join(root, storageName)
	if err := os.MkdirAll(storage, 0o700); err != nil {
		t.Fatal(err)
	}
	outside := filepath.Join(t.TempDir(), "outside.lock")
	if err := os.WriteFile(outside, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outside, filepath.Join(storage, "state.lock")); err != nil {
		t.Skipf("symlink unavailable: %v", err)
	}
	store, err := New(root)
	if err != nil {
		t.Fatal(err)
	}
	err = store.WithState(t.Context(), false, func(*State) error { return nil })
	if !errors.Is(err, ErrStateLock) {
		t.Fatalf("WithState error = %v, want ErrStateLock", err)
	}
}

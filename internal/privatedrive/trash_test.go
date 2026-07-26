package privatedrive

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func addTrashFixture(t *testing.T, store *Store, root, id, originalPath, contents string) (string, map[string]any) {
	t.Helper()
	original := filepath.Join(root, filepath.FromSlash(originalPath))
	if err := os.MkdirAll(filepath.Dir(original), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(original, []byte(contents), 0o640); err != nil {
		t.Fatal(err)
	}
	identity, _, err := identityForPath(original)
	if err != nil {
		t.Fatal(err)
	}
	container := filepath.Join(root, storageName, "trash", id)
	if err := os.MkdirAll(container, 0o700); err != nil {
		t.Fatal(err)
	}
	stored := filepath.Join(container, filepath.Base(original))
	if err := os.Rename(original, stored); err != nil {
		t.Fatal(err)
	}
	record := map[string]any{
		"id": id, "identity": identity, "name": filepath.Base(original),
		"originalPath": filepath.ToSlash(originalPath),
		"storedPath":   filepath.ToSlash(filepath.Join(storageName, "trash", id, filepath.Base(original))),
		"directory":    false, "deletedBy": float64(9), "deletedByName": "Admin",
		"deletedAt": "2026-07-25T00:00:00Z", "size": float64(len(contents)),
		"custom": map[string]any{"keep": true},
	}
	raw, err := json.Marshal(record)
	if err != nil {
		t.Fatal(err)
	}
	if err := store.WithState(t.Context(), true, func(state *State) error {
		state.Trash = append(state.Trash, raw)
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	return stored, record
}

func TestTrashRestorePreservesRecordAndActivity(t *testing.T) {
	store, root := domainStore(t)
	stored, _ := addTrashFixture(t, store, root, "trash-one", "missing/docs/note.txt", "restored")
	if err := os.RemoveAll(filepath.Join(root, "missing")); err != nil {
		t.Fatal(err)
	}
	// Removing the original parent must not remove the stored trash object.
	if _, err := os.Stat(stored); err != nil {
		t.Fatal(err)
	}
	actor := Actor{ID: 1, Username: "admin", DisplayName: "Administrator"}
	item, err := store.RestoreTrash(t.Context(), actor, "trash-one", nil)
	if err != nil {
		t.Fatal(err)
	}
	if item["restoredPath"] != "missing/docs/note.txt" || item["deletedBy"] != float64(9) {
		t.Fatalf("restored item = %#v", item)
	}
	custom, ok := item["custom"].(map[string]any)
	if !ok || custom["keep"] != true {
		t.Fatalf("custom field was lost: %#v", item)
	}
	contents, err := os.ReadFile(filepath.Join(root, "missing", "docs", "note.txt"))
	if err != nil || string(contents) != "restored" {
		t.Fatalf("restored contents = %q, %v", contents, err)
	}
	if _, err := os.Stat(filepath.Dir(stored)); !os.IsNotExist(err) {
		t.Fatalf("trash container still exists: %v", err)
	}
	var state State
	if err := store.WithState(t.Context(), false, func(current *State) error {
		state = *current
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	if len(state.Trash) != 0 || len(state.Events) != 1 || state.Events[0].Action != "files.restore" || len(state.Recent["1"]) != 1 {
		t.Fatalf("state after restore: trash=%s events=%#v recent=%#v", state.Trash, state.Events, state.Recent)
	}
}

func TestTrashRestoreConflictLeavesStoredDataAndState(t *testing.T) {
	store, root := domainStore(t)
	stored, _ := addTrashFixture(t, store, root, "trash-conflict", "docs/note.txt", "stored")
	target := filepath.Join(root, "docs", "note.txt")
	if err := os.WriteFile(target, []byte("existing"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := store.RestoreTrash(t.Context(), Actor{ID: 1}, "trash-conflict", nil); err == nil {
		t.Fatal("restore conflict unexpectedly succeeded")
	}
	if contents, err := os.ReadFile(stored); err != nil || string(contents) != "stored" {
		t.Fatalf("stored trash changed = %q, %v", contents, err)
	}
	if contents, err := os.ReadFile(target); err != nil || string(contents) != "existing" {
		t.Fatalf("existing target changed = %q, %v", contents, err)
	}
	items, err := store.ListTrash(t.Context())
	if err != nil || len(items) != 1 {
		t.Fatalf("trash items = %#v, %v", items, err)
	}
}

func TestPurgeTrashUsesStagingAndHandlesStaleRecord(t *testing.T) {
	store, root := domainStore(t)
	firstStored, _ := addTrashFixture(t, store, root, "trash-first", "first.txt", "first")
	secondStored, _ := addTrashFixture(t, store, root, "trash-second", "second.txt", "second")
	id := "trash-first"
	if err := store.PurgeTrash(t.Context(), Actor{ID: 1}, &id); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Dir(firstStored)); !os.IsNotExist(err) {
		t.Fatalf("purged container still exists: %v", err)
	}
	if _, err := os.Stat(secondStored); err != nil {
		t.Fatalf("unselected trash was removed: %v", err)
	}
	items, err := store.ListTrash(t.Context())
	if err != nil || len(items) != 1 || items[0]["id"] != "trash-second" {
		t.Fatalf("trash after selective purge = %#v, %v", items, err)
	}

	stale := map[string]any{
		"id": "stale", "identity": "1:2", "name": "gone.txt", "originalPath": "gone.txt",
		"storedPath": filepath.ToSlash(filepath.Join(storageName, "trash", "stale", "gone.txt")),
		"directory":  false,
	}
	raw, _ := json.Marshal(stale)
	if err := store.WithState(t.Context(), true, func(state *State) error {
		state.Trash = append(state.Trash, raw)
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	staleID := "stale"
	if err := store.PurgeTrash(t.Context(), Actor{ID: 1}, &staleID); err != nil {
		t.Fatalf("purge stale record: %v", err)
	}
	items, err = store.ListTrash(t.Context())
	if err != nil || len(items) != 1 || items[0]["id"] != "trash-second" {
		t.Fatalf("trash after stale purge = %#v, %v", items, err)
	}
}

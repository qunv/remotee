package profilemedia

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func validPNG() []byte {
	return []byte{0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0}
}

func TestStoreSaveFindAndRemove(t *testing.T) {
	store := New(filepath.Join(t.TempDir(), "profile-media"))
	if got := store.URL(7, "avatar"); got != "" {
		t.Fatalf("missing media URL = %q", got)
	}
	url, err := store.Save(7, "avatar", validPNG(), 1024)
	if err != nil {
		t.Fatalf("Save: %v", err)
	}
	if url == "" {
		t.Fatal("Save returned empty URL")
	}
	path, mimeType, ok := store.Find(7, "avatar")
	if !ok || mimeType != "image/png" {
		t.Fatalf("Find = %q, %q, %v", path, mimeType, ok)
	}
	if err := store.Remove(7, "avatar"); err != nil {
		t.Fatalf("Remove: %v", err)
	}
	if _, _, ok := store.Find(7, "avatar"); ok {
		t.Fatal("media still exists after Remove")
	}
}

func TestStoreRejectsShortSignature(t *testing.T) {
	store := New(filepath.Join(t.TempDir(), "profile-media"))
	_, err := store.Save(1, "avatar", validPNG()[:8], 1024)
	if !errors.Is(err, ErrUnsupportedType) {
		t.Fatalf("Save error = %v, want ErrUnsupportedType", err)
	}
}

func TestStoreRejectsSymlinkedUserDirectory(t *testing.T) {
	base := t.TempDir()
	root := filepath.Join(base, "profile-media")
	if err := os.Mkdir(root, 0o755); err != nil {
		t.Fatal(err)
	}
	outside := t.TempDir()
	if err := os.Symlink(outside, filepath.Join(root, "9")); err != nil {
		t.Skipf("symlink unavailable: %v", err)
	}
	store := New(root)
	_, err := store.Save(9, "cover", validPNG(), 1024)
	if !errors.Is(err, ErrUnsafeStorage) {
		t.Fatalf("Save error = %v, want ErrUnsafeStorage", err)
	}
}

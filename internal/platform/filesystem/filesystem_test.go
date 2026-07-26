package filesystem

import (
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestCleanRelativeRejectsAbsoluteAndTraversal(t *testing.T) {
	for _, value := range []string{"/etc/passwd", "../secret", "folder/../../secret", `C:\\Windows\\system32`} {
		if _, err := CleanRelative(value); !errors.Is(err, ErrOutsideRoot) {
			t.Fatalf("CleanRelative(%q) error = %v, want ErrOutsideRoot", value, err)
		}
	}
	value, err := CleanRelative("folder/../safe.txt")
	if err != nil || value != "safe.txt" {
		t.Fatalf("unexpected clean result: %q, %v", value, err)
	}
}

func TestResolveRejectsSymlinkEscape(t *testing.T) {
	rootPath := t.TempDir()
	outside := t.TempDir()
	if err := os.Symlink(outside, filepath.Join(rootPath, "escape")); err != nil {
		t.Skipf("symlink unavailable: %v", err)
	}
	root, err := OpenRoot(rootPath)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := root.Resolve("escape/secret.txt", true); !errors.Is(err, ErrOutsideRoot) {
		t.Fatalf("Resolve error = %v, want ErrOutsideRoot", err)
	}
}

func TestAtomicWriteIsBoundedAndAtomic(t *testing.T) {
	directory := t.TempDir()
	path := filepath.Join(directory, "value.txt")
	if err := os.WriteFile(path, []byte("original"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := AtomicWrite(path, 0o600, 4, strings.NewReader("too-long")); err == nil {
		t.Fatal("expected size limit error")
	}
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if string(data) != "original" {
		t.Fatalf("destination changed after failed write: %q", data)
	}
	if err := AtomicWrite(path, 0o600, 16, strings.NewReader("updated")); err != nil {
		t.Fatal(err)
	}
	data, err = os.ReadFile(path)
	if err != nil || string(data) != "updated" {
		t.Fatalf("successful write = %q, %v", data, err)
	}
}

func TestResolveNoSymlinksRejectsInternalSymlink(t *testing.T) {
	rootPath := t.TempDir()
	if err := os.WriteFile(filepath.Join(rootPath, "target.txt"), []byte("data"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(filepath.Join(rootPath, "target.txt"), filepath.Join(rootPath, "link.txt")); err != nil {
		t.Skipf("symlink unavailable: %v", err)
	}
	root, err := OpenRoot(rootPath)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := root.ResolveNoSymlinks("link.txt"); !errors.Is(err, ErrOutsideRoot) {
		t.Fatalf("ResolveNoSymlinks error = %v, want ErrOutsideRoot", err)
	}
	resolved, err := root.ResolveNoSymlinks("target.txt")
	if err != nil || resolved != filepath.Join(rootPath, "target.txt") {
		t.Fatalf("resolved = %q, %v", resolved, err)
	}
}

func TestSecureOpenDescriptorSurvivesPathReplacement(t *testing.T) {
	rootPath := t.TempDir()
	safePath := filepath.Join(rootPath, "document.txt")
	if err := os.WriteFile(safePath, []byte("safe"), 0o600); err != nil {
		t.Fatal(err)
	}
	outside := filepath.Join(t.TempDir(), "outside.txt")
	if err := os.WriteFile(outside, []byte("outside"), 0o600); err != nil {
		t.Fatal(err)
	}
	root, err := OpenRoot(rootPath)
	if err != nil {
		t.Fatal(err)
	}
	file, err := root.Open("document.txt")
	if err != nil {
		t.Fatal(err)
	}
	defer file.Close()
	if err := os.Rename(safePath, filepath.Join(rootPath, "original.txt")); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outside, safePath); err != nil {
		t.Skipf("symlink unavailable: %v", err)
	}
	if _, err := file.Seek(0, 0); err != nil {
		t.Fatal(err)
	}
	opened, err := io.ReadAll(file)
	if err != nil || string(opened) != "safe" {
		t.Fatalf("opened descriptor = %q, %v", opened, err)
	}
	if _, err := root.Open("document.txt"); !errors.Is(err, ErrOutsideRoot) {
		t.Fatalf("replacement symlink open error = %v", err)
	}
}

func TestSecureAtomicWriteReplacesSymlinkWithoutFollowingIt(t *testing.T) {
	rootPath := t.TempDir()
	outside := filepath.Join(t.TempDir(), "outside.txt")
	if err := os.WriteFile(outside, []byte("outside"), 0o600); err != nil {
		t.Fatal(err)
	}
	destination := filepath.Join(rootPath, "value.txt")
	if err := os.Symlink(outside, destination); err != nil {
		t.Skipf("symlink unavailable: %v", err)
	}
	root, err := OpenRoot(rootPath)
	if err != nil {
		t.Fatal(err)
	}
	if err := root.AtomicWrite("value.txt", 0o600, 32, strings.NewReader("updated")); err != nil {
		t.Fatal(err)
	}
	outsideData, err := os.ReadFile(outside)
	if err != nil || string(outsideData) != "outside" {
		t.Fatalf("outside target changed = %q, %v", outsideData, err)
	}
	info, err := os.Lstat(destination)
	if err != nil || info.Mode()&os.ModeSymlink != 0 || !info.Mode().IsRegular() {
		t.Fatalf("destination was not replaced safely: %v, %v", info, err)
	}
	data, err := os.ReadFile(destination)
	if err != nil || string(data) != "updated" {
		t.Fatalf("destination = %q, %v", data, err)
	}
}

func TestSecureRootRejectsDirectoryReplacement(t *testing.T) {
	parent := t.TempDir()
	rootPath := filepath.Join(parent, "root")
	if err := os.Mkdir(rootPath, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(rootPath, "safe.txt"), []byte("safe"), 0o600); err != nil {
		t.Fatal(err)
	}
	root, err := OpenRoot(rootPath)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(rootPath, filepath.Join(parent, "original")); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(rootPath, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(rootPath, "safe.txt"), []byte("attacker"), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := root.Open("safe.txt"); !errors.Is(err, ErrOutsideRoot) {
		t.Fatalf("replaced root error = %v", err)
	}
}

func TestMkdirAllNoSymlinks(t *testing.T) {
	rootPath := t.TempDir()
	root, err := OpenRoot(rootPath)
	if err != nil {
		t.Fatal(err)
	}
	created, err := root.MkdirAllNoSymlinks("chat/42", 0o700)
	if err != nil {
		t.Fatal(err)
	}
	if info, err := os.Stat(created); err != nil || !info.IsDir() {
		t.Fatalf("created directory invalid: %v, %v", info, err)
	}
	outside := t.TempDir()
	if err := os.Symlink(outside, filepath.Join(rootPath, "unsafe")); err != nil {
		t.Skipf("symlink unavailable: %v", err)
	}
	if _, err := root.MkdirAllNoSymlinks("unsafe/child", 0o700); !errors.Is(err, ErrOutsideRoot) {
		t.Fatalf("MkdirAllNoSymlinks error = %v, want ErrOutsideRoot", err)
	}
}

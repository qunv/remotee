package filesystem

import (
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

var (
	ErrOutsideRoot = errors.New("path escapes configured root")
	ErrTooLarge    = errors.New("stream exceeds maximum size")
)

type Root struct {
	path string
	real string
}

func OpenRoot(path string) (*Root, error) {
	absolute, err := filepath.Abs(path)
	if err != nil {
		return nil, err
	}
	clean := filepath.Clean(absolute)
	real, err := filepath.EvalSymlinks(clean)
	if err != nil {
		if !errors.Is(err, os.ErrNotExist) {
			return nil, err
		}
		real = clean
	}
	return &Root{path: clean, real: real}, nil
}
func (r *Root) Path() string { return r.path }
func CleanRelative(value string) (string, error) {
	value = strings.TrimSpace(strings.ReplaceAll(value, "\\", "/"))
	hasWindowsDrive := len(value) >= 2 && value[1] == ':' &&
		((value[0] >= 'a' && value[0] <= 'z') || (value[0] >= 'A' && value[0] <= 'Z'))
	if strings.HasPrefix(value, "/") || hasWindowsDrive || filepath.IsAbs(filepath.FromSlash(value)) {
		return "", ErrOutsideRoot
	}
	clean := filepath.Clean(filepath.FromSlash(value))
	if clean == "." {
		return "", nil
	}
	if filepath.IsAbs(clean) || clean == ".." || strings.HasPrefix(clean, ".."+string(filepath.Separator)) {
		return "", ErrOutsideRoot
	}
	return clean, nil
}
func (r *Root) Resolve(relative string, allowMissing bool) (string, error) {
	clean, err := CleanRelative(relative)
	if err != nil {
		return "", err
	}
	candidate := filepath.Join(r.path, clean)
	parent := candidate
	if allowMissing {
		parent = filepath.Dir(candidate)
	}
	realParent, err := filepath.EvalSymlinks(parent)
	if err != nil {
		if allowMissing && errors.Is(err, os.ErrNotExist) {
			return r.resolveExistingAncestor(candidate)
		}
		return "", err
	}
	if !within(r.real, realParent) {
		return "", ErrOutsideRoot
	}
	if !allowMissing {
		realCandidate, err := filepath.EvalSymlinks(candidate)
		if err != nil {
			return "", err
		}
		if !within(r.real, realCandidate) {
			return "", ErrOutsideRoot
		}
		return realCandidate, nil
	}
	return candidate, nil
}
func (r *Root) resolveExistingAncestor(candidate string) (string, error) {
	current := filepath.Dir(candidate)
	for {
		real, err := filepath.EvalSymlinks(current)
		if err == nil {
			if !within(r.real, real) {
				return "", ErrOutsideRoot
			}
			return candidate, nil
		}
		next := filepath.Dir(current)
		if next == current {
			return "", err
		}
		current = next
	}
}
func within(root, path string) bool {
	rel, err := filepath.Rel(root, path)
	return err == nil && rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator))
}

func AtomicWrite(path string, perm fs.FileMode, maxBytes int64, source io.Reader) error {
	dir := filepath.Dir(path)
	temp, err := os.CreateTemp(dir, ".remotee-upload-*")
	if err != nil {
		return err
	}
	name := temp.Name()
	defer os.Remove(name)
	defer temp.Close()
	if err := temp.Chmod(perm); err != nil {
		return err
	}
	reader := source
	if maxBytes > 0 {
		reader = io.LimitReader(source, maxBytes+1)
	}
	written, err := io.Copy(temp, reader)
	if err != nil {
		return err
	}
	if maxBytes > 0 && written > maxBytes {
		return fmt.Errorf("%w: wrote %d bytes", ErrTooLarge, written)
	}
	if err := temp.Sync(); err != nil {
		return err
	}
	if err := temp.Close(); err != nil {
		return err
	}
	return os.Rename(name, path)
}

// ResolveNoSymlinks resolves an existing relative path while rejecting every
// symlink component, even when the symlink target remains inside the root.
func (r *Root) ResolveNoSymlinks(relative string) (string, error) {
	clean, err := CleanRelative(relative)
	if err != nil {
		return "", err
	}
	if clean == "" {
		return r.path, nil
	}
	current := r.path
	for _, component := range strings.Split(filepath.ToSlash(clean), "/") {
		current = filepath.Join(current, component)
		info, err := os.Lstat(current)
		if err != nil {
			return "", err
		}
		if info.Mode()&os.ModeSymlink != 0 {
			return "", ErrOutsideRoot
		}
	}
	if !within(r.path, current) {
		return "", ErrOutsideRoot
	}
	return current, nil
}

// MkdirAllNoSymlinks creates a relative directory tree while rejecting
// symlink and non-directory components.
func (r *Root) MkdirAllNoSymlinks(relative string, perm fs.FileMode) (string, error) {
	clean, err := CleanRelative(relative)
	if err != nil {
		return "", err
	}
	rootInfo, err := os.Lstat(r.path)
	if err != nil {
		return "", err
	}
	if rootInfo.Mode()&os.ModeSymlink != 0 || !rootInfo.IsDir() {
		return "", ErrOutsideRoot
	}
	current := r.path
	if clean == "" {
		return current, nil
	}
	for _, component := range strings.Split(filepath.ToSlash(clean), "/") {
		current = filepath.Join(current, component)
		info, statErr := os.Lstat(current)
		if errors.Is(statErr, os.ErrNotExist) {
			if err := os.Mkdir(current, perm); err != nil && !errors.Is(err, os.ErrExist) {
				return "", err
			}
			info, statErr = os.Lstat(current)
		}
		if statErr != nil {
			return "", statErr
		}
		if info.Mode()&os.ModeSymlink != 0 || !info.IsDir() {
			return "", ErrOutsideRoot
		}
	}
	return current, nil
}

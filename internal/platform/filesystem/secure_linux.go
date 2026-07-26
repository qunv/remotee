//go:build linux

package filesystem

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"

	"golang.org/x/sys/unix"
)

const secureResolveFlags = unix.RESOLVE_BENEATH | unix.RESOLVE_NO_MAGICLINKS | unix.RESOLVE_NO_SYMLINKS

func (r *Root) openRootFile() (*os.File, error) {
	fd, err := unix.Open(r.path, unix.O_PATH|unix.O_DIRECTORY|unix.O_CLOEXEC|unix.O_NOFOLLOW, 0)
	if err != nil {
		return nil, securePathError(err)
	}
	file := os.NewFile(uintptr(fd), r.path)
	if file == nil {
		_ = unix.Close(fd)
		return nil, fmt.Errorf("open filesystem root")
	}
	info, err := file.Stat()
	if err != nil {
		_ = file.Close()
		return nil, err
	}
	if r.identity == nil || !os.SameFile(r.identity, info) {
		_ = file.Close()
		return nil, ErrOutsideRoot
	}
	return file, nil
}

func securePathError(err error) error {
	if errors.Is(err, unix.ELOOP) || errors.Is(err, unix.EXDEV) || errors.Is(err, unix.ENOTDIR) {
		return ErrOutsideRoot
	}
	return err
}

func cleanOpenPath(relative string) (string, error) {
	clean, err := CleanRelative(relative)
	if err != nil {
		return "", err
	}
	if clean == "" {
		return ".", nil
	}
	return filepath.ToSlash(clean), nil
}

func openAt(root *os.File, relative string, flags int) (*os.File, error) {
	path, err := cleanOpenPath(relative)
	if err != nil {
		return nil, err
	}
	fd, err := unix.Openat2(int(root.Fd()), path, &unix.OpenHow{
		Flags:   uint64(flags | unix.O_CLOEXEC | unix.O_NOFOLLOW),
		Resolve: secureResolveFlags,
	})
	if err != nil {
		return nil, securePathError(err)
	}
	file := os.NewFile(uintptr(fd), path)
	if file == nil {
		_ = unix.Close(fd)
		return nil, fmt.Errorf("open secure path")
	}
	return file, nil
}

// Open opens a regular path beneath the configured root without following any
// symlink component. The returned descriptor remains bound to the checked file
// even if directory entries are replaced concurrently.
func (r *Root) Open(relative string) (*os.File, error) {
	root, err := r.openRootFile()
	if err != nil {
		return nil, err
	}
	defer root.Close()
	return openAt(root, relative, unix.O_RDONLY)
}

// OpenDirectory opens a directory beneath the root without following symlinks.
func (r *Root) OpenDirectory(relative string) (*os.File, error) {
	root, err := r.openRootFile()
	if err != nil {
		return nil, err
	}
	defer root.Close()
	return openAt(root, relative, unix.O_RDONLY|unix.O_DIRECTORY)
}

func (r *Root) Stat(relative string) (os.FileInfo, error) {
	root, err := r.openRootFile()
	if err != nil {
		return nil, err
	}
	defer root.Close()
	file, err := openAt(root, relative, unix.O_PATH)
	if err != nil {
		return nil, err
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil {
		return nil, err
	}
	if info.Mode()&os.ModeSymlink != 0 {
		return nil, ErrOutsideRoot
	}
	return info, nil
}

func (r *Root) ReadDir(relative string) ([]os.DirEntry, error) {
	directory, err := r.OpenDirectory(relative)
	if err != nil {
		return nil, err
	}
	defer directory.Close()
	return directory.ReadDir(-1)
}

func secureParent(root *os.File, relative string) (*os.File, string, error) {
	clean, err := CleanRelative(relative)
	if err != nil {
		return nil, "", err
	}
	if clean == "" {
		return nil, "", ErrOutsideRoot
	}
	base := filepath.Base(clean)
	parent := filepath.Dir(clean)
	if parent == "." {
		parent = ""
	}
	directory, err := openAt(root, parent, unix.O_RDONLY|unix.O_DIRECTORY)
	if err != nil {
		return nil, "", err
	}
	return directory, base, nil
}

// AtomicWrite writes and renames within a securely opened parent directory.
// A concurrently inserted symlink at the destination is replaced as a directory
// entry and is never followed.
func (r *Root) AtomicWrite(relative string, perm fs.FileMode, maxBytes int64, source io.Reader) error {
	root, err := r.openRootFile()
	if err != nil {
		return err
	}
	defer root.Close()
	parent, base, err := secureParent(root, relative)
	if err != nil {
		return err
	}
	defer parent.Close()

	var temporary string
	var output *os.File
	for attempt := 0; attempt < 32; attempt++ {
		var random [12]byte
		if _, err := rand.Read(random[:]); err != nil {
			return err
		}
		temporary = ".remotee-upload-" + hex.EncodeToString(random[:])
		fd, openErr := unix.Openat(int(parent.Fd()), temporary,
			unix.O_WRONLY|unix.O_CREAT|unix.O_EXCL|unix.O_CLOEXEC|unix.O_NOFOLLOW, uint32(perm.Perm()))
		if errors.Is(openErr, unix.EEXIST) {
			continue
		}
		if openErr != nil {
			return securePathError(openErr)
		}
		output = os.NewFile(uintptr(fd), temporary)
		break
	}
	if output == nil {
		return fmt.Errorf("cannot allocate secure temporary file")
	}
	cleanup := true
	defer func() {
		_ = output.Close()
		if cleanup {
			_ = unix.Unlinkat(int(parent.Fd()), temporary, 0)
		}
	}()
	if err := output.Chmod(perm); err != nil {
		return err
	}
	reader := source
	if maxBytes > 0 {
		reader = io.LimitReader(source, maxBytes+1)
	}
	written, err := io.Copy(output, reader)
	if err != nil {
		return err
	}
	if maxBytes > 0 && written > maxBytes {
		return fmt.Errorf("%w: wrote %d bytes", ErrTooLarge, written)
	}
	if err := output.Sync(); err != nil {
		return err
	}
	if err := output.Close(); err != nil {
		return err
	}
	if err := unix.Renameat2(int(parent.Fd()), temporary, int(parent.Fd()), base, 0); err != nil {
		return securePathError(err)
	}
	cleanup = false
	return unix.Fsync(int(parent.Fd()))
}

func (r *Root) Mkdir(relative string, perm fs.FileMode) error {
	root, err := r.openRootFile()
	if err != nil {
		return err
	}
	defer root.Close()
	parent, base, err := secureParent(root, relative)
	if err != nil {
		return err
	}
	defer parent.Close()
	if err := unix.Mkdirat(int(parent.Fd()), base, uint32(perm.Perm())); err != nil {
		return securePathError(err)
	}
	return unix.Fsync(int(parent.Fd()))
}

func (r *Root) Rename(source, destination string, noReplace bool) error {
	root, err := r.openRootFile()
	if err != nil {
		return err
	}
	defer root.Close()
	sourceParent, sourceName, err := secureParent(root, source)
	if err != nil {
		return err
	}
	defer sourceParent.Close()
	destinationParent, destinationName, err := secureParent(root, destination)
	if err != nil {
		return err
	}
	defer destinationParent.Close()
	flags := uint(0)
	if noReplace {
		flags = unix.RENAME_NOREPLACE
	}
	if err := unix.Renameat2(int(sourceParent.Fd()), sourceName, int(destinationParent.Fd()), destinationName, flags); err != nil {
		return securePathError(err)
	}
	return errors.Join(unix.Fsync(int(sourceParent.Fd())), unix.Fsync(int(destinationParent.Fd())))
}

func (r *Root) Remove(relative string, directory bool) error {
	root, err := r.openRootFile()
	if err != nil {
		return err
	}
	defer root.Close()
	parent, base, err := secureParent(root, relative)
	if err != nil {
		return err
	}
	defer parent.Close()
	flags := 0
	if directory {
		flags = unix.AT_REMOVEDIR
	}
	if err := unix.Unlinkat(int(parent.Fd()), base, flags); err != nil {
		return securePathError(err)
	}
	return unix.Fsync(int(parent.Fd()))
}

// RemoveAll removes a path tree using directory descriptors and never follows
// symlinks. A symlink encountered inside the tree is unlinked as an entry.
func (r *Root) RemoveAll(relative string) error {
	root, err := r.openRootFile()
	if err != nil {
		return err
	}
	defer root.Close()
	parent, base, err := secureParent(root, relative)
	if err != nil {
		return err
	}
	defer parent.Close()
	if err := removeEntryAt(parent, base); err != nil {
		return err
	}
	return unix.Fsync(int(parent.Fd()))
}

func removeEntryAt(parent *os.File, name string) error {
	child, err := openAt(parent, name, unix.O_RDONLY|unix.O_DIRECTORY)
	if err != nil {
		if errors.Is(err, unix.ENOENT) || errors.Is(err, os.ErrNotExist) {
			return nil
		}
		if errors.Is(err, ErrOutsideRoot) {
			return securePathError(unix.Unlinkat(int(parent.Fd()), name, 0))
		}
		return securePathError(unix.Unlinkat(int(parent.Fd()), name, 0))
	}
	entries, readErr := child.ReadDir(-1)
	if readErr != nil {
		_ = child.Close()
		return readErr
	}
	for _, entry := range entries {
		if err := removeEntryAt(child, entry.Name()); err != nil {
			_ = child.Close()
			return err
		}
	}
	if err := child.Close(); err != nil {
		return err
	}
	return securePathError(unix.Unlinkat(int(parent.Fd()), name, unix.AT_REMOVEDIR))
}

func (r *Root) mkdirAllNoSymlinks(relative string, perm fs.FileMode) (string, error) {
	clean, err := CleanRelative(relative)
	if err != nil {
		return "", err
	}
	root, err := r.openRootFile()
	if err != nil {
		return "", err
	}
	defer root.Close()
	current, err := openAt(root, "", unix.O_RDONLY|unix.O_DIRECTORY)
	if err != nil {
		return "", err
	}
	defer func() { _ = current.Close() }()
	if clean == "" {
		return r.path, nil
	}
	for _, component := range splitComponents(clean) {
		next, openErr := openAt(current, component, unix.O_RDONLY|unix.O_DIRECTORY)
		if errors.Is(openErr, unix.ENOENT) || errors.Is(openErr, os.ErrNotExist) {
			if mkdirErr := unix.Mkdirat(int(current.Fd()), component, uint32(perm.Perm())); mkdirErr != nil && !errors.Is(mkdirErr, unix.EEXIST) {
				return "", securePathError(mkdirErr)
			}
			next, openErr = openAt(current, component, unix.O_RDONLY|unix.O_DIRECTORY)
		}
		if openErr != nil {
			return "", securePathError(openErr)
		}
		_ = current.Close()
		current = next
	}
	return filepath.Join(r.path, clean), nil
}

func splitComponents(clean string) []string {
	components := make([]string, 0, 8)
	for _, component := range strings.Split(filepath.ToSlash(clean), "/") {
		if component != "" {
			components = append(components, component)
		}
	}
	return components
}

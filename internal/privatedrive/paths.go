package privatedrive

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"syscall"

	"github.com/qunv/server-manager/remotee/internal/platform/filesystem"
	"github.com/qunv/server-manager/remotee/internal/platform/httpx"
)

const (
	maxPathLength   = 1024
	chatStorageName = ".server-manager-chat"
)

type Target struct {
	Absolute string
	Relative string
}

type resolvedPath = Target

// ResolvePath exposes the same confined, no-symlink path resolution used by
// the Private Drive HTTP handlers to sibling domains such as public sharing.
func (s *Store) ResolvePath(input string, allowRoot bool) (Target, error) {
	return s.resolvePath(input, allowRoot)
}

// IdentityForPath returns the stable device/inode identity used by legacy
// file-share records and rejects symlinks and special files.
func IdentityForPath(path string) (string, error) {
	identity, _, err := identityForPath(path)
	return identity, err
}

func (s *Store) resolvePath(input string, allowRoot bool) (resolvedPath, error) {
	if len(input) > maxPathLength || strings.ContainsRune(input, '\x00') || strings.Contains(input, "\\") {
		return resolvedPath{}, httpx.NotFound("Đường dẫn không hợp lệ.")
	}
	if filepath.IsAbs(filepath.FromSlash(input)) || strings.HasPrefix(input, "/") || hasWindowsDrive(input) {
		return resolvedPath{}, httpx.NotFound("Chỉ được dùng đường dẫn trong Samba Workspace.")
	}
	if input == "" {
		if !allowRoot {
			return resolvedPath{}, httpx.NotFound("Không thể thao tác thư mục gốc.")
		}
		return resolvedPath{Absolute: s.root.Path()}, nil
	}

	components := make([]string, 0, 8)
	for _, component := range strings.Split(input, "/") {
		if component == "" {
			continue
		}
		if !validPathName(component) || component == storageName || component == chatStorageName {
			return resolvedPath{}, httpx.NotFound("Đường dẫn chứa tên không hợp lệ hoặc vùng hệ thống.")
		}
		components = append(components, component)
	}
	if len(components) == 0 {
		if !allowRoot {
			return resolvedPath{}, httpx.NotFound("Không thể thao tác thư mục gốc.")
		}
		return resolvedPath{Absolute: s.root.Path()}, nil
	}
	relative := filepath.ToSlash(filepath.Join(components...))
	absolute, err := s.root.ResolveNoSymlinks(relative)
	if errors.Is(err, filesystem.ErrOutsideRoot) {
		return resolvedPath{}, httpx.NotFound("Không hỗ trợ symbolic link.")
	}
	if errors.Is(err, os.ErrNotExist) {
		return resolvedPath{}, httpx.NotFound("Không tìm thấy tệp hoặc thư mục.")
	}
	if err != nil {
		return resolvedPath{}, httpx.NotFound("Không tìm thấy tệp hoặc thư mục.")
	}
	return resolvedPath{Absolute: absolute, Relative: relative}, nil
}

func (s *Store) resolveMissingTarget(input string) (resolvedPath, error) {
	if len(input) > maxPathLength || input == "" || strings.ContainsRune(input, '\x00') || strings.Contains(input, "\\") {
		return resolvedPath{}, fmt.Errorf("Đường dẫn không hợp lệ.")
	}
	if filepath.IsAbs(filepath.FromSlash(input)) || strings.HasPrefix(input, "/") || hasWindowsDrive(input) {
		return resolvedPath{}, fmt.Errorf("Chỉ được dùng đường dẫn trong Samba Workspace.")
	}
	components := make([]string, 0, 8)
	for _, component := range strings.Split(input, "/") {
		if component == "" {
			continue
		}
		if !validPathName(component) || component == storageName || component == chatStorageName {
			return resolvedPath{}, fmt.Errorf("Đường dẫn chứa tên không hợp lệ hoặc vùng hệ thống.")
		}
		components = append(components, component)
	}
	if len(components) == 0 {
		return resolvedPath{}, fmt.Errorf("Không thể thao tác thư mục gốc.")
	}
	parentRelative := filepath.ToSlash(filepath.Join(components[:len(components)-1]...))
	parent, err := s.root.MkdirAllNoSymlinks(parentRelative, 0o755)
	if errors.Is(err, filesystem.ErrOutsideRoot) {
		return resolvedPath{}, fmt.Errorf("Không hỗ trợ symbolic link.")
	}
	if err != nil {
		return resolvedPath{}, err
	}
	relative := filepath.ToSlash(filepath.Join(components...))
	return resolvedPath{Absolute: filepath.Join(parent, components[len(components)-1]), Relative: relative}, nil
}

func validPathName(name string) bool {
	if name == "" || len(name) > 255 || name == "." || name == ".." || strings.ContainsAny(name, "/\\\x00") {
		return false
	}
	for _, character := range name {
		if character < 32 || character == 127 {
			return false
		}
	}
	return true
}

func hasWindowsDrive(value string) bool {
	return len(value) >= 2 && value[1] == ':' &&
		((value[0] >= 'a' && value[0] <= 'z') || (value[0] >= 'A' && value[0] <= 'Z'))
}

func identityForInfo(info os.FileInfo) (string, error) {
	metadata, ok := info.Sys().(*syscall.Stat_t)
	if !ok {
		return "", fmt.Errorf("unsupported file metadata")
	}
	return fmt.Sprintf("%d:%d", uint64(metadata.Dev), metadata.Ino), nil
}

func identityForPath(path string) (string, os.FileInfo, error) {
	info, err := os.Lstat(path)
	if err != nil {
		return "", nil, err
	}
	if info.Mode()&os.ModeSymlink != 0 || (!info.Mode().IsRegular() && !info.IsDir()) {
		return "", nil, fmt.Errorf("path is not a regular file or directory")
	}
	identity, err := identityForInfo(info)
	return identity, info, err
}

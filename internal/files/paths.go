package files

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"syscall"
	"time"

	"github.com/qunv/server-manager/remotee/internal/platform/filesystem"
	"github.com/qunv/server-manager/remotee/internal/platform/httpx"
)

const (
	maxManagedPathLength = 1024
	reservedChatStorage  = ".server-manager-chat"
	reservedDriveStorage = ".private-drive"
)

type resolvedPath struct {
	Absolute string
	Relative string
}

type listedFile struct {
	Name       string `json:"name"`
	Path       string `json:"path"`
	Directory  bool   `json:"directory"`
	Size       uint64 `json:"size"`
	ModifiedAt string `json:"modifiedAt"`
}

func resolveManagedPath(volume managedVolume, input string, allowRoot bool) (resolvedPath, error) {
	if len(input) > maxManagedPathLength || strings.ContainsRune(input, '\x00') || strings.Contains(input, "\\") {
		return resolvedPath{}, httpx.BadRequest("Đường dẫn không hợp lệ.")
	}
	clean, err := filesystem.CleanRelative(input)
	if err != nil {
		return resolvedPath{}, httpx.BadRequest("Chỉ được sử dụng đường dẫn nằm trong thư mục share.")
	}
	if clean == "" {
		if !allowRoot {
			return resolvedPath{}, httpx.BadRequest("Không thể thao tác trên thư mục gốc.")
		}
		return resolvedPath{Absolute: volume.RootPath}, nil
	}
	parts := strings.Split(filepath.ToSlash(clean), "/")
	for index, part := range parts {
		if !validFileName(part) || (index == 0 && (part == reservedChatStorage || part == reservedDriveStorage)) {
			return resolvedPath{}, httpx.BadRequest("Đường dẫn có tên tệp hoặc thư mục không hợp lệ.")
		}
	}
	if _, err := volume.Root.Stat(clean); errors.Is(err, os.ErrNotExist) {
		return resolvedPath{}, httpx.BadRequest("Không tìm thấy tệp hoặc thư mục.")
	} else if errors.Is(err, filesystem.ErrOutsideRoot) {
		return resolvedPath{}, httpx.BadRequest("Không hỗ trợ thao tác qua symbolic link.")
	} else if err != nil {
		return resolvedPath{}, httpx.BadRequest("Không thể đọc đường dẫn trong share Samba.")
	}
	return resolvedPath{Absolute: filepath.Join(volume.RootPath, clean), Relative: filepath.ToSlash(clean)}, nil
}

func resolveDirectory(volume managedVolume, input string) (resolvedPath, error) {
	path, err := resolveManagedPath(volume, input, true)
	if err != nil {
		return resolvedPath{}, err
	}
	info, err := volume.Root.Stat(path.Relative)
	if err != nil || !info.IsDir() {
		return resolvedPath{}, httpx.BadRequest("Đường dẫn đã chọn không phải thư mục.")
	}
	return path, nil
}

func validFileName(name string) bool {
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

func listDirectory(directory resolvedPath) ([]listedFile, error) {
	entries, err := os.ReadDir(directory.Absolute)
	if err != nil {
		return nil, httpx.ServiceUnavailable("Không thể đọc nội dung thư mục trong share Samba.", err)
	}
	items := make([]listedFile, 0, len(entries))
	for _, entry := range entries {
		name := entry.Name()
		if !validFileName(name) || name == reservedChatStorage || name == reservedDriveStorage {
			continue
		}
		info, err := os.Lstat(filepath.Join(directory.Absolute, name))
		if err != nil || info.Mode()&os.ModeSymlink != 0 || (!info.IsDir() && !info.Mode().IsRegular()) {
			continue
		}
		size := uint64(0)
		if info.Mode().IsRegular() && info.Size() > 0 {
			size = uint64(info.Size())
		}
		relative := filepath.ToSlash(filepath.Join(directory.Relative, name))
		items = append(items, listedFile{
			Name: name, Path: relative, Directory: info.IsDir(), Size: size,
			ModifiedAt: isoTimestamp(info.ModTime()),
		})
	}
	sort.Slice(items, func(i, j int) bool {
		if items[i].Directory != items[j].Directory {
			return items[i].Directory
		}
		return strings.ToLower(items[i].Name) < strings.ToLower(items[j].Name)
	})
	return items, nil
}

func isoTimestamp(value time.Time) string {
	return value.UTC().Format("2006-01-02T15:04:05Z")
}

func fileIdentity(path string) (string, error) {
	info, err := os.Stat(path)
	if err != nil {
		return "", err
	}
	metadata, ok := info.Sys().(*syscall.Stat_t)
	if !ok {
		return "", fmt.Errorf("unsupported file metadata")
	}
	return fmt.Sprintf("%d:%d", uint64(metadata.Dev), metadata.Ino), nil
}

type directoryStats struct {
	TotalBytes     uint64
	FileCount      uint64
	DirectoryCount uint64
	Complete       bool
}

func calculateDirectoryStats(ctx context.Context, root string) directoryStats {
	stats := directoryStats{Complete: true}
	err := filepath.WalkDir(root, func(path string, entry os.DirEntry, err error) error {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if err != nil {
			stats.Complete = false
			return nil
		}
		if path == root {
			return nil
		}
		info, err := entry.Info()
		if err != nil {
			stats.Complete = false
			return nil
		}
		if info.Mode()&os.ModeSymlink != 0 {
			if entry.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		if entry.IsDir() {
			stats.DirectoryCount++
			return nil
		}
		if info.Mode().IsRegular() {
			stats.FileCount++
			if info.Size() >= 0 {
				stats.TotalBytes += uint64(info.Size())
			} else {
				stats.Complete = false
			}
		}
		return nil
	})
	if err != nil {
		stats.Complete = false
	}
	return stats
}

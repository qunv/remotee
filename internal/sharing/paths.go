package sharing

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/qunv/server-manager/remotee/internal/platform/filesystem"
	"github.com/qunv/server-manager/remotee/internal/platform/httpx"
	"github.com/qunv/server-manager/remotee/internal/privatedrive"
)

const (
	maxSharePathLength = 1024
	privateStorageName = ".private-drive"
	chatStorageName    = ".server-manager-chat"
)

type directoryItem struct {
	Name      string
	Relative  string
	Directory bool
	Size      int64
	Modified  time.Time
	Href      string
}

func resolveShareTarget(drive *privatedrive.Store, share Share) (privatedrive.Target, os.FileInfo, error) {
	target, err := drive.ResolvePath(share.RelativePath, false)
	if err != nil {
		return privatedrive.Target{}, nil, httpx.NotFound("Nội dung được chia sẻ không còn tồn tại.")
	}
	identity, err := privatedrive.IdentityForPath(target.Absolute)
	if err != nil || identity != share.FileIdentity {
		return privatedrive.Target{}, nil, httpx.NotFound("Nội dung được chia sẻ không còn tồn tại.")
	}
	info, err := os.Lstat(target.Absolute)
	if err != nil || info.Mode()&os.ModeSymlink != 0 || (!info.Mode().IsRegular() && !info.IsDir()) {
		return privatedrive.Target{}, nil, httpx.NotFound("Nội dung được chia sẻ không còn tồn tại.")
	}
	return target, info, nil
}

func resolveSharedChild(root privatedrive.Target, input string, allowRoot bool) (privatedrive.Target, error) {
	if len(input) > maxSharePathLength || strings.ContainsRune(input, '\x00') || strings.Contains(input, "\\") {
		return privatedrive.Target{}, httpx.NotFound("Không tìm thấy nội dung được chia sẻ.")
	}
	clean, err := filesystem.CleanRelative(input)
	if err != nil {
		return privatedrive.Target{}, httpx.NotFound("Không tìm thấy nội dung được chia sẻ.")
	}
	if clean == "" && !allowRoot {
		return privatedrive.Target{}, httpx.NotFound("Không tìm thấy tệp được chia sẻ.")
	}
	for _, component := range strings.Split(filepath.ToSlash(clean), "/") {
		if component == "" {
			continue
		}
		if !validUploadName(component) || component == privateStorageName || component == chatStorageName {
			return privatedrive.Target{}, httpx.NotFound("Không tìm thấy nội dung được chia sẻ.")
		}
	}
	childRoot, err := filesystem.OpenRoot(root.Absolute)
	if err != nil {
		return privatedrive.Target{}, httpx.ServiceUnavailable("Không thể chuẩn bị thư mục được chia sẻ.", err)
	}
	absolute, err := childRoot.ResolveNoSymlinks(clean)
	if errors.Is(err, os.ErrNotExist) || errors.Is(err, filesystem.ErrOutsideRoot) {
		return privatedrive.Target{}, httpx.NotFound("Không tìm thấy nội dung được chia sẻ.")
	}
	if err != nil {
		return privatedrive.Target{}, httpx.ServiceUnavailable("Không thể đọc nội dung được chia sẻ.", err)
	}
	return privatedrive.Target{Absolute: absolute, Relative: filepath.ToSlash(clean)}, nil
}

func listSharedDirectory(root privatedrive.Target, directory privatedrive.Target, token string) ([]directoryItem, error) {
	entries, err := os.ReadDir(directory.Absolute)
	if err != nil {
		return nil, httpx.ServiceUnavailable("Không thể đọc thư mục được chia sẻ.", err)
	}
	items := make([]directoryItem, 0, len(entries))
	for _, entry := range entries {
		name := entry.Name()
		if !validUploadName(name) || name == privateStorageName || name == chatStorageName {
			continue
		}
		absolute := filepath.Join(directory.Absolute, name)
		info, err := os.Lstat(absolute)
		if err != nil || info.Mode()&os.ModeSymlink != 0 || (!info.IsDir() && !info.Mode().IsRegular()) {
			continue
		}
		relativeFromRoot, err := filepath.Rel(root.Absolute, absolute)
		if err != nil || relativeFromRoot == ".." || strings.HasPrefix(relativeFromRoot, ".."+string(filepath.Separator)) {
			continue
		}
		relative := filepath.ToSlash(relativeFromRoot)
		href := "/share/" + token + "/download?path=" + queryEscape(relative)
		if info.IsDir() {
			href = "/share/" + token + "?path=" + queryEscape(relative)
		}
		items = append(items, directoryItem{
			Name: name, Relative: relative, Directory: info.IsDir(), Size: info.Size(), Modified: info.ModTime(), Href: href,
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

func validUploadName(name string) bool {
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

func safeDownloadName(name string) string {
	name = strings.Map(func(character rune) rune {
		if character < 32 || character == 127 || character == '"' || character == '\\' {
			return '_'
		}
		return character
	}, name)
	if name == "" {
		return "download"
	}
	return name
}

func uniqueUploadTarget(directory, originalName string, reserved map[string]struct{}, uuid func() (string, error)) (string, error) {
	candidate := originalName
	for attempt := 0; attempt < 100; attempt++ {
		key := strings.ToLower(candidate)
		_, batchExists := reserved[key]
		_, statErr := os.Lstat(filepath.Join(directory, candidate))
		if !batchExists && errors.Is(statErr, os.ErrNotExist) {
			reserved[key] = struct{}{}
			return filepath.Join(directory, candidate), nil
		}
		if statErr != nil && !errors.Is(statErr, os.ErrNotExist) {
			return "", statErr
		}
		id, err := uuid()
		if err != nil {
			return "", err
		}
		extension := filepath.Ext(originalName)
		stem := strings.TrimSuffix(originalName, extension)
		candidate = fmt.Sprintf("%s - %s%s", stem, strings.ReplaceAll(id[:8], "-", ""), extension)
	}
	return "", fmt.Errorf("cannot allocate unique upload name")
}

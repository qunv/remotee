package privatedrive

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"github.com/qunv/server-manager/remotee/internal/platform/filesystem"
)

func (s *Store) ListVersions(ctx context.Context, target resolvedPath) ([]Version, error) {
	identity, _, err := identityForPath(target.Absolute)
	if err != nil {
		return nil, err
	}
	items := []Version{}
	if err := s.WithState(ctx, false, func(state *State) error {
		versions := versionsForPath(state, identity, target.Relative)
		items = make([]Version, 0, len(versions))
		for index := len(versions) - 1; index >= 0; index-- {
			items = append(items, versions[index])
		}
		return nil
	}); err != nil {
		return nil, err
	}
	return items, nil
}

func (s *Store) CreateVersion(ctx context.Context, actor Actor, target resolvedPath, reason string) (Version, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	storage, err := s.ensureStorage()
	if err != nil {
		return Version{}, err
	}
	lock, err := acquireFileLock(ctx, filepath.Join(storage, "state.lock"))
	if err != nil {
		return Version{}, err
	}
	defer lock.Close()

	info, err := os.Lstat(target.Absolute)
	if err != nil {
		return Version{}, err
	}
	if info.Mode()&os.ModeSymlink != 0 || !info.Mode().IsRegular() {
		return Version{}, fmt.Errorf("Chỉ hỗ trợ phiên bản cho tệp thông thường.")
	}
	identity, err := identityForInfo(info)
	if err != nil {
		return Version{}, err
	}
	statePath := filepath.Join(storage, "state.json")
	state, err := readState(statePath)
	if err != nil {
		return Version{}, err
	}
	request := VersionedWriteRequest{
		AbsolutePath: target.Absolute, RelativePath: target.Relative,
		Reason: reason, Actor: actor,
	}
	version, snapshotPath, err := s.createSnapshot(identity, request, info)
	if err != nil {
		return Version{}, err
	}
	cleanup := true
	defer func() {
		if cleanup {
			_ = os.Remove(snapshotPath)
		}
	}()
	migratePathIdentities(&state, identity, target.Relative)
	state.Versions[identity] = append(state.Versions[identity], version)
	if err := appendDomainEvent(&state, actor, "files.version.create", identity, target.Relative, map[string]any{
		"versionId": version.ID,
		"reason":    reason,
	}); err != nil {
		return Version{}, err
	}
	if err := writeState(statePath, state); err != nil {
		return Version{}, err
	}
	cleanup = false
	return version, nil
}

func (s *Store) VersionPath(ctx context.Context, target resolvedPath, versionID string) (string, error) {
	identity, _, err := identityForPath(target.Absolute)
	if err != nil {
		return "", err
	}
	var storagePath string
	if err := s.WithState(ctx, false, func(state *State) error {
		for _, version := range versionsForPath(state, identity, target.Relative) {
			if version.ID == versionID {
				storagePath = version.StoragePath
				return nil
			}
		}
		return os.ErrNotExist
	}); err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return "", fmt.Errorf("Không tìm thấy phiên bản.")
		}
		return "", err
	}
	clean, err := filesystem.CleanRelative(storagePath)
	if err != nil || !strings.HasPrefix(filepath.ToSlash(clean), storageName+"/versions/") {
		return "", fmt.Errorf("Dữ liệu phiên bản không hợp lệ.")
	}
	path, err := s.root.ResolveNoSymlinks(clean)
	if err != nil {
		return "", fmt.Errorf("Dữ liệu phiên bản không còn tồn tại.")
	}
	info, err := os.Lstat(path)
	if err != nil || info.Mode()&os.ModeSymlink != 0 || !info.Mode().IsRegular() {
		return "", fmt.Errorf("Dữ liệu phiên bản không còn tồn tại.")
	}
	return path, nil
}

func (s *Store) RestoreVersion(ctx context.Context, actor Actor, target resolvedPath, versionID string) (map[string]any, error) {
	stored, err := s.VersionPath(ctx, target, versionID)
	if err != nil {
		return nil, err
	}
	if _, err := s.CreateVersion(ctx, actor, target, "before-restore"); err != nil {
		return nil, err
	}
	info, err := os.Lstat(target.Absolute)
	if err != nil {
		return nil, err
	}
	input, err := os.Open(stored)
	if err != nil {
		return nil, err
	}
	defer input.Close()
	if err := filesystem.AtomicWrite(target.Absolute, info.Mode().Perm(), 0, input); err != nil {
		return nil, err
	}
	details := map[string]any{"versionId": versionID}
	if err := s.RecordActivity(ctx, actor, target.Absolute, target.Relative, "files.version.restore", details); err != nil {
		return nil, err
	}
	return map[string]any{"versionId": versionID, "path": target.Relative}, nil
}

func Checksum(ctx context.Context, path string) (string, error) {
	info, err := os.Lstat(path)
	if err != nil {
		return "", err
	}
	if info.Mode()&os.ModeSymlink != 0 || !info.Mode().IsRegular() {
		return "", fmt.Errorf("Checksum chỉ hỗ trợ tệp thông thường.")
	}
	file, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer file.Close()
	hash := sha256.New()
	buffer := make([]byte, 1024*1024)
	for {
		if err := ctx.Err(); err != nil {
			return "", err
		}
		count, readErr := file.Read(buffer)
		if count > 0 {
			_, _ = hash.Write(buffer[:count])
		}
		if errors.Is(readErr, io.EOF) {
			break
		}
		if readErr != nil {
			return "", readErr
		}
	}
	return hex.EncodeToString(hash.Sum(nil)), nil
}

type DuplicateItem struct {
	Name string `json:"name"`
	Path string `json:"path"`
}

type DuplicateGroup struct {
	Checksum    string          `json:"checksum"`
	Size        uint64          `json:"size"`
	WastedBytes uint64          `json:"wastedBytes"`
	Items       []DuplicateItem `json:"items"`
}

func versionsForPath(state *State, identity, relativePath string) []Version {
	fallback := make([]Version, 0)
	for key, versions := range state.Versions {
		if key == identity {
			continue
		}
		for _, version := range versions {
			if relativePath != "" && version.OriginalPath == relativePath {
				fallback = append(fallback, version)
			}
		}
	}
	sort.SliceStable(fallback, func(i, j int) bool {
		if fallback[i].CreatedAt == fallback[j].CreatedAt {
			return fallback[i].ID < fallback[j].ID
		}
		return fallback[i].CreatedAt < fallback[j].CreatedAt
	})
	return mergeVersions(fallback, state.Versions[identity])
}

func mergeVersions(current, additional []Version) []Version {
	items := append(append([]Version(nil), current...), additional...)
	seen := map[string]struct{}{}
	output := make([]Version, 0, len(items))
	for _, version := range items {
		if version.ID == "" {
			continue
		}
		if _, exists := seen[version.ID]; exists {
			continue
		}
		seen[version.ID] = struct{}{}
		output = append(output, version)
	}
	return output
}

func migratePathIdentities(state *State, newIdentity, relativePath string) {
	oldIdentities := map[string]struct{}{}
	for identity, versions := range state.Versions {
		if identity == newIdentity {
			continue
		}
		for _, version := range versions {
			if version.OriginalPath == relativePath {
				oldIdentities[identity] = struct{}{}
				break
			}
		}
	}
	for _, entries := range state.Recent {
		for _, raw := range entries {
			var item struct {
				Identity string `json:"identity"`
				Path     string `json:"path"`
			}
			if json.Unmarshal(raw, &item) == nil && item.Path == relativePath && item.Identity != "" && item.Identity != newIdentity {
				oldIdentities[item.Identity] = struct{}{}
			}
		}
	}
	for oldIdentity := range oldIdentities {
		state.MigrateIdentity(oldIdentity, newIdentity, relativePath)
	}
}

func (s *Store) Duplicates(ctx context.Context, maxFiles int) ([]DuplicateGroup, error) {
	if maxFiles <= 0 {
		maxFiles = 50000
	}
	bySize := map[int64][]string{}
	count := 0
	err := filepath.WalkDir(s.root.Path(), func(path string, entry os.DirEntry, walkErr error) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		if walkErr != nil {
			return nil
		}
		if path == s.root.Path() {
			return nil
		}
		name := entry.Name()
		if name == storageName || name == chatStorageName {
			if entry.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		info, err := entry.Info()
		if err != nil {
			return nil
		}
		if info.Mode()&os.ModeSymlink != 0 {
			if entry.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		if !info.Mode().IsRegular() || count >= maxFiles {
			return nil
		}
		count++
		if info.Size() > 0 {
			bySize[info.Size()] = append(bySize[info.Size()], path)
		}
		return nil
	})
	if err != nil {
		return nil, err
	}

	sizes := make([]int64, 0, len(bySize))
	for size, paths := range bySize {
		if len(paths) > 1 {
			sizes = append(sizes, size)
		}
	}
	sort.Slice(sizes, func(i, j int) bool { return sizes[i] < sizes[j] })
	groups := []DuplicateGroup{}
	for _, size := range sizes {
		byChecksum := map[string][]string{}
		for _, path := range bySize[size] {
			checksum, checksumErr := Checksum(ctx, path)
			if checksumErr == nil {
				byChecksum[checksum] = append(byChecksum[checksum], path)
			}
		}
		checksums := make([]string, 0, len(byChecksum))
		for checksum, paths := range byChecksum {
			if len(paths) > 1 {
				checksums = append(checksums, checksum)
			}
		}
		sort.Strings(checksums)
		for _, checksum := range checksums {
			paths := byChecksum[checksum]
			items := make([]DuplicateItem, 0, len(paths))
			for _, path := range paths {
				relative, relErr := filepath.Rel(s.root.Path(), path)
				if relErr != nil {
					continue
				}
				items = append(items, DuplicateItem{Name: filepath.Base(path), Path: filepath.ToSlash(relative)})
			}
			groups = append(groups, DuplicateGroup{
				Checksum: checksum, Size: uint64(size),
				WastedBytes: uint64(size) * uint64(len(items)-1), Items: items,
			})
		}
	}
	return groups, nil
}

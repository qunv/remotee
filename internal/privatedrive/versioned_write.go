package privatedrive

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"syscall"

	cryptox "github.com/qunv/server-manager/remotee/internal/platform/crypto"
	"github.com/qunv/server-manager/remotee/internal/platform/filesystem"
)

const libstdcxxFileClockOffsetNanos int64 = 6437664000000000000

var ErrRevisionConflict = errors.New("file revision conflict")

type VersionedWriteRequest struct {
	AbsolutePath     string
	RelativePath     string
	ExpectedRevision string
	Content          []byte
	Reason           string
	Actor            Actor
	MaximumBytes     int64
}

type VersionedWriteResult struct {
	Revision   string
	Size       int64
	ModifiedAt string
	Version    Version
}

func (s *Store) VersionedWrite(ctx context.Context, request VersionedWriteRequest) (VersionedWriteResult, error) {
	if request.AbsolutePath == "" || request.RelativePath == "" || request.ExpectedRevision == "" {
		return VersionedWriteResult{}, fmt.Errorf("invalid versioned write request")
	}
	if request.MaximumBytes > 0 && int64(len(request.Content)) > request.MaximumBytes {
		return VersionedWriteResult{}, filesystem.ErrTooLarge
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	storage, err := s.ensureStorage()
	if err != nil {
		return VersionedWriteResult{}, err
	}
	lock, err := acquireFileLock(ctx, filepath.Join(storage, "state.lock"))
	if err != nil {
		return VersionedWriteResult{}, err
	}
	defer lock.Close()

	info, err := os.Lstat(request.AbsolutePath)
	if err != nil {
		return VersionedWriteResult{}, err
	}
	if info.Mode()&os.ModeSymlink != 0 || !info.Mode().IsRegular() {
		return VersionedWriteResult{}, fmt.Errorf("source is not a regular file")
	}
	identity, revision, err := fileIdentityAndRevision(request.AbsolutePath, info)
	if err != nil {
		return VersionedWriteResult{}, err
	}
	if revision != request.ExpectedRevision {
		return VersionedWriteResult{}, ErrRevisionConflict
	}

	statePath := filepath.Join(storage, "state.json")
	state, err := readState(statePath)
	if err != nil {
		return VersionedWriteResult{}, err
	}
	version, snapshotPath, err := s.createSnapshot(identity, request, info)
	if err != nil {
		return VersionedWriteResult{}, err
	}
	cleanupSnapshot := true
	defer func() {
		if cleanupSnapshot {
			_ = os.Remove(snapshotPath)
		}
	}()

	migratePathIdentities(&state, identity, request.RelativePath)
	state.Versions[identity] = append(state.Versions[identity], version)
	eventID, err := cryptox.UUIDString()
	if err != nil {
		return VersionedWriteResult{}, err
	}
	state.AppendEvent(Event{
		ID: eventID, Identity: identity, Path: request.RelativePath, Action: "files.version.create",
		ActorID: request.Actor.ID, Actor: request.Actor.DisplayName, Username: request.Actor.Username,
		Details: map[string]any{"versionId": version.ID, "reason": request.Reason}, At: NowISO(),
	})
	if err := writeState(statePath, state); err != nil {
		return VersionedWriteResult{}, err
	}
	cleanupSnapshot = false

	if err := filesystem.AtomicWrite(request.AbsolutePath, info.Mode().Perm(), request.MaximumBytes, bytes.NewReader(request.Content)); err != nil {
		return VersionedWriteResult{}, err
	}
	updatedInfo, err := os.Stat(request.AbsolutePath)
	if err != nil {
		return VersionedWriteResult{}, err
	}
	updatedIdentity, updatedRevision, err := fileIdentityAndRevision(request.AbsolutePath, updatedInfo)
	if err != nil {
		return VersionedWriteResult{}, err
	}
	if updatedIdentity != identity {
		state.MigrateIdentity(identity, updatedIdentity, request.RelativePath)
		if err := writeState(statePath, state); err != nil {
			return VersionedWriteResult{}, err
		}
	}
	return VersionedWriteResult{
		Revision: updatedRevision, Size: updatedInfo.Size(), ModifiedAt: updatedInfo.ModTime().UTC().Format("2006-01-02T15:04:05Z"), Version: version,
	}, nil
}

func (s *Store) RecordActivity(ctx context.Context, actor Actor, absolutePath, relativePath, action string, details map[string]any) error {
	info, err := os.Lstat(absolutePath)
	if err != nil {
		return err
	}
	if info.Mode()&os.ModeSymlink != 0 || (!info.Mode().IsRegular() && !info.IsDir()) {
		return fmt.Errorf("activity target is not a regular file or directory")
	}
	identity, _, err := fileIdentityAndRevision(absolutePath, info)
	if err != nil {
		return err
	}
	return s.WithState(ctx, true, func(state *State) error {
		migratePathIdentities(state, identity, relativePath)
		if err := state.PrependRecent(actor.ID, identity, relativePath, filepath.Base(absolutePath), action, info.IsDir()); err != nil {
			return err
		}
		eventID, err := cryptox.UUIDString()
		if err != nil {
			return err
		}
		state.AppendEvent(Event{
			ID: eventID, Identity: identity, Path: relativePath, Action: action,
			ActorID: actor.ID, Actor: actor.DisplayName, Username: actor.Username,
			Details: details, At: NowISO(),
		})
		return nil
	})
}

func (s *Store) createSnapshot(identity string, request VersionedWriteRequest, info os.FileInfo) (Version, string, error) {
	directoryRelative := filepath.ToSlash(filepath.Join(storageName, "versions", safeComponent(identity)))
	directory, err := s.root.MkdirAllNoSymlinks(directoryRelative, 0o700)
	if err != nil {
		return Version{}, "", err
	}
	versionID, err := cryptox.UUIDString()
	if err != nil {
		return Version{}, "", err
	}
	extension := filepath.Ext(request.AbsolutePath)
	storedName := versionID + extension
	destination := filepath.Join(directory, storedName)
	checksum, err := copyAndChecksum(request.AbsolutePath, destination, info.Mode().Perm())
	if err != nil {
		return Version{}, "", err
	}
	size := uint64(0)
	if info.Size() > 0 {
		size = uint64(info.Size())
	}
	version := Version{
		ID: versionID, Identity: identity, OriginalPath: request.RelativePath,
		StoragePath: filepath.ToSlash(filepath.Join(directoryRelative, storedName)),
		Name:        filepath.Base(request.AbsolutePath), Size: size, Checksum: checksum,
		Reason: request.Reason, CreatedBy: request.Actor.ID, CreatedByName: request.Actor.DisplayName, CreatedAt: NowISO(),
	}
	return version, destination, nil
}

func copyAndChecksum(source, destination string, permissions os.FileMode) (string, error) {
	input, err := os.Open(source)
	if err != nil {
		return "", err
	}
	defer input.Close()
	temporary, err := os.CreateTemp(filepath.Dir(destination), ".version-*.tmp")
	if err != nil {
		return "", err
	}
	temporaryPath := temporary.Name()
	defer os.Remove(temporaryPath)
	if err := temporary.Chmod(permissions); err != nil {
		_ = temporary.Close()
		return "", err
	}
	hash := sha256.New()
	if _, err := io.Copy(io.MultiWriter(temporary, hash), input); err != nil {
		_ = temporary.Close()
		return "", err
	}
	if err := temporary.Sync(); err != nil {
		_ = temporary.Close()
		return "", err
	}
	if err := temporary.Close(); err != nil {
		return "", err
	}
	if err := os.Rename(temporaryPath, destination); err != nil {
		return "", err
	}
	return hex.EncodeToString(hash.Sum(nil)), nil
}

func fileIdentityAndRevision(path string, info os.FileInfo) (string, string, error) {
	metadata, ok := info.Sys().(*syscall.Stat_t)
	if !ok {
		return "", "", fmt.Errorf("unsupported file metadata")
	}
	identity := fmt.Sprintf("%d:%d", uint64(metadata.Dev), metadata.Ino)
	fileClockCount := info.ModTime().UnixNano() - libstdcxxFileClockOffsetNanos
	revision := fmt.Sprintf("%s:%d:%d", identity, info.Size(), fileClockCount)
	return identity, revision, nil
}

func safeComponent(value string) string {
	var output strings.Builder
	for _, character := range value {
		if (character >= 'a' && character <= 'z') || (character >= 'A' && character <= 'Z') ||
			(character >= '0' && character <= '9') || character == '.' || character == '-' {
			output.WriteRune(character)
		} else {
			output.WriteRune('_')
		}
	}
	if output.Len() == 0 {
		return "item"
	}
	return output.String()
}

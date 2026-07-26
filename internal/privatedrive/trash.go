package privatedrive

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	cryptox "github.com/qunv/server-manager/remotee/internal/platform/crypto"
	"github.com/qunv/server-manager/remotee/internal/platform/filesystem"
)

type trashRecord struct {
	ID           string `json:"id"`
	Identity     string `json:"identity"`
	Name         string `json:"name"`
	OriginalPath string `json:"originalPath"`
	StoredPath   string `json:"storedPath"`
	Directory    bool   `json:"directory"`
}

func (s *Store) MoveToTrash(ctx context.Context, actor Actor, absolutePath, relativePath string) (map[string]any, error) {
	identity, info, err := identityForPath(absolutePath)
	if err != nil {
		return nil, err
	}
	trashID, err := cryptox.UUIDString()
	if err != nil {
		return nil, err
	}
	name := filepath.Base(absolutePath)
	containerRelative := filepath.ToSlash(filepath.Join(storageName, "trash", trashID))
	container, err := s.root.MkdirAllNoSymlinks(containerRelative, 0o700)
	if err != nil {
		return nil, err
	}
	stored := filepath.Join(container, safeComponent(name))
	moved := false
	item := map[string]any{}
	err = s.WithState(ctx, true, func(state *State) error {
		if err := os.Rename(absolutePath, stored); err != nil {
			return fmt.Errorf("Không thể chuyển nội dung vào thùng rác: %w", err)
		}
		moved = true
		size := uint64(0)
		if info.Mode().IsRegular() && info.Size() > 0 {
			size = uint64(info.Size())
		}
		item = map[string]any{
			"id": trashID, "identity": identity, "name": name,
			"originalPath": relativePath,
			"storedPath":   filepath.ToSlash(filepath.Join(containerRelative, filepath.Base(stored))),
			"directory":    info.IsDir(), "deletedBy": actor.ID, "deletedByName": actor.DisplayName,
			"deletedAt": NowISO(), "size": size,
		}
		raw, err := json.Marshal(item)
		if err != nil {
			return err
		}
		state.Trash = append(state.Trash, raw)
		return appendDomainEvent(state, actor, "files.trash", identity, relativePath, map[string]any{"trashId": trashID})
	})
	if err != nil {
		if moved {
			_ = os.Rename(stored, absolutePath)
		}
		_ = os.RemoveAll(container)
		return nil, err
	}
	return item, nil
}

func (s *Store) ListTrash(ctx context.Context) ([]map[string]any, error) {
	items := []map[string]any{}
	if err := s.WithState(ctx, false, func(state *State) error {
		items = make([]map[string]any, 0, len(state.Trash))
		for index := len(state.Trash) - 1; index >= 0; index-- {
			var item map[string]any
			if json.Unmarshal(state.Trash[index], &item) == nil {
				items = append(items, item)
			}
		}
		return nil
	}); err != nil {
		return nil, err
	}
	return items, nil
}

func (s *Store) RestoreTrash(ctx context.Context, actor Actor, id string, destination *resolvedPath) (map[string]any, error) {
	var movedFrom, movedTo, container string
	var restored map[string]any
	err := s.WithState(ctx, true, func(state *State) error {
		found := -1
		var record trashRecord
		var originalRaw json.RawMessage
		for index, raw := range state.Trash {
			if json.Unmarshal(raw, &record) == nil && record.ID == id {
				found = index
				originalRaw = append(json.RawMessage(nil), raw...)
				break
			}
		}
		if found < 0 {
			return fmt.Errorf("Không tìm thấy nội dung trong thùng rác.")
		}
		if !validPathName(record.Name) {
			return fmt.Errorf("Metadata thùng rác không hợp lệ.")
		}
		stored, err := s.trashStoredPath(record, true)
		if err != nil {
			return err
		}
		if info, statErr := os.Lstat(stored); statErr != nil || info.Mode()&os.ModeSymlink != 0 {
			return fmt.Errorf("Dữ liệu trong thùng rác không còn tồn tại.")
		}

		var target resolvedPath
		if destination != nil {
			target = resolvedPath{
				Absolute: filepath.Join(destination.Absolute, record.Name),
				Relative: filepath.ToSlash(filepath.Join(destination.Relative, record.Name)),
			}
		} else {
			target, err = s.resolveMissingTarget(record.OriginalPath)
			if err != nil {
				return err
			}
		}
		if _, statErr := os.Lstat(target.Absolute); !errors.Is(statErr, os.ErrNotExist) {
			if statErr == nil {
				return fmt.Errorf("Vị trí khôi phục đã có nội dung cùng tên.")
			}
			return statErr
		}
		if err := os.MkdirAll(filepath.Dir(target.Absolute), 0o755); err != nil {
			return fmt.Errorf("Không thể tạo thư mục khôi phục: %w", err)
		}
		if err := os.Rename(stored, target.Absolute); err != nil {
			return fmt.Errorf("Không thể khôi phục nội dung: %w", err)
		}
		movedFrom, movedTo, container = stored, target.Absolute, filepath.Dir(stored)

		next := make([]json.RawMessage, 0, len(state.Trash)-1)
		for index, raw := range state.Trash {
			if index != found {
				next = append(next, raw)
			}
		}
		state.Trash = next
		if err := state.PrependRecent(actor.ID, record.Identity, target.Relative, record.Name, "files.restore", record.Directory); err != nil {
			return err
		}
		if err := appendDomainEvent(state, actor, "files.restore", record.Identity, target.Relative, map[string]any{
			"trashId":      id,
			"restoredPath": target.Relative,
		}); err != nil {
			return err
		}
		if err := json.Unmarshal(originalRaw, &restored); err != nil {
			return err
		}
		restored["restoredPath"] = target.Relative
		return nil
	})
	if err != nil {
		if movedTo != "" {
			_ = os.MkdirAll(filepath.Dir(movedFrom), 0o700)
			_ = os.Rename(movedTo, movedFrom)
		}
		return nil, err
	}
	if container != "" {
		_ = os.RemoveAll(container)
	}
	return restored, nil
}

type stagedTrashMove struct {
	original string
	staged   string
}

func (s *Store) PurgeTrash(ctx context.Context, actor Actor, id *string) error {
	moves := []stagedTrashMove{}
	err := s.WithState(ctx, true, func(state *State) error {
		next := make([]json.RawMessage, 0, len(state.Trash))
		removed := false
		for _, raw := range state.Trash {
			var record trashRecord
			if json.Unmarshal(raw, &record) != nil || (id != nil && record.ID != *id) {
				next = append(next, raw)
				continue
			}
			removed = true
			stored, pathErr := s.trashStoredPath(record, false)
			if pathErr != nil {
				return pathErr
			}
			container := filepath.Dir(stored)
			if _, statErr := os.Lstat(container); statErr == nil {
				stagingID, uuidErr := cryptox.UUIDString()
				if uuidErr != nil {
					return uuidErr
				}
				stagingRelative := filepath.ToSlash(filepath.Join(storageName, "staging", "purge-"+stagingID))
				staged, mkdirErr := s.root.MkdirAllNoSymlinks(filepath.Dir(stagingRelative), 0o700)
				if mkdirErr != nil {
					return mkdirErr
				}
				staged = filepath.Join(staged, filepath.Base(stagingRelative))
				if renameErr := os.Rename(container, staged); renameErr != nil {
					return renameErr
				}
				moves = append(moves, stagedTrashMove{original: container, staged: staged})
			} else if !errors.Is(statErr, os.ErrNotExist) {
				return statErr
			}
			if err := appendDomainEvent(state, actor, "files.purge", record.Identity, record.OriginalPath, map[string]any{"trashId": record.ID}); err != nil {
				return err
			}
		}
		if id != nil && !removed {
			return fmt.Errorf("Không tìm thấy nội dung trong thùng rác.")
		}
		state.Trash = next
		return nil
	})
	if err != nil {
		for index := len(moves) - 1; index >= 0; index-- {
			_ = os.MkdirAll(filepath.Dir(moves[index].original), 0o700)
			_ = os.Rename(moves[index].staged, moves[index].original)
		}
		return err
	}
	for _, move := range moves {
		_ = os.RemoveAll(move.staged)
	}
	return nil
}

func (s *Store) trashStoredPath(record trashRecord, mustExist bool) (string, error) {
	clean, err := filesystem.CleanRelative(record.StoredPath)
	if err != nil {
		return "", fmt.Errorf("Metadata thùng rác không hợp lệ.")
	}
	prefix := filepath.ToSlash(filepath.Join(storageName, "trash", record.ID)) + "/"
	if record.ID == "" || !strings.HasPrefix(filepath.ToSlash(clean), prefix) {
		return "", fmt.Errorf("Metadata thùng rác không hợp lệ.")
	}
	if !mustExist {
		return filepath.Join(s.root.Path(), filepath.FromSlash(filepath.ToSlash(clean))), nil
	}
	path, err := s.root.ResolveNoSymlinks(clean)
	if err != nil {
		return "", fmt.Errorf("Dữ liệu trong thùng rác không còn tồn tại.")
	}
	return path, nil
}

package files

import (
	"context"
	"errors"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"os"
	"path/filepath"
	"strings"

	"github.com/qunv/server-manager/remotee/internal/access"
	"github.com/qunv/server-manager/remotee/internal/platform/filesystem"
	"github.com/qunv/server-manager/remotee/internal/platform/httpx"
	"github.com/qunv/server-manager/remotee/internal/privatedrive"
)

type renameInput struct {
	Path *string `json:"path"`
	Name *string `json:"name"`
}

func (s *Service) rename(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireFileManager(r)
	if err != nil {
		return err
	}
	var input renameInput
	if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil || input.Path == nil || input.Name == nil ||
		*input.Path == "" || len(*input.Path) > maxManagedPathLength || !validMutationName(*input.Name) {
		return httpx.BadRequest("Tên hoặc đường dẫn tệp không hợp lệ.")
	}
	volume, source, _, err := s.mutationTarget(r, *input.Path)
	if err != nil {
		return err
	}
	destination := filepath.Join(filepath.Dir(source.Absolute), *input.Name)
	if exists, existsErr := pathExists(destination); existsErr != nil {
		return internalMutationError("Không thể kiểm tra tên đích.", existsErr)
	} else if exists {
		return httpx.Conflict("Tên này đã tồn tại trong thư mục.")
	}
	if err := os.Rename(source.Absolute, destination); err != nil {
		return internalMutationError("Không thể đổi tên tệp hoặc thư mục.", err)
	}
	target := filepath.ToSlash(filepath.Join(filepath.Dir(source.Relative), *input.Name))
	if filepath.Dir(source.Relative) == "." {
		target = *input.Name
	}
	details := map[string]any{"from": source.Relative, "to": target}
	s.writeAudit(r.Context(), principal.ID, "files.rename", target, details)
	s.recordDriveActivity(r.Context(), volume, principal, destination, target, "files.rename", details)
	s.requestIndex()
	return httpx.OK(w, map[string]any{"ok": true, "path": target})
}

type transferInput struct {
	Path            *string `json:"path"`
	DestinationPath *string `json:"destinationPath"`
}

func (s *Service) move(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireFileManager(r)
	if err != nil {
		return err
	}
	input, err := decodeTransferInput(r)
	if err != nil {
		return err
	}
	volume, source, info, err := s.mutationTarget(r, *input.Path)
	if err != nil {
		return err
	}
	destinationDirectory, err := resolveDirectory(volume, *input.DestinationPath)
	if err != nil {
		return err
	}
	if filepath.Clean(filepath.Dir(source.Absolute)) == filepath.Clean(destinationDirectory.Absolute) {
		return httpx.Conflict("Nội dung đã nằm trong thư mục đích.")
	}
	if info.IsDir() && sameOrDescendant(destinationDirectory.Absolute, source.Absolute) {
		return httpx.BadRequest("Không thể di chuyển thư mục vào chính nó hoặc thư mục con của nó.")
	}
	destination := filepath.Join(destinationDirectory.Absolute, filepath.Base(source.Absolute))
	if exists, existsErr := pathExists(destination); existsErr != nil {
		return internalMutationError("Không thể kiểm tra thư mục đích.", existsErr)
	} else if exists {
		return httpx.Conflict("Thư mục đích đã có nội dung cùng tên.")
	}
	if err := os.Rename(source.Absolute, destination); err != nil {
		return internalMutationError("Không thể di chuyển tệp hoặc thư mục.", err)
	}
	target := filepath.ToSlash(filepath.Join(destinationDirectory.Relative, filepath.Base(source.Absolute)))
	details := map[string]any{"from": source.Relative, "to": target}
	s.writeAudit(r.Context(), principal.ID, "files.move", target, details)
	s.recordDriveActivity(r.Context(), volume, principal, destination, target, "files.move", details)
	s.requestIndex()
	return httpx.OK(w, map[string]any{"ok": true, "path": target})
}

func (s *Service) copy(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireFileManager(r)
	if err != nil {
		return err
	}
	input, err := decodeTransferInput(r)
	if err != nil {
		return err
	}
	volume, source, info, err := s.mutationTarget(r, *input.Path)
	if err != nil {
		return err
	}
	destinationDirectory, err := resolveDirectory(volume, *input.DestinationPath)
	if err != nil {
		return err
	}
	if info.IsDir() && sameOrDescendant(destinationDirectory.Absolute, source.Absolute) {
		return httpx.BadRequest("Không thể sao chép thư mục vào chính nó hoặc thư mục con của nó.")
	}
	destination, err := availableCopyDestination(destinationDirectory.Absolute, filepath.Base(source.Absolute), info.IsDir())
	if err != nil {
		return err
	}
	if err := copyManagedPath(r.Context(), source.Absolute, destination, info); err != nil {
		_ = os.RemoveAll(destination)
		return internalMutationError("Không thể sao chép tệp hoặc thư mục.", err)
	}
	target := filepath.ToSlash(filepath.Join(destinationDirectory.Relative, filepath.Base(destination)))
	details := map[string]any{"from": source.Relative, "to": target}
	s.writeAudit(r.Context(), principal.ID, "files.copy", target, details)
	s.recordDriveActivity(r.Context(), volume, principal, destination, target, "files.copy", details)
	s.requestIndex()
	return httpx.JSON(w, http.StatusCreated, map[string]any{"ok": true, "path": target})
}

func (s *Service) delete(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireFileManager(r)
	if err != nil {
		return err
	}
	volume, target, _, err := s.mutationTarget(r, r.URL.Query().Get("path"))
	if err != nil {
		return err
	}
	details := map[string]any{"path": target.Relative}
	output := map[string]any{"ok": true}
	if volume.ID == "samba" {
		item, err := s.drive.MoveToTrash(r.Context(), privateActor(principal), target.Absolute, target.Relative)
		if err != nil {
			return internalMutationError("Không thể chuyển nội dung vào thùng rác.", err)
		}
		details["trashId"] = item["id"]
		output["trashed"] = true
		output["trashItem"] = item
	} else {
		if err := os.RemoveAll(target.Absolute); err != nil {
			return internalMutationError("Không thể xoá tệp hoặc thư mục.", err)
		}
		output["trashed"] = false
	}
	s.writeAudit(r.Context(), principal.ID, "files.delete", target.Relative, details)
	s.requestIndex()
	return httpx.OK(w, output)
}

type createDirectoryInput struct {
	Path *string `json:"path"`
	Name *string `json:"name"`
}

func (s *Service) createDirectory(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireFileManager(r)
	if err != nil {
		return err
	}
	var input createDirectoryInput
	if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil || input.Path == nil || input.Name == nil ||
		len(*input.Path) > maxManagedPathLength || !validMutationName(*input.Name) {
		return httpx.BadRequest("Tên thư mục không hợp lệ.")
	}
	volume, err := s.volumes.find(requestedVolumeID(r))
	if err != nil {
		return err
	}
	parent, err := resolveDirectory(volume, *input.Path)
	if err != nil {
		return err
	}
	target := filepath.Join(parent.Absolute, *input.Name)
	if err := os.Mkdir(target, 0o755); err != nil {
		if errors.Is(err, os.ErrExist) {
			return httpx.Conflict("Tên này đã tồn tại trong thư mục.")
		}
		return internalMutationError("Không thể tạo thư mục trên Samba.", err)
	}
	targetPath := filepath.ToSlash(filepath.Join(parent.Relative, *input.Name))
	details := map[string]any{"path": targetPath}
	s.writeAudit(r.Context(), principal.ID, "files.directory.create", targetPath, details)
	s.recordDriveActivity(r.Context(), volume, principal, target, targetPath, "files.directory.create", details)
	s.requestIndex()
	return httpx.JSON(w, http.StatusCreated, map[string]any{"ok": true, "path": targetPath})
}

func (s *Service) upload(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireFileManager(r)
	if err != nil {
		return err
	}
	bodyLimit := s.maxUploadBytes + (2 << 20)
	if bodyLimit < s.maxUploadBytes {
		bodyLimit = s.maxUploadBytes
	}
	r.Body = http.MaxBytesReader(w, r.Body, bodyLimit)
	reader, err := r.MultipartReader()
	if err != nil {
		return httpx.BadRequest("Dữ liệu upload không hợp lệ.")
	}
	spool, err := os.CreateTemp("", "remotee-upload-*.tmp")
	if err != nil {
		return internalMutationError("Không thể chuẩn bị upload tệp.", err)
	}
	spoolPath := spool.Name()
	defer os.Remove(spoolPath)
	defer spool.Close()

	var directoryPath, fileName string
	var pathSeen, fileSeen, overwrite bool
	var fileSize int64
	for {
		part, nextErr := reader.NextPart()
		if errors.Is(nextErr, io.EOF) {
			break
		}
		if nextErr != nil {
			return httpx.BadRequest("Dữ liệu upload không hợp lệ.")
		}
		partErr := func() error {
			defer part.Close()
			if part.FileName() == "" {
				value, err := readFileMultipartField(part, 64<<10)
				if err != nil {
					return httpx.BadRequest("Dữ liệu upload không hợp lệ.")
				}
				switch part.FormName() {
				case "path":
					directoryPath, pathSeen = value, true
				case "overwrite":
					overwrite = value == "true"
				}
				return nil
			}
			if part.FormName() != "file" || fileSeen {
				return httpx.BadRequest("Hãy chọn đúng một tệp để tải lên.")
			}
			fileName = filepath.Base(strings.ReplaceAll(part.FileName(), "\\", "/"))
			if !validMutationName(fileName) {
				return httpx.BadRequest("Tên tệp tải lên không hợp lệ.")
			}
			fileSeen = true
			limited := io.LimitReader(part, s.maxUploadBytes+1)
			count, err := io.Copy(spool, limited)
			if err != nil {
				return httpx.BadRequest("Dữ liệu upload không hợp lệ.")
			}
			fileSize = count
			if count > s.maxUploadBytes {
				return &httpx.Error{Status: http.StatusRequestEntityTooLarge, Message: "Tệp vượt quá dung lượng upload cho phép."}
			}
			return nil
		}()
		if partErr != nil {
			return partErr
		}
	}
	if !pathSeen || !fileSeen {
		return httpx.BadRequest("Hãy chọn đúng một tệp để tải lên.")
	}
	if err := spool.Sync(); err != nil {
		return internalMutationError("Không thể ghi tệp lên Samba.", err)
	}
	if _, err := spool.Seek(0, io.SeekStart); err != nil {
		return internalMutationError("Không thể ghi tệp lên Samba.", err)
	}
	volume, err := s.volumes.find(requestedVolumeID(r))
	if err != nil {
		return err
	}
	directory, err := resolveDirectory(volume, directoryPath)
	if err != nil {
		return err
	}
	destination := filepath.Join(directory.Absolute, fileName)
	existingInfo, statErr := os.Lstat(destination)
	destinationExists := statErr == nil
	if statErr != nil && !errors.Is(statErr, os.ErrNotExist) {
		return internalMutationError("Không thể kiểm tra tệp đích.", statErr)
	}
	if destinationExists && !overwrite {
		return httpx.Conflict("Tên tệp đã tồn tại. Bạn có thể chọn ghi đè để lưu phiên bản cũ.")
	}
	if destinationExists && (existingInfo.Mode()&os.ModeSymlink != 0 || !existingInfo.Mode().IsRegular()) {
		return httpx.Conflict("Không thể ghi đè vì tên này đang được dùng bởi thư mục.")
	}
	targetPath := filepath.ToSlash(filepath.Join(directory.Relative, fileName))
	permissions := os.FileMode(0o644)
	if destinationExists {
		permissions = existingInfo.Mode().Perm()
		if volume.ID == "samba" {
			if _, err := s.drive.CreateVersion(r.Context(), privateActor(principal), privatedriveTarget(destination, targetPath), "upload-overwrite"); err != nil {
				return internalMutationError("Không thể lưu phiên bản trước khi ghi đè.", err)
			}
		}
	}
	if err := filesystem.AtomicWrite(destination, permissions, s.maxUploadBytes, spool); err != nil {
		return internalMutationError("Không thể hoàn tất upload tệp.", err)
	}
	details := map[string]any{"path": targetPath, "size": uint64(max(fileSize, 0)), "overwritten": destinationExists}
	action := "files.upload"
	if destinationExists {
		action = "files.upload.replace"
	}
	s.writeAudit(r.Context(), principal.ID, action, targetPath, details)
	s.recordDriveActivity(r.Context(), volume, principal, destination, targetPath, action, details)
	s.requestIndex()
	return httpx.JSON(w, http.StatusCreated, map[string]any{"ok": true, "path": targetPath})
}

func decodeTransferInput(r *http.Request) (transferInput, error) {
	var input transferInput
	if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil || input.Path == nil || input.DestinationPath == nil ||
		*input.Path == "" || len(*input.Path) > maxManagedPathLength || len(*input.DestinationPath) > maxManagedPathLength {
		return transferInput{}, httpx.BadRequest("Đường dẫn nguồn hoặc thư mục đích không hợp lệ.")
	}
	return input, nil
}

func (s *Service) requireFileManager(r *http.Request) (access.Principal, error) {
	principal, _ := access.PrincipalFrom(r.Context())
	if !principal.Role.ManageFiles() {
		return access.Principal{}, httpx.Forbidden("Vai trò hiện tại chỉ có quyền xem và tải tệp.")
	}
	return principal, nil
}

func (s *Service) mutationTarget(r *http.Request, path string) (managedVolume, resolvedPath, os.FileInfo, error) {
	volume, err := s.volumes.find(requestedVolumeID(r))
	if err != nil {
		return managedVolume{}, resolvedPath{}, nil, err
	}
	if !volume.Writable {
		return managedVolume{}, resolvedPath{}, nil, httpx.Forbidden("Volume này chỉ cho phép đọc.")
	}
	target, err := resolveManagedPath(volume, path, false)
	if err != nil {
		return managedVolume{}, resolvedPath{}, nil, err
	}
	info, err := os.Lstat(target.Absolute)
	if err != nil || info.Mode()&os.ModeSymlink != 0 || (!info.Mode().IsRegular() && !info.IsDir()) {
		return managedVolume{}, resolvedPath{}, nil, httpx.BadRequest("Chỉ có thể thao tác tệp hoặc thư mục thông thường.")
	}
	return volume, target, info, nil
}

func validMutationName(name string) bool {
	return validFileName(name) && name != reservedChatStorage && name != reservedDriveStorage
}

func sameOrDescendant(candidate, base string) bool {
	relative, err := filepath.Rel(filepath.Clean(base), filepath.Clean(candidate))
	return err == nil && (relative == "." || (relative != ".." && !strings.HasPrefix(relative, ".."+string(filepath.Separator))))
}

func availableCopyDestination(directory, sourceName string, directorySource bool) (string, error) {
	original := filepath.Join(directory, sourceName)
	if exists, err := pathExists(original); err != nil {
		return "", internalMutationError("Không thể kiểm tra thư mục đích.", err)
	} else if !exists {
		return original, nil
	}
	stem, extension := sourceName, ""
	if !directorySource {
		extension = filepath.Ext(sourceName)
		stem = strings.TrimSuffix(sourceName, extension)
	}
	for index := 1; index <= 9999; index++ {
		suffix := " - Bản sao"
		if index > 1 {
			suffix = fmt.Sprintf(" - Bản sao (%d)", index)
		}
		candidate := filepath.Join(directory, stem+suffix+extension)
		if exists, err := pathExists(candidate); err != nil {
			return "", internalMutationError("Không thể kiểm tra tên bản sao trong thư mục đích.", err)
		} else if !exists {
			return candidate, nil
		}
	}
	return "", internalMutationError("Thư mục đích có quá nhiều bản sao cùng tên.", nil)
}

func copyManagedPath(ctx context.Context, source, destination string, sourceInfo os.FileInfo) error {
	if sourceInfo.Mode().IsRegular() {
		input, err := os.Open(source)
		if err != nil {
			return err
		}
		defer input.Close()
		return filesystem.AtomicWrite(destination, sourceInfo.Mode().Perm(), 0, input)
	}
	if err := os.Mkdir(destination, sourceInfo.Mode().Perm()); err != nil {
		return err
	}
	return filepath.WalkDir(source, func(path string, entry os.DirEntry, walkErr error) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		if walkErr != nil {
			return walkErr
		}
		if path == source {
			return nil
		}
		info, err := os.Lstat(path)
		if err != nil {
			return err
		}
		if info.Mode()&os.ModeSymlink != 0 {
			if entry.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		relative, err := filepath.Rel(source, path)
		if err != nil {
			return err
		}
		target := filepath.Join(destination, relative)
		if info.IsDir() {
			return os.Mkdir(target, info.Mode().Perm())
		}
		if !info.Mode().IsRegular() {
			return nil
		}
		input, err := os.Open(path)
		if err != nil {
			return err
		}
		writeErr := filesystem.AtomicWrite(target, info.Mode().Perm(), 0, input)
		closeErr := input.Close()
		if writeErr != nil {
			return writeErr
		}
		return closeErr
	})
}

func pathExists(path string) (bool, error) {
	_, err := os.Lstat(path)
	if err == nil {
		return true, nil
	}
	if errors.Is(err, os.ErrNotExist) {
		return false, nil
	}
	return false, err
}

func readFileMultipartField(part *multipart.Part, maximum int64) (string, error) {
	data, err := io.ReadAll(io.LimitReader(part, maximum+1))
	if err != nil || int64(len(data)) > maximum {
		return "", errors.New("multipart field is too large")
	}
	return string(data), nil
}

func (s *Service) writeAudit(ctx context.Context, actorID int64, action, target string, details any) {
	if s.audit != nil {
		s.audit.Write(ctx, actorID, action, target, details)
	}
}

func (s *Service) recordDriveActivity(ctx context.Context, volume managedVolume, principal access.Principal, absolutePath, relativePath, action string, details map[string]any) {
	if volume.ID != "samba" || s.drive == nil {
		return
	}
	if err := s.drive.RecordActivity(ctx, privateActor(principal), absolutePath, relativePath, action, details); err != nil && s.logger != nil {
		s.logger.Warn("record Private Drive file activity failed", "error", err, "path", relativePath, "action", action)
	}
}

func privateActor(principal access.Principal) privatedrive.Actor {
	return privatedrive.Actor{ID: principal.ID, Username: principal.Username, DisplayName: principal.DisplayName}
}

func privatedriveTarget(absolute, relative string) privatedrive.Target {
	return privatedrive.Target{Absolute: absolute, Relative: relative}
}

func (s *Service) requestIndex() {
	if s.indexer != nil {
		s.indexer.request()
	}
}

func internalMutationError(message string, cause error) error {
	return &httpx.Error{Status: http.StatusInternalServerError, Message: message, Cause: cause}
}

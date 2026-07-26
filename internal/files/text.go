package files

import (
	"bytes"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"unicode/utf8"

	"github.com/qunv/server-manager/remotee/internal/access"
	"github.com/qunv/server-manager/remotee/internal/platform/httpx"
	"github.com/qunv/server-manager/remotee/internal/privatedrive"
)

const maxEditableTextBytes int64 = 5 * 1024 * 1024

func isEditableTextFile(path string) bool {
	name := strings.ToLower(filepath.Base(path))
	if _, ok := legacyEditableTextNames[name]; ok {
		return true
	}
	extension := strings.TrimPrefix(strings.ToLower(filepath.Ext(path)), ".")
	_, ok := legacyEditableTextExtensions[extension]
	return ok
}

func validUTF8Text(value string) bool {
	return utf8.ValidString(value) && !strings.ContainsRune(value, '\x00')
}

func (s *Service) getText(w http.ResponseWriter, r *http.Request) error {
	volume, target, info, err := s.resolveTextTarget(r, r.URL.Query().Get("path"), "mở")
	if err != nil {
		return err
	}
	if info.Size() > maxEditableTextBytes {
		return &httpx.Error{
			Status:  http.StatusRequestEntityTooLarge,
			Message: "Tệp văn bản vượt quá giới hạn 5 MB của trình soạn thảo.",
		}
	}
	file, err := volume.Root.Open(target.Relative)
	if err != nil {
		return &httpx.Error{Status: http.StatusInternalServerError, Message: "Không thể đọc nội dung tệp.", Cause: err}
	}
	defer file.Close()
	content, err := io.ReadAll(io.LimitReader(file, maxEditableTextBytes+1))
	if err != nil {
		return &httpx.Error{Status: http.StatusInternalServerError, Message: "Không thể đọc nội dung tệp.", Cause: err}
	}
	if !validUTF8Text(string(content)) {
		return &httpx.Error{
			Status:  http.StatusUnsupportedMediaType,
			Message: "Tệp không phải văn bản UTF-8 hoặc chứa dữ liệu nhị phân.",
		}
	}
	revision, err := legacyFileRevision(target.Absolute, info)
	if err != nil {
		return &httpx.Error{Status: http.StatusInternalServerError, Message: "Không thể xác định phiên bản tệp.", Cause: err}
	}
	principal, _ := access.PrincipalFrom(r.Context())
	return httpx.OK(w, map[string]any{
		"path":       target.Relative,
		"name":       filepath.Base(target.Absolute),
		"content":    string(content),
		"size":       uint64(len(content)),
		"modifiedAt": isoTimestamp(info.ModTime()),
		"revision":   revision,
		"canModify":  principal.Role.ManageFiles(),
		"maxBytes":   uint64(maxEditableTextBytes),
	})
}

type textWriteInput struct {
	Path     *string `json:"path"`
	Content  *string `json:"content"`
	Revision *string `json:"revision"`
}

func (s *Service) putText(w http.ResponseWriter, r *http.Request) error {
	principal, _ := access.PrincipalFrom(r.Context())
	if !principal.Role.ManageFiles() {
		return httpx.Forbidden("Vai trò hiện tại chỉ có quyền xem và tải tệp.")
	}
	var input textWriteInput
	if err := httpx.DecodeJSON(r, 32*1024*1024, &input); err != nil || input.Path == nil || input.Content == nil || input.Revision == nil {
		return httpx.BadRequest("Dữ liệu lưu tệp không hợp lệ.")
	}
	path, content, expectedRevision := *input.Path, *input.Content, *input.Revision
	if path == "" || len(path) > maxManagedPathLength || expectedRevision == "" ||
		int64(len(content)) > maxEditableTextBytes || !validUTF8Text(content) {
		return httpx.BadRequest("Nội dung phải là UTF-8 hợp lệ và không vượt quá 5 MB.")
	}
	volume, target, info, err := s.resolveTextTarget(r, path, "chỉnh sửa")
	if err != nil {
		return err
	}
	actor := privatedrive.Actor{ID: principal.ID, Username: principal.Username, DisplayName: principal.DisplayName}
	var revision, modifiedAt string
	var size int64
	if volume.ID == "samba" {
		result, writeErr := s.drive.VersionedWrite(r.Context(), privatedrive.VersionedWriteRequest{
			AbsolutePath: target.Absolute, RelativePath: target.Relative,
			ExpectedRevision: expectedRevision, Content: []byte(content), Reason: "text-edit",
			Actor: actor, MaximumBytes: maxEditableTextBytes,
		})
		if errors.Is(writeErr, privatedrive.ErrRevisionConflict) {
			return httpx.Conflict("Tệp đã được thay đổi bởi tiến trình hoặc người dùng khác. Hãy tải lại trước khi lưu.")
		}
		if writeErr != nil {
			return &httpx.Error{Status: http.StatusInternalServerError, Message: "Không thể hoàn tất lưu tệp.", Cause: writeErr}
		}
		revision, modifiedAt, size = result.Revision, result.ModifiedAt, result.Size
	} else {
		currentRevision, revisionErr := legacyFileRevision(target.Absolute, info)
		if revisionErr != nil {
			return &httpx.Error{Status: http.StatusInternalServerError, Message: "Không thể xác định phiên bản tệp.", Cause: revisionErr}
		}
		if currentRevision != expectedRevision {
			return httpx.Conflict("Tệp đã được thay đổi bởi tiến trình hoặc người dùng khác. Hãy tải lại trước khi lưu.")
		}
		if writeErr := volume.Root.AtomicWrite(target.Relative, info.Mode().Perm(), maxEditableTextBytes, bytes.NewReader([]byte(content))); writeErr != nil {
			return &httpx.Error{Status: http.StatusInternalServerError, Message: "Không thể hoàn tất lưu tệp.", Cause: writeErr}
		}
		updatedInfo, statErr := volume.Root.Stat(target.Relative)
		if statErr != nil {
			return &httpx.Error{Status: http.StatusInternalServerError, Message: "Đã lưu nhưng không thể đọc phiên bản mới.", Cause: statErr}
		}
		revision, err = legacyFileRevision(target.Absolute, updatedInfo)
		if err != nil {
			return &httpx.Error{Status: http.StatusInternalServerError, Message: "Đã lưu nhưng không thể đọc phiên bản mới.", Cause: err}
		}
		modifiedAt, size = isoTimestamp(updatedInfo.ModTime()), updatedInfo.Size()
	}

	details := map[string]any{"path": target.Relative, "size": uint64(max(size, 0))}
	s.audit.Write(r.Context(), principal.ID, "files.text.update", target.Relative, details)
	if volume.ID == "samba" {
		if recordErr := s.drive.RecordActivity(r.Context(), actor, target.Absolute, target.Relative, "files.text.update", details); recordErr != nil && s.logger != nil {
			s.logger.Warn("record Private Drive text activity failed", "error", recordErr, "path", target.Relative)
		}
	}
	return httpx.OK(w, map[string]any{
		"ok": true, "size": uint64(max(size, 0)), "modifiedAt": modifiedAt, "revision": revision,
	})
}

func (s *Service) resolveTextTarget(r *http.Request, path, action string) (managedVolume, resolvedPath, os.FileInfo, error) {
	volume, err := s.volumes.find(requestedVolumeID(r))
	if err != nil {
		return managedVolume{}, resolvedPath{}, nil, err
	}
	target, err := resolveManagedPath(volume, path, false)
	if err != nil {
		return managedVolume{}, resolvedPath{}, nil, httpx.NotFound(err.Error())
	}
	info, err := volume.Root.Stat(target.Relative)
	if err != nil {
		return managedVolume{}, resolvedPath{}, nil, httpx.NotFound("Không tìm thấy tệp hoặc thư mục.")
	}
	if !info.Mode().IsRegular() {
		return managedVolume{}, resolvedPath{}, nil, httpx.BadRequest("Chỉ có thể " + action + " tệp văn bản thông thường.")
	}
	if !isEditableTextFile(target.Absolute) {
		message := "Định dạng tệp này không được hỗ trợ bởi trình soạn thảo văn bản."
		if action == "chỉnh sửa" {
			message = "Định dạng tệp này không được phép chỉnh sửa."
		}
		return managedVolume{}, resolvedPath{}, nil, &httpx.Error{Status: http.StatusUnsupportedMediaType, Message: message}
	}
	return volume, target, info, nil
}

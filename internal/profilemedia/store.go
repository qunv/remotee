package profilemedia

import (
	"bytes"
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/qunv/server-manager/remotee/internal/platform/filesystem"
)

var (
	ErrUnsafeStorage   = errors.New("unsafe profile media storage")
	ErrUnsupportedType = errors.New("unsupported profile media type")
	ErrTooLarge        = errors.New("profile media exceeds size limit")
)

type Store struct {
	root string
}

func New(root string) *Store {
	return &Store{root: filepath.Clean(root)}
}

func (s *Store) URL(userID int64, kind string) string {
	path, _, ok := s.Find(userID, kind)
	if !ok {
		return ""
	}
	info, err := os.Stat(path)
	if err != nil {
		return ""
	}
	return fmt.Sprintf("/api/profiles/%d/media/%s?v=%d", userID, kind, info.ModTime().UnixNano())
}

func (s *Store) Find(userID int64, kind string) (string, string, bool) {
	if userID <= 0 || !validKind(kind) {
		return "", "", false
	}
	directory, err := s.safeUserDirectory(userID, false)
	if err != nil {
		return "", "", false
	}
	for _, extension := range []string{"png", "jpg", "webp"} {
		candidate := filepath.Join(directory, kind+"."+extension)
		info, err := os.Lstat(candidate)
		if err != nil || !info.Mode().IsRegular() || info.Mode()&os.ModeSymlink != 0 {
			continue
		}
		if info.Size() <= 0 {
			continue
		}
		mimeType := "image/" + extension
		if extension == "jpg" {
			mimeType = "image/jpeg"
		}
		return candidate, mimeType, true
	}
	return "", "", false
}

func (s *Store) Save(userID int64, kind string, data []byte, maxBytes int64) (string, error) {
	if userID <= 0 || !validKind(kind) {
		return "", ErrUnsupportedType
	}
	if len(data) == 0 {
		return "", ErrUnsupportedType
	}
	if maxBytes > 0 && int64(len(data)) > maxBytes {
		return "", ErrTooLarge
	}
	extension, ok := detectImage(data)
	if !ok {
		return "", ErrUnsupportedType
	}
	directory, err := s.safeUserDirectory(userID, true)
	if err != nil {
		return "", err
	}
	destination := filepath.Join(directory, kind+"."+extension)
	for _, candidateExtension := range []string{"png", "jpg", "webp"} {
		candidate := filepath.Join(directory, kind+"."+candidateExtension)
		if info, statErr := os.Lstat(candidate); statErr == nil && info.Mode()&os.ModeSymlink != 0 {
			return "", ErrUnsafeStorage
		}
	}
	if err := filesystem.AtomicWrite(destination, 0o644, maxBytes, bytes.NewReader(data)); err != nil {
		return "", err
	}
	for _, other := range []string{"png", "jpg", "webp"} {
		if other == extension {
			continue
		}
		candidate := filepath.Join(directory, kind+"."+other)
		if err := os.Remove(candidate); err != nil && !errors.Is(err, os.ErrNotExist) {
			return "", err
		}
	}
	return s.URL(userID, kind), nil
}

func (s *Store) Remove(userID int64, kind string) error {
	if userID <= 0 || !validKind(kind) {
		return ErrUnsupportedType
	}
	directory, err := s.safeUserDirectory(userID, false)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	for _, extension := range []string{"png", "jpg", "webp"} {
		candidate := filepath.Join(directory, kind+"."+extension)
		if info, statErr := os.Lstat(candidate); statErr == nil && info.Mode()&os.ModeSymlink != 0 {
			return ErrUnsafeStorage
		}
		if err := os.Remove(candidate); err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
	}
	return nil
}

func (s *Store) RemoveAll(userID int64) error {
	if userID <= 0 {
		return nil
	}
	directory, err := s.safeUserDirectory(userID, false)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	return os.RemoveAll(directory)
}

func (s *Store) safeUserDirectory(userID int64, create bool) (string, error) {
	if err := ensureDirectory(s.root, create); err != nil {
		return "", err
	}
	directory := filepath.Join(s.root, strconv.FormatInt(userID, 10))
	if err := ensureDirectory(directory, create); err != nil {
		return "", err
	}
	return directory, nil
}

func ensureDirectory(path string, create bool) error {
	info, err := os.Lstat(path)
	if errors.Is(err, os.ErrNotExist) && create {
		if err := os.MkdirAll(path, 0o755); err != nil {
			return err
		}
		info, err = os.Lstat(path)
	}
	if err != nil {
		return err
	}
	if info.Mode()&os.ModeSymlink != 0 || !info.IsDir() {
		return ErrUnsafeStorage
	}
	return nil
}

func validKind(kind string) bool {
	return kind == "avatar" || kind == "cover"
}

func detectImage(data []byte) (string, bool) {
	// Keep parity with the C++ implementation: all supported signatures require
	// at least 12 bytes before format detection is attempted.
	if len(data) < 12 {
		return "", false
	}
	if bytes.Equal(data[:8], []byte{0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a}) {
		return "png", true
	}
	if len(data) >= 3 && data[0] == 0xff && data[1] == 0xd8 && data[2] == 0xff {
		return "jpg", true
	}
	if len(data) >= 12 && string(data[:4]) == "RIFF" && string(data[8:12]) == "WEBP" {
		return "webp", true
	}
	return "", false
}

func ErrorStatus(err error) int {
	switch {
	case errors.Is(err, ErrTooLarge):
		return http.StatusRequestEntityTooLarge
	case errors.Is(err, ErrUnsupportedType):
		return http.StatusUnsupportedMediaType
	default:
		return http.StatusInternalServerError
	}
}

func ErrorMessage(err error, kind string) string {
	switch {
	case errors.Is(err, ErrTooLarge):
		if strings.EqualFold(kind, "cover") {
			return "Ảnh bìa vượt quá giới hạn 8 MB."
		}
		return "Ảnh đại diện vượt quá giới hạn 4 MB."
	case errors.Is(err, ErrUnsupportedType):
		return "Chỉ hỗ trợ ảnh JPEG, PNG hoặc WebP hợp lệ."
	case errors.Is(err, ErrUnsafeStorage):
		return "Vùng lưu ảnh hồ sơ không an toàn."
	default:
		return "Không thể lưu ảnh hồ sơ."
	}
}

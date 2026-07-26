package files

import (
	"bufio"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"syscall"

	"github.com/qunv/server-manager/remotee/internal/access"
	"github.com/qunv/server-manager/remotee/internal/platform/filesystem"
	"github.com/qunv/server-manager/remotee/internal/platform/httpx"
)

type managedVolume struct {
	ID             string
	Label          string
	Kind           string
	Root           *filesystem.Root
	RootPath       string
	Removable      bool
	Writable       bool
	TotalBytes     uint64
	AvailableBytes uint64
}

type volumeManager struct {
	sambaRoot      string
	removableRoots []string
	mountInfoPath  string
}

func newVolumeManager(sambaRoot string, removableRoots []string) *volumeManager {
	cleanRoots := make([]string, 0, len(removableRoots))
	for _, root := range removableRoots {
		if absolute, err := filepath.Abs(root); err == nil {
			cleanRoots = append(cleanRoots, filepath.Clean(absolute))
		}
	}
	return &volumeManager{sambaRoot: sambaRoot, removableRoots: cleanRoots, mountInfoPath: "/proc/self/mountinfo"}
}

func (m *volumeManager) list() ([]managedVolume, error) {
	sambaPath, err := filepath.Abs(m.sambaRoot)
	if err != nil {
		return nil, fmt.Errorf("Không thể chuẩn bị thư mục share Samba: %w", err)
	}
	sambaPath, err = filepath.EvalSymlinks(filepath.Clean(sambaPath))
	if err != nil {
		return nil, fmt.Errorf("Không thể truy cập thư mục share Samba đã cấu hình: %w", err)
	}
	info, err := os.Stat(sambaPath)
	if err != nil || !info.IsDir() {
		return nil, fmt.Errorf("Không thể truy cập thư mục share Samba đã cấu hình.")
	}
	sambaRoot, err := filesystem.OpenRoot(sambaPath)
	if err != nil {
		return nil, fmt.Errorf("Không thể chuẩn bị thư mục share Samba: %w", err)
	}
	volumes := []managedVolume{{ID: "samba", Label: "Samba Workspace", Kind: "samba", Root: sambaRoot, RootPath: sambaPath}}
	populateCapacity(&volumes[0])

	file, err := os.Open(m.mountInfoPath)
	if err != nil {
		return volumes, nil
	}
	defer file.Close()
	seen := map[string]struct{}{sambaPath: {}}
	scanner := bufio.NewScanner(file)
	for scanner.Scan() {
		fields := strings.Fields(scanner.Text())
		if len(fields) < 5 {
			continue
		}
		mountPoint := filepath.Clean(decodeMountInfoPath(fields[4]))
		if !m.allowedRemovableMount(mountPoint) {
			continue
		}
		canonical, err := filepath.EvalSymlinks(mountPoint)
		if err != nil {
			continue
		}
		info, err := os.Stat(canonical)
		if err != nil || !info.IsDir() {
			continue
		}
		if _, exists := seen[canonical]; exists {
			continue
		}
		seen[canonical] = struct{}{}
		root, err := filesystem.OpenRoot(canonical)
		if err != nil {
			continue
		}
		label := filepath.Base(canonical)
		if label == "." || label == string(filepath.Separator) || label == "" {
			label = filepath.Base(filepath.Dir(canonical))
		}
		if label == "." || label == string(filepath.Separator) || label == "" {
			label = "USB Drive"
		}
		volume := managedVolume{ID: removableVolumeID(canonical), Label: label, Kind: "server-usb", Root: root, RootPath: canonical, Removable: true}
		populateCapacity(&volume)
		volumes = append(volumes, volume)
	}
	sort.Slice(volumes[1:], func(i, j int) bool { return volumes[i+1].Label < volumes[j+1].Label })
	return volumes, nil
}

func (m *volumeManager) find(id string) (managedVolume, error) {
	if !validVolumeID(id) {
		return managedVolume{}, httpx.BadRequest("Mã ổ đĩa không hợp lệ.")
	}
	volumes, err := m.list()
	if err != nil {
		return managedVolume{}, httpx.ServiceUnavailable(err.Error(), err)
	}
	for _, volume := range volumes {
		if volume.ID == id {
			return volume, nil
		}
	}
	return managedVolume{}, httpx.BadRequest("Ổ đĩa không còn được kết nối hoặc chưa được mount trên server.")
}

func (m *volumeManager) allowedRemovableMount(candidate string) bool {
	candidate = filepath.Clean(candidate)
	for _, base := range m.removableRoots {
		relative, err := filepath.Rel(base, candidate)
		if err == nil && relative != "." && relative != ".." && !strings.HasPrefix(relative, ".."+string(filepath.Separator)) {
			return true
		}
	}
	return false
}

func (s *Service) listVolumes(w http.ResponseWriter, r *http.Request) error {
	principal, _ := access.PrincipalFrom(r.Context())
	volumes, err := s.volumes.list()
	if err != nil {
		return httpx.ServiceUnavailable(err.Error(), err)
	}
	items := make([]map[string]any, 0, len(volumes))
	for _, volume := range volumes {
		items = append(items, map[string]any{
			"id": volume.ID, "label": volume.Label, "kind": volume.Kind,
			"removable": volume.Removable, "writable": volume.Writable && principal.Role.ManageFiles(),
			"totalBytes": volume.TotalBytes, "availableBytes": volume.AvailableBytes,
		})
	}
	return httpx.OK(w, map[string]any{"items": items})
}

func populateCapacity(volume *managedVolume) {
	var stat syscall.Statfs_t
	if syscall.Statfs(volume.RootPath, &stat) == nil {
		volume.TotalBytes = stat.Blocks * uint64(stat.Frsize)
		volume.AvailableBytes = stat.Bavail * uint64(stat.Frsize)
	}
	volume.Writable = syscall.Access(volume.RootPath, 2) == nil
}

func decodeMountInfoPath(value string) string {
	var output strings.Builder
	for index := 0; index < len(value); index++ {
		if value[index] == '\\' && index+3 < len(value) && isOctal(value[index+1]) && isOctal(value[index+2]) && isOctal(value[index+3]) {
			decoded := (value[index+1]-'0')*64 + (value[index+2]-'0')*8 + (value[index+3] - '0')
			output.WriteByte(decoded)
			index += 3
			continue
		}
		output.WriteByte(value[index])
	}
	return output.String()
}

func isOctal(value byte) bool { return value >= '0' && value <= '7' }

func removableVolumeID(path string) string {
	hash := uint64(1469598103934665603)
	for _, character := range []byte(filepath.ToSlash(path)) {
		hash ^= uint64(character)
		hash *= 1099511628211
	}
	return fmt.Sprintf("server-%016x", hash)
}

func validVolumeID(value string) bool {
	if value == "" || len(value) > 80 {
		return false
	}
	for _, character := range value {
		if !((character >= 'a' && character <= 'z') || (character >= 'A' && character <= 'Z') || (character >= '0' && character <= '9') || character == '-') {
			return false
		}
	}
	return true
}

func requestedVolumeID(r *http.Request) string {
	value := r.URL.Query().Get("volume")
	if value == "" {
		return "samba"
	}
	return value
}

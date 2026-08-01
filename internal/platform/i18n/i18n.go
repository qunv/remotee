package i18n

import (
	"net/http"
	"sort"
	"strconv"
	"strings"
)

type Language string

const (
	Vietnamese Language = "vi"
	English    Language = "en"
)

var messages = map[Language]map[string]string{
	Vietnamese: {
		"dashboard.daemonNoResponse":      "Docker daemon không phản hồi.",
		"security.sessionRevoked":         "Đã thu hồi phiên đăng nhập.",
		"audit.adminOnly":                 "Chức năng này chỉ dành cho quản trị viên.",
		"audit.readFailed":                "Không thể đọc nhật ký hoạt động.",
		"audit.integrityFailed":           "Không thể kiểm tra chuỗi audit.",
		"audit.deletedUser":               "Người dùng đã xoá",
		"docker.daemonNoResponse":         "Docker daemon không phản hồi.",
		"docker.roleOperateDenied":        "Vai trò hiện tại không được thao tác Docker.",
		"docker.roleCreateDenied":         "Vai trò hiện tại không được tạo container.",
		"docker.readOnly":                 "Docker đang ở chế độ chỉ đọc.",
		"docker.invalidContainer":         "Tên container hoặc image không hợp lệ.",
		"docker.invalidCommand":           "Lệnh khởi động container không hợp lệ.",
		"docker.invalidEnvironment":       "Danh sách biến môi trường không hợp lệ.",
		"docker.invalidEnvironmentVar":    "Biến môi trường phải có dạng TEN=gia_tri.",
		"docker.invalidPorts":             "Danh sách port không hợp lệ.",
		"docker.invalidPort":              "Port phải nằm trong khoảng 1-65535 và dùng TCP hoặc UDP.",
		"docker.invalidRestartPolicy":     "Restart policy không được hỗ trợ.",
		"docker.invalidCreateResult":      "Docker đã tạo container nhưng trả về dữ liệu không hợp lệ.",
		"docker.createdStartWarning":      "Container đã được tạo nhưng không thể khởi động.",
		"docker.invalidAction":            "Yêu cầu thao tác container không hợp lệ.",
		"docker.operationFailed":          "Docker không thể hoàn tất thao tác.",
		"docker.action.start":             "Đã khởi động container.",
		"docker.action.stop":              "Đã dừng container.",
		"docker.action.restart":           "Đã khởi động lại container.",
		"docker.action.remove":            "Đã xoá container.",
		"docker.invalidPullImage":         "Tên image cần tải không hợp lệ.",
		"docker.invalidTagImage":          "Image nguồn, repository hoặc tag không hợp lệ.",
		"docker.invalidRemoveImage":       "Image cần xoá không hợp lệ.",
		"docker.imagePulled":              "Đã tải Docker image.",
		"docker.imageTagged":              "Đã cập nhật tag image.",
		"docker.imageRemoved":             "Đã xoá Docker image.",
		"stack.roleDenied":                "Vai trò hiện tại không được quản lý Docker Compose.",
		"stack.notFound":                  "Không tìm thấy stack.",
		"stack.versionNotFound":           "Không tìm thấy phiên bản stack.",
		"stack.invalidPayload":            "Mã, tên, mô tả hoặc compose.yaml không hợp lệ.",
		"stack.invalidData":               "Dữ liệu stack không hợp lệ.",
		"stack.readListFailed":            "Không thể đọc danh sách Docker stack.",
		"stack.readFailed":                "Không thể đọc Docker stack.",
		"stack.readVersionsFailed":        "Không thể đọc lịch sử phiên bản stack.",
		"stack.saveFailed":                "Không thể lưu Docker stack.",
		"stack.duplicate":                 "Mã stack đã tồn tại.",
		"stack.createDeployed":            "Đã tạo và deploy stack.",
		"stack.createSaved":               "Đã lưu stack.",
		"stack.updateDeployed":            "Đã lưu phiên bản mới và deploy stack.",
		"stack.updateSaved":               "Đã lưu phiên bản cấu hình mới.",
		"stack.actionComplete":            "Docker Compose đã hoàn tất thao tác.",
		"stack.deploymentQueued":          "Đã đưa deployment vào hàng đợi.",
		"stack.deploymentNotFound":        "Không tìm thấy deployment.",
		"stack.deploymentAlreadyFinished": "Deployment đã kết thúc.",
		"stack.deploymentCancelRequested": "Đã yêu cầu huỷ deployment.",
		"stack.deploymentActive":          "Hãy huỷ hoặc chờ deployment hiện tại kết thúc trước khi xoá stack.",
		"stack.invalidIdempotencyKey":     "Idempotency-Key phải dài 8–128 ký tự và chỉ chứa chữ, số, dấu chấm, gạch ngang, gạch dưới hoặc dấu hai chấm.",
		"stack.invalidAutomation":         "Cấu hình automation không hợp lệ.",
		"stack.automationNotFound":        "Không tìm thấy automation.",
		"stack.sourceSaved":               "Đã lưu Git source và xoay webhook credentials.",
		"stack.sourceNotFound":            "Không tìm thấy Git source.",
		"stack.webhookNotFound":           "Không tìm thấy webhook subscription.",
		"stack.backupNotFound":            "Không tìm thấy backup schedule.",
		"stack.invalidDeveloperPlatform":  "Cấu hình developer platform không hợp lệ.",
		"stack.catalogNotFound":           "Không tìm thấy catalog template.",
		"stack.catalogUpgradeMismatch":    "Stack không được cài từ catalog template này.",
		"stack.taskNotFound":              "Không tìm thấy scheduled task.",
		"stack.taskRunNotFound":           "Không tìm thấy task run.",
		"stack.taskAlreadyFinished":       "Task run đã kết thúc.",
		"stack.taskAlreadyActive":         "Scheduled task đang có một run hoạt động.",
		"stack.taskServiceNotFound":       "Không tìm thấy service đã chọn trong cấu hình stack.",
		"stack.buildNotConfigured":        "Source build chưa được cấu hình cho stack.",
		"stack.routeAdminOnly":            "Chỉ quản trị viên được quản lý domain và edge proxy.",
		"stack.routeNotFound":             "Không tìm thấy route.",
		"stack.routeDuplicate":            "Domain đã được một route khác sử dụng.",
		"stack.routeTargetNotPublished":   "Route phải trỏ tới published host port của service đã chọn.",
		"stack.invalidAction":             "Thao tác stack không hợp lệ.",
		"stack.invalidDeployOption":       "Tuỳ chọn deploy không hợp lệ.",
		"stack.rollbackFailed":            "Không thể rollback Docker stack.",
		"stack.rollbackDeployed":          "Đã rollback và deploy phiên bản đã chọn.",
		"stack.rollbackSelected":          "Đã chọn lại phiên bản cấu hình.",
		"stack.deleteFailed":              "Không thể xoá Docker stack.",
		"stack.deleted":                   "Đã gỡ stack; named volume được giữ lại để tránh mất dữ liệu.",
		"stack.invalidImportKey":          "Mã project Compose không hợp lệ.",
		"stack.projectMissing":            "Project Compose không còn được Docker phát hiện.",
		"stack.projectPathMissing":        "Docker không cung cấp đường dẫn file Compose của project này.",
		"stack.importFailed":              "Không thể nhập project Compose vào Remotee.",
		"stack.alreadyManaged":            "Project này đã được quản lý trong Remotee.",
		"stack.imported":                  "Đã nhập ứng dụng đang chạy vào Remotee mà không restart.",
		"stack.composeUnavailable":        "Docker Compose CLI chưa sẵn sàng trên máy chủ.",
		"stack.runtimeUnavailable":        "Không thể đọc trạng thái Docker Compose runtime.",
		"stack.composeFailed":             "Docker Compose không thể hoàn tất thao tác.",
		"stack.discoveredDescription":     "Stack được Docker Compose phát hiện nhưng chưa được nhập vào Remotee.",
		"stack.importDescription":         "Ứng dụng Compose được phát hiện và nhập từ Docker runtime.",
		"stack.scopeDenied":               "Bạn không có quyền tạo resource trong project hoặc target đã chọn.",
		"stack.namingBoundary":            "Mã stack phải bắt đầu bằng naming prefix của environment.",
		"stack.invalidScaleConfig":        "Cấu hình project, environment hoặc server không hợp lệ.",
		"stack.projectAdminOnly":          "Chỉ project admin được thực hiện thao tác này.",
		"stack.projectDuplicate":          "Mã project đã tồn tại.",
		"stack.environmentDuplicate":      "Mã environment đã tồn tại trong project.",
		"stack.memberNotFound":            "Không tìm thấy thành viên project.",
		"stack.projectNeedsAdmin":         "Project phải luôn có ít nhất một admin.",
		"stack.serverAdminOnly":           "Chỉ quản trị viên hệ thống được quản lý Docker target.",
		"stack.serverNotFound":            "Không tìm thấy Docker target.",
		"stack.serverDuplicate":           "Mã Docker target đã tồn tại.",
		"stack.serverInUse":               "Docker target đang được stack sử dụng.",
		"stack.scaleResourceNotFound":     "Không tìm thấy project, environment hoặc server.",
		"stack.invalidPreviewPolicy":      "Preview policy không hợp lệ.",
		"stack.previewLocalOnly":          "Preview environment hiện chỉ hỗ trợ local Docker target.",
		"stack.previewNeedsBuild":         "Hãy cấu hình source build trước khi bật preview environment.",
		"stack.terminalLocalOnly":         "Container terminal hiện chỉ hỗ trợ local Docker target.",
		"stack.invalidTerminal":           "Service hoặc command terminal không hợp lệ.",
		"stack.importNote":                "Nhập cấu hình từ project đang chạy",
	},
	English: {
		"dashboard.daemonNoResponse":      "The Docker daemon is not responding.",
		"security.sessionRevoked":         "Sign-in session revoked.",
		"audit.adminOnly":                 "This feature is available to administrators only.",
		"audit.readFailed":                "Unable to read the activity log.",
		"audit.integrityFailed":           "Unable to verify the audit chain.",
		"audit.deletedUser":               "Deleted user",
		"docker.daemonNoResponse":         "The Docker daemon is not responding.",
		"docker.roleOperateDenied":        "The current role cannot operate Docker.",
		"docker.roleCreateDenied":         "The current role cannot create containers.",
		"docker.readOnly":                 "Docker is in read-only mode.",
		"docker.invalidContainer":         "The container name or image is invalid.",
		"docker.invalidCommand":           "The container startup command is invalid.",
		"docker.invalidEnvironment":       "The environment variable list is invalid.",
		"docker.invalidEnvironmentVar":    "Environment variables must use NAME=value format.",
		"docker.invalidPorts":             "The port list is invalid.",
		"docker.invalidPort":              "Ports must be between 1 and 65535 and use TCP or UDP.",
		"docker.invalidRestartPolicy":     "The restart policy is not supported.",
		"docker.invalidCreateResult":      "Docker created the container but returned invalid data.",
		"docker.createdStartWarning":      "The container was created but could not be started.",
		"docker.invalidAction":            "The container action request is invalid.",
		"docker.operationFailed":          "Docker could not complete the operation.",
		"docker.action.start":             "Container started.",
		"docker.action.stop":              "Container stopped.",
		"docker.action.restart":           "Container restarted.",
		"docker.action.remove":            "Container removed.",
		"docker.invalidPullImage":         "The image reference to pull is invalid.",
		"docker.invalidTagImage":          "The source image, repository, or tag is invalid.",
		"docker.invalidRemoveImage":       "The image to remove is invalid.",
		"docker.imagePulled":              "Docker image pulled.",
		"docker.imageTagged":              "Image tag updated.",
		"docker.imageRemoved":             "Docker image removed.",
		"stack.roleDenied":                "The current role cannot manage Docker Compose.",
		"stack.notFound":                  "Stack not found.",
		"stack.versionNotFound":           "Stack version not found.",
		"stack.invalidPayload":            "The key, name, description, or compose.yaml is invalid.",
		"stack.invalidData":               "The stack data is invalid.",
		"stack.readListFailed":            "Unable to read the Docker stack list.",
		"stack.readFailed":                "Unable to read the Docker stack.",
		"stack.readVersionsFailed":        "Unable to read stack version history.",
		"stack.saveFailed":                "Unable to save the Docker stack.",
		"stack.duplicate":                 "The stack key already exists.",
		"stack.createDeployed":            "Stack created and deployed.",
		"stack.createSaved":               "Stack saved.",
		"stack.updateDeployed":            "New version saved and stack deployed.",
		"stack.updateSaved":               "New configuration version saved.",
		"stack.actionComplete":            "Docker Compose completed the operation.",
		"stack.deploymentQueued":          "Deployment queued.",
		"stack.deploymentNotFound":        "Deployment not found.",
		"stack.deploymentAlreadyFinished": "The deployment has already finished.",
		"stack.deploymentCancelRequested": "Deployment cancellation requested.",
		"stack.deploymentActive":          "Cancel or wait for the active deployment before deleting the stack.",
		"stack.invalidIdempotencyKey":     "Idempotency-Key must contain 8–128 letters, numbers, dots, dashes, underscores, or colons.",
		"stack.invalidAutomation":         "The automation configuration is invalid.",
		"stack.automationNotFound":        "Automation not found.",
		"stack.sourceSaved":               "Git source saved and webhook credentials rotated.",
		"stack.sourceNotFound":            "Git source not found.",
		"stack.webhookNotFound":           "Webhook subscription not found.",
		"stack.backupNotFound":            "Backup schedule not found.",
		"stack.invalidDeveloperPlatform":  "The developer platform configuration is invalid.",
		"stack.catalogNotFound":           "Catalog template not found.",
		"stack.catalogUpgradeMismatch":    "The stack was not installed from this catalog template.",
		"stack.taskNotFound":              "Scheduled task not found.",
		"stack.taskRunNotFound":           "Task run not found.",
		"stack.taskAlreadyFinished":       "The task run has already finished.",
		"stack.taskAlreadyActive":         "The scheduled task already has an active run.",
		"stack.taskServiceNotFound":       "The selected service was not found in the stack configuration.",
		"stack.buildNotConfigured":        "Source build is not configured for this stack.",
		"stack.routeAdminOnly":            "Only administrators can manage domains and the edge proxy.",
		"stack.routeNotFound":             "Route not found.",
		"stack.routeDuplicate":            "The domain is already used by another route.",
		"stack.routeTargetNotPublished":   "The route must target a published host port of the selected service.",
		"stack.invalidAction":             "The stack action is invalid.",
		"stack.invalidDeployOption":       "The deploy option is invalid.",
		"stack.rollbackFailed":            "Unable to roll back the Docker stack.",
		"stack.rollbackDeployed":          "Selected version rolled back and deployed.",
		"stack.rollbackSelected":          "Selected configuration version activated.",
		"stack.deleteFailed":              "Unable to delete the Docker stack.",
		"stack.deleted":                   "Stack removed; named volumes were retained to prevent data loss.",
		"stack.invalidImportKey":          "The Compose project key is invalid.",
		"stack.projectMissing":            "Docker no longer detects the Compose project.",
		"stack.projectPathMissing":        "Docker did not provide Compose file paths for this project.",
		"stack.importFailed":              "Unable to import the Compose project into Remotee.",
		"stack.alreadyManaged":            "This project is already managed in Remotee.",
		"stack.imported":                  "The running application was imported into Remotee without restarting it.",
		"stack.composeUnavailable":        "Docker Compose CLI is not available on the server.",
		"stack.runtimeUnavailable":        "Unable to read Docker Compose runtime status.",
		"stack.composeFailed":             "Docker Compose could not complete the operation.",
		"stack.discoveredDescription":     "Docker Compose detected this stack, but it has not been imported into Remotee.",
		"stack.importDescription":         "Compose application detected and imported from Docker runtime.",
		"stack.scopeDenied":               "You cannot create a resource in the selected project or target.",
		"stack.namingBoundary":            "The stack key must begin with the environment naming prefix.",
		"stack.invalidScaleConfig":        "The project, environment, or server configuration is invalid.",
		"stack.projectAdminOnly":          "Only project administrators can perform this action.",
		"stack.projectDuplicate":          "The project key already exists.",
		"stack.environmentDuplicate":      "The environment key already exists in the project.",
		"stack.memberNotFound":            "Project member not found.",
		"stack.projectNeedsAdmin":         "A project must always have at least one administrator.",
		"stack.serverAdminOnly":           "Only system administrators can manage Docker targets.",
		"stack.serverNotFound":            "Docker target not found.",
		"stack.serverDuplicate":           "The Docker target key already exists.",
		"stack.serverInUse":               "The Docker target is still used by a stack.",
		"stack.scaleResourceNotFound":     "Project, environment, or server not found.",
		"stack.invalidPreviewPolicy":      "The preview policy is invalid.",
		"stack.previewLocalOnly":          "Preview environments currently support only the local Docker target.",
		"stack.previewNeedsBuild":         "Configure a source build before enabling preview environments.",
		"stack.terminalLocalOnly":         "The container terminal currently supports only the local Docker target.",
		"stack.invalidTerminal":           "The terminal service or command is invalid.",
		"stack.importNote":                "Imported configuration from the running project",
	},
}

type languagePreference struct {
	language Language
	quality  float64
	order    int
}

func Resolve(acceptLanguage string) Language {
	preferences := make([]languagePreference, 0, 4)
	for order, part := range strings.Split(acceptLanguage, ",") {
		fields := strings.Split(strings.TrimSpace(part), ";")
		language := normalize(fields[0])
		if language == "" {
			continue
		}
		quality := 1.0
		for _, parameter := range fields[1:] {
			name, value, found := strings.Cut(strings.TrimSpace(parameter), "=")
			if !found || !strings.EqualFold(name, "q") {
				continue
			}
			parsed, err := strconv.ParseFloat(value, 64)
			if err != nil || parsed < 0 || parsed > 1 {
				quality = 0
			} else {
				quality = parsed
			}
		}
		if quality > 0 {
			preferences = append(preferences, languagePreference{language: language, quality: quality, order: order})
		}
	}
	sort.SliceStable(preferences, func(i, j int) bool {
		if preferences[i].quality == preferences[j].quality {
			return preferences[i].order < preferences[j].order
		}
		return preferences[i].quality > preferences[j].quality
	})
	if len(preferences) > 0 {
		return preferences[0].language
	}
	return Vietnamese
}

func RequestLanguage(r *http.Request) Language {
	if r == nil {
		return Vietnamese
	}
	return Resolve(r.Header.Get("Accept-Language"))
}

func Text(r *http.Request, key string) string {
	return TextFor(RequestLanguage(r), key)
}

func TextFor(language Language, key string) string {
	if translated := messages[language][key]; translated != "" {
		return translated
	}
	if translated := messages[Vietnamese][key]; translated != "" {
		return translated
	}
	return key
}

func normalize(value string) Language {
	value = strings.ToLower(strings.TrimSpace(value))
	if separator := strings.IndexAny(value, "-_"); separator >= 0 {
		value = value[:separator]
	}
	switch value {
	case string(English):
		return English
	case string(Vietnamese):
		return Vietnamese
	default:
		return ""
	}
}

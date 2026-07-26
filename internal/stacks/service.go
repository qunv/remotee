package stacks

import (
	"context"
	"net/http"
	"sort"
	"strconv"
	"strings"

	"github.com/qunv/server-manager/remotee/internal/access"
	"github.com/qunv/server-manager/remotee/internal/platform/config"
	"github.com/qunv/server-manager/remotee/internal/platform/httpx"
)

type Auditor interface {
	Write(context.Context, int64, string, string, any)
}

type Service struct {
	repository *Repository
	compose    *ComposeManager
	engine     Engine
	audit      Auditor
	readOnly   bool
}

func NewService(repository *Repository, compose *ComposeManager, engine Engine, audit Auditor, cfg config.DockerConfig) *Service {
	return &Service{repository: repository, compose: compose, engine: engine, audit: audit, readOnly: cfg.ReadOnly}
}

func (s *Service) Register(mux *http.ServeMux, authorize func(httpx.Handler, bool) http.Handler) {
	mux.Handle("GET /api/docker/stacks", authorize(s.list, false))
	mux.Handle("POST /api/docker/stacks", authorize(s.create, false))
	mux.Handle("POST /api/docker/stacks/import", authorize(s.importStack, false))
	mux.Handle("GET /api/docker/stacks/{id}", authorize(s.detail, false))
	mux.Handle("PUT /api/docker/stacks/{id}", authorize(s.update, false))
	mux.Handle("DELETE /api/docker/stacks/{id}", authorize(s.delete, false))
	mux.Handle("POST /api/docker/stacks/{id}/actions/{action}", authorize(s.action, false))
	mux.Handle("GET /api/docker/stacks/{id}/logs", authorize(s.logs, false))
	mux.Handle("POST /api/docker/stacks/{id}/versions/{versionId}/rollback", authorize(s.rollback, false))
}

func (s *Service) requireMutation(r *http.Request) (access.Principal, error) {
	principal, _ := access.PrincipalFrom(r.Context())
	if !principal.Role.OperateDocker() {
		return access.Principal{}, httpx.Forbidden("Vai trò hiện tại không được quản lý Docker Compose.")
	}
	if s.readOnly || s.engine.ReadOnly() {
		return access.Principal{}, httpx.Forbidden("Docker đang ở chế độ chỉ đọc.")
	}
	return principal, nil
}

func parsePathID(r *http.Request, name string) (int64, error) {
	value, err := strconv.ParseInt(r.PathValue(name), 10, 64)
	if err != nil || value <= 0 {
		return 0, httpx.NotFound("Không tìm thấy stack.")
	}
	return value, nil
}

func validatePayload(input stackPayloadInput, creating bool) (StackPayload, bool, error) {
	if input.Name == nil || input.ComposeYAML == nil || *input.Name == "" || len(*input.Name) > 100 ||
		*input.ComposeYAML == "" || len(*input.ComposeYAML) > 1<<20 {
		return StackPayload{}, false, httpx.BadRequest("Mã, tên, mô tả hoặc compose.yaml không hợp lệ.")
	}
	key := ""
	if creating {
		if input.Key == nil || !validStackKey(*input.Key) {
			return StackPayload{}, false, httpx.BadRequest("Mã, tên, mô tả hoặc compose.yaml không hợp lệ.")
		}
		key = *input.Key
	}
	description := valueOrEmpty(input.Description)
	note := valueOrEmpty(input.Note)
	if len(description) > 2000 || len(note) > 200 {
		return StackPayload{}, false, httpx.BadRequest("Mã, tên, mô tả hoặc compose.yaml không hợp lệ.")
	}
	environment := input.Environment
	if environment == nil {
		environment = map[string]string{}
	}
	secrets := input.Secrets
	if secrets == nil {
		secrets = map[string]string{}
	}
	if err := validateStringMap("environment", environment, 300, 16384); err != nil {
		return StackPayload{}, false, err
	}
	if err := validateStringMap("secrets", secrets, 100, 65536); err != nil {
		return StackPayload{}, false, err
	}
	deploy := creating
	if input.Deploy != nil {
		deploy = *input.Deploy
	}
	return StackPayload{Key: key, Name: *input.Name, Description: description, ComposeYAML: *input.ComposeYAML,
		Environment: environment, Secrets: secrets, Note: note, Deploy: &deploy}, deploy, nil
}

type stackPayloadInput struct {
	Key         *string           `json:"key"`
	Name        *string           `json:"name"`
	Description *string           `json:"description"`
	ComposeYAML *string           `json:"composeYaml"`
	Environment map[string]string `json:"environment"`
	Secrets     map[string]string `json:"secrets"`
	Note        *string           `json:"note"`
	Deploy      *bool             `json:"deploy"`
}

func validateStringMap(name string, values map[string]string, maximumItems, maximumValueBytes int) error {
	if len(values) > maximumItems {
		return httpx.BadRequest(name + " không hợp lệ.")
	}
	for _, value := range values {
		if len(value) > maximumValueBytes {
			return httpx.BadRequest(name + " chứa giá trị không hợp lệ.")
		}
	}
	return nil
}

func valueOrEmpty(value *string) string {
	if value == nil {
		return ""
	}
	return *value
}

func mergeSecrets(submitted, existing map[string]string) map[string]string {
	output := map[string]string{}
	for name, value := range submitted {
		switch {
		case value == keepSecretMarker:
			if current, ok := existing[name]; ok {
				output[name] = current
			}
		default:
			output[name] = value
		}
	}
	return output
}

func maskedSecrets(secrets map[string]string) (map[string]string, []string) {
	masked := make(map[string]string, len(secrets))
	names := make([]string, 0, len(secrets))
	for name := range secrets {
		masked[name] = keepSecretMarker
		names = append(names, name)
	}
	sort.Strings(names)
	return masked, names
}

func (s *Service) writeAudit(ctx context.Context, actorID int64, action, target string, details any) {
	if s.audit != nil {
		s.audit.Write(ctx, actorID, action, target, details)
	}
}

func databaseError(message string, err error) error {
	return &httpx.Error{Status: http.StatusInternalServerError, Message: message, Cause: err}
}

func composeError(status int, err error) error {
	message := strings.TrimSpace(err.Error())
	if message == "" {
		message = "Docker Compose không thể hoàn tất thao tác."
	}
	return &httpx.Error{Status: status, Message: message, Cause: err}
}

func boolValue(value *bool, fallback bool) bool {
	if value == nil {
		return fallback
	}
	return *value
}

func notFoundStack() error { return httpx.NotFound("Không tìm thấy stack.") }

func parseTail(value string) int {
	if value == "" {
		return 400
	}
	parsed, err := strconv.Atoi(value)
	if err != nil {
		return 400
	}
	return parsed
}

func ensureAction(value string) error {
	switch value {
	case "start", "stop", "restart", "rebuild", "pull", "redeploy", "down":
		return nil
	default:
		return httpx.BadRequest("Thao tác stack không hợp lệ.")
	}
}

func operationDetails(stack Stack, action string) map[string]any {
	return map[string]any{"stackId": stack.ID, "version": stack.VersionNumber, "action": action}
}

func parseVersionID(r *http.Request) (int64, error) {
	value, err := strconv.ParseInt(r.PathValue("versionId"), 10, 64)
	if err != nil || value <= 0 {
		return 0, httpx.NotFound("Không tìm thấy phiên bản stack.")
	}
	return value, nil
}

package stacks

import (
	"net/http"

	"github.com/qunv/server-manager/remotee/internal/access"
	"github.com/qunv/server-manager/remotee/internal/platform/httpx"
)

func (s *Service) create(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireMutation(r)
	if err != nil {
		return err
	}
	var input stackPayloadInput
	if err := httpx.DecodeJSON(r, 4<<20, &input); err != nil {
		return httpx.BadRequest("Dữ liệu stack không hợp lệ.")
	}
	payload, deploy, err := validatePayload(input, true)
	if err != nil {
		return err
	}
	validation, err := s.compose.Validate(r.Context(), payload.Key, payload.ComposeYAML, payload.Environment, payload.Secrets, principal.Role == access.RoleAdmin)
	if err != nil {
		return httpx.BadRequest(err.Error())
	}
	stack, created, err := s.repository.Create(r.Context(), payload, validation.Config, principal.ID)
	if err != nil {
		return databaseError("Không thể lưu Docker stack.", err)
	}
	if !created {
		return httpx.Conflict("Mã stack đã tồn tại.")
	}
	operation := ""
	if deploy {
		if _, err := s.compose.Materialize(r.Context(), stack.Key, stack.ComposeYAML, stack.Environment, stack.Secrets); err != nil {
			return composeError(http.StatusInternalServerError, err)
		}
		operation, err = s.compose.Action(r.Context(), stack.Key, "start")
		if err != nil {
			return composeError(http.StatusBadGateway, err)
		}
		if err := s.repository.MarkDeployed(r.Context(), stack.ID, stack.CurrentVersionID); err != nil {
			return databaseError("Đã deploy stack nhưng không thể cập nhật trạng thái phiên bản.", err)
		}
	}
	details := map[string]any{"stackId": stack.ID, "version": stack.VersionNumber, "deployed": deploy}
	s.writeAudit(r.Context(), principal.ID, "docker.stack.create", stack.Key, details)
	output := map[string]any{
		"ok": true, "id": stack.ID, "key": stack.Key, "version": stack.VersionNumber,
		"deployed": deploy, "message": map[bool]string{true: "Đã tạo và deploy stack.", false: "Đã lưu stack."}[deploy],
	}
	if operation != "" {
		output["output"] = operation
	}
	return httpx.JSON(w, http.StatusCreated, output)
}

func (s *Service) update(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireMutation(r)
	if err != nil {
		return err
	}
	id, err := parsePathID(r, "id")
	if err != nil {
		return err
	}
	existing, ok, err := s.repository.Find(r.Context(), id)
	if err != nil {
		return databaseError("Không thể đọc Docker stack.", err)
	}
	if !ok {
		return notFoundStack()
	}
	var input stackPayloadInput
	if err := httpx.DecodeJSON(r, 4<<20, &input); err != nil {
		return httpx.BadRequest("Dữ liệu stack không hợp lệ.")
	}
	payload, deploy, err := validatePayload(input, false)
	if err != nil {
		return err
	}
	payload.Key = existing.Key
	payload.Secrets = mergeSecrets(payload.Secrets, existing.Secrets)
	validation, err := s.compose.Validate(r.Context(), existing.Key, payload.ComposeYAML, payload.Environment, payload.Secrets, principal.Role == access.RoleAdmin)
	if err != nil {
		return httpx.BadRequest(err.Error())
	}
	stack, updated, err := s.repository.CreateVersion(r.Context(), id, payload, validation.Config, principal.ID)
	if err != nil {
		return databaseError("Không thể tạo phiên bản stack.", err)
	}
	if !updated {
		return httpx.NotFound("Stack không còn tồn tại.")
	}
	if deploy {
		if _, err := s.compose.Materialize(r.Context(), stack.Key, stack.ComposeYAML, stack.Environment, stack.Secrets); err != nil {
			return composeError(http.StatusInternalServerError, err)
		}
		if _, err := s.compose.Action(r.Context(), stack.Key, "start"); err != nil {
			return composeError(http.StatusBadGateway, err)
		}
		if err := s.repository.MarkDeployed(r.Context(), stack.ID, stack.CurrentVersionID); err != nil {
			return databaseError("Đã deploy stack nhưng không thể cập nhật trạng thái phiên bản.", err)
		}
	}
	details := map[string]any{"stackId": stack.ID, "version": stack.VersionNumber, "deployed": deploy}
	s.writeAudit(r.Context(), principal.ID, "docker.stack.version.create", stack.Key, details)
	message := "Đã lưu phiên bản cấu hình mới."
	if deploy {
		message = "Đã lưu phiên bản mới và deploy stack."
	}
	return httpx.OK(w, map[string]any{
		"ok": true, "id": stack.ID, "version": stack.VersionNumber, "deployed": deploy, "message": message,
	})
}

func (s *Service) action(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireMutation(r)
	if err != nil {
		return err
	}
	id, err := parsePathID(r, "id")
	if err != nil {
		return err
	}
	action := r.PathValue("action")
	if err := ensureAction(action); err != nil {
		return err
	}
	stack, ok, err := s.repository.Find(r.Context(), id)
	if err != nil {
		return databaseError("Không thể đọc Docker stack.", err)
	}
	if !ok {
		return notFoundStack()
	}
	if action == "start" || action == "rebuild" || action == "redeploy" {
		if _, err := s.compose.Materialize(r.Context(), stack.Key, stack.ComposeYAML, stack.Environment, stack.Secrets); err != nil {
			return composeError(http.StatusInternalServerError, err)
		}
	}
	output, err := s.compose.Action(r.Context(), stack.Key, action)
	if err != nil {
		return composeError(http.StatusBadGateway, err)
	}
	if action == "start" || action == "rebuild" || action == "redeploy" {
		if err := s.repository.MarkDeployed(r.Context(), stack.ID, stack.CurrentVersionID); err != nil {
			return databaseError("Đã deploy stack nhưng không thể cập nhật trạng thái phiên bản.", err)
		}
	}
	s.writeAudit(r.Context(), principal.ID, "docker.stack."+action, stack.Key, operationDetails(stack, action))
	return httpx.OK(w, map[string]any{
		"ok": true, "message": "Docker Compose đã hoàn tất thao tác " + action + ".", "output": output,
	})
}

type rollbackInput struct {
	Deploy *bool `json:"deploy"`
}

func (s *Service) rollback(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireMutation(r)
	if err != nil {
		return err
	}
	stackID, err := parsePathID(r, "id")
	if err != nil {
		return err
	}
	versionID, err := parseVersionID(r)
	if err != nil {
		return err
	}
	var input rollbackInput
	if r.ContentLength != 0 {
		if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil {
			return httpx.BadRequest("Tuỳ chọn deploy không hợp lệ.")
		}
	}
	deploy := boolValue(input.Deploy, true)
	stack, ok, err := s.repository.Activate(r.Context(), stackID, versionID)
	if err != nil {
		return databaseError("Không thể rollback Docker stack.", err)
	}
	if !ok {
		return httpx.NotFound("Không tìm thấy phiên bản stack.")
	}
	if deploy {
		if _, err := s.compose.Materialize(r.Context(), stack.Key, stack.ComposeYAML, stack.Environment, stack.Secrets); err != nil {
			return composeError(http.StatusInternalServerError, err)
		}
		if _, err := s.compose.Action(r.Context(), stack.Key, "start"); err != nil {
			return composeError(http.StatusBadGateway, err)
		}
		if err := s.repository.MarkDeployed(r.Context(), stack.ID, stack.CurrentVersionID); err != nil {
			return databaseError("Đã deploy stack nhưng không thể cập nhật trạng thái phiên bản.", err)
		}
	}
	details := map[string]any{"stackId": stack.ID, "version": stack.VersionNumber, "deployed": deploy}
	s.writeAudit(r.Context(), principal.ID, "docker.stack.rollback", stack.Key, details)
	message := "Đã chọn lại phiên bản cấu hình."
	if deploy {
		message = "Đã rollback và deploy phiên bản đã chọn."
	}
	return httpx.OK(w, map[string]any{"ok": true, "version": stack.VersionNumber, "deployed": deploy, "message": message})
}

func (s *Service) delete(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireMutation(r)
	if err != nil {
		return err
	}
	id, err := parsePathID(r, "id")
	if err != nil {
		return err
	}
	stack, ok, err := s.repository.Find(r.Context(), id)
	if err != nil {
		return databaseError("Không thể đọc Docker stack.", err)
	}
	if !ok {
		return notFoundStack()
	}
	if stack.DeployedVersionID != 0 {
		if _, err := s.compose.Action(r.Context(), stack.Key, "down"); err != nil {
			return composeError(http.StatusBadGateway, err)
		}
	}
	deleted, err := s.repository.Delete(r.Context(), stack.ID)
	if err != nil {
		return databaseError("Không thể xoá Docker stack.", err)
	}
	if !deleted {
		return httpx.NotFound("Stack không còn tồn tại.")
	}
	if err := s.compose.RemoveProjectFiles(stack.Key); err != nil {
		return composeError(http.StatusInternalServerError, err)
	}
	details := map[string]any{"stackId": stack.ID, "volumesRetained": true}
	s.writeAudit(r.Context(), principal.ID, "docker.stack.delete", stack.Key, details)
	return httpx.OK(w, map[string]any{
		"ok": true, "message": "Đã gỡ stack; named volume được giữ lại để tránh mất dữ liệu.",
	})
}

func (s *Service) importStack(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireMutation(r)
	if err != nil {
		return err
	}
	var input struct {
		Key string `json:"key"`
	}
	if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil || !validStackKey(input.Key) {
		return httpx.BadRequest("Mã project Compose không hợp lệ.")
	}
	runtime, err := dockerRuntime(r.Context(), s.engine)
	if err != nil {
		return httpx.ServiceUnavailable("Docker daemon không phản hồi.", err)
	}
	discovered := runtime[input.Key]
	if discovered == nil {
		return httpx.NotFound("Project Compose không còn được Docker phát hiện.")
	}
	if discovered.WorkingDirectory == "" || len(discovered.ConfigFiles) == 0 {
		return httpx.BadRequest("Docker không cung cấp đường dẫn file Compose của project này.")
	}
	project, err := s.compose.LoadDiscovered(r.Context(), input.Key, discovered.WorkingDirectory, discovered.ConfigFiles)
	if err != nil {
		return httpx.BadRequest(err.Error())
	}
	validation, err := s.compose.Validate(r.Context(), input.Key, project.ComposeYAML, project.Environment, map[string]string{}, principal.Role == access.RoleAdmin)
	if err != nil {
		return httpx.BadRequest(err.Error())
	}
	payload := StackPayload{
		Key: input.Key, Name: input.Key,
		Description: "Ứng dụng Compose được phát hiện và nhập từ Docker runtime.",
		ComposeYAML: project.ComposeYAML, Environment: project.Environment, Secrets: map[string]string{},
		Note: "Nhập cấu hình từ project đang chạy",
	}
	if _, err := s.compose.Materialize(r.Context(), input.Key, payload.ComposeYAML, payload.Environment, payload.Secrets); err != nil {
		return composeError(http.StatusInternalServerError, err)
	}
	stack, created, err := s.repository.Create(r.Context(), payload, validation.Config, principal.ID)
	if err != nil {
		return databaseError("Không thể nhập project Compose vào Server Manager.", err)
	}
	if !created {
		return httpx.Conflict("Project này đã được quản lý trong Server Manager.")
	}
	if err := s.repository.MarkDeployed(r.Context(), stack.ID, stack.CurrentVersionID); err != nil {
		return databaseError("Đã lưu stack nhưng không thể đánh dấu phiên bản đang deploy.", err)
	}
	details := map[string]any{
		"stackId": stack.ID, "sourceDirectory": project.WorkingDirectory,
		"configFileCount": len(project.ConfigFiles), "deployed": true,
	}
	s.writeAudit(r.Context(), principal.ID, "docker.stack.import", stack.Key, details)
	return httpx.JSON(w, http.StatusCreated, map[string]any{
		"ok": true, "id": stack.ID, "key": stack.Key, "deployed": true,
		"message": "Đã nhập ứng dụng đang chạy vào Server Manager mà không restart.",
	})
}

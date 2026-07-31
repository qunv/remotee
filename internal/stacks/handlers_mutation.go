package stacks

import (
	"net/http"

	"github.com/qunv/remotee/internal/access"
	"github.com/qunv/remotee/internal/platform/httpx"
	platformi18n "github.com/qunv/remotee/internal/platform/i18n"
)

func (s *Service) create(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireMutation(r)
	if err != nil {
		return err
	}
	var input stackPayloadInput
	if err := httpx.DecodeJSON(r, 4<<20, &input); err != nil {
		return httpx.BadRequest(platformi18n.Text(r, "stack.invalidData"))
	}
	payload, deploy, err := validatePayload(r, input, true)
	if err != nil {
		return err
	}
	validation, err := s.compose.Validate(r.Context(), payload.Key, payload.ComposeYAML, payload.Environment, payload.Secrets, principal.Role == access.RoleAdmin)
	if err != nil {
		return httpx.BadRequest(err.Error())
	}
	stack, created, err := s.repository.Create(r.Context(), payload, validation.Config, principal.ID)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	if !created {
		return httpx.Conflict(platformi18n.Text(r, "stack.duplicate"))
	}
	operation := ""
	if deploy {
		if _, err := s.compose.Materialize(r.Context(), stack.Key, stack.ComposeYAML, stack.Environment, stack.Secrets); err != nil {
			return composeError(r, http.StatusInternalServerError, err)
		}
		operation, err = s.compose.Action(r.Context(), stack.Key, "start")
		if err != nil {
			return composeError(r, http.StatusBadGateway, err)
		}
		if err := s.repository.MarkDeployed(r.Context(), stack.ID, stack.CurrentVersionID); err != nil {
			return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
		}
	}
	details := map[string]any{"stackId": stack.ID, "version": stack.VersionNumber, "deployed": deploy}
	s.writeAudit(r.Context(), principal.ID, "docker.stack.create", stack.Key, details)
	output := map[string]any{
		"ok": true, "id": stack.ID, "key": stack.Key, "version": stack.VersionNumber,
		"deployed": deploy, "message": map[bool]string{true: platformi18n.Text(r, "stack.createDeployed"), false: platformi18n.Text(r, "stack.createSaved")}[deploy],
		"messageKey": map[bool]string{true: "stack.createDeployed", false: "stack.createSaved"}[deploy],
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
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	if !ok {
		return notFoundStack(r)
	}
	var input stackPayloadInput
	if err := httpx.DecodeJSON(r, 4<<20, &input); err != nil {
		return httpx.BadRequest(platformi18n.Text(r, "stack.invalidData"))
	}
	payload, deploy, err := validatePayload(r, input, false)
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
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	if !updated {
		return httpx.NotFound(platformi18n.Text(r, "stack.notFound"))
	}
	if deploy {
		if _, err := s.compose.Materialize(r.Context(), stack.Key, stack.ComposeYAML, stack.Environment, stack.Secrets); err != nil {
			return composeError(r, http.StatusInternalServerError, err)
		}
		if _, err := s.compose.Action(r.Context(), stack.Key, "start"); err != nil {
			return composeError(r, http.StatusBadGateway, err)
		}
		if err := s.repository.MarkDeployed(r.Context(), stack.ID, stack.CurrentVersionID); err != nil {
			return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
		}
	}
	details := map[string]any{"stackId": stack.ID, "version": stack.VersionNumber, "deployed": deploy}
	s.writeAudit(r.Context(), principal.ID, "docker.stack.version.create", stack.Key, details)
	messageKey := "stack.updateSaved"
	if deploy {
		messageKey = "stack.updateDeployed"
	}
	message := platformi18n.Text(r, messageKey)
	return httpx.OK(w, map[string]any{
		"ok": true, "id": stack.ID, "version": stack.VersionNumber, "deployed": deploy, "message": message, "messageKey": messageKey,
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
	if err := ensureAction(r, action); err != nil {
		return err
	}
	stack, ok, err := s.repository.Find(r.Context(), id)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	if !ok {
		return notFoundStack(r)
	}
	if action == "start" || action == "rebuild" || action == "redeploy" {
		if _, err := s.compose.Materialize(r.Context(), stack.Key, stack.ComposeYAML, stack.Environment, stack.Secrets); err != nil {
			return composeError(r, http.StatusInternalServerError, err)
		}
	}
	output, err := s.compose.Action(r.Context(), stack.Key, action)
	if err != nil {
		return composeError(r, http.StatusBadGateway, err)
	}
	if action == "start" || action == "rebuild" || action == "redeploy" {
		if err := s.repository.MarkDeployed(r.Context(), stack.ID, stack.CurrentVersionID); err != nil {
			return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
		}
	}
	s.writeAudit(r.Context(), principal.ID, "docker.stack."+action, stack.Key, operationDetails(stack, action))
	return httpx.OK(w, map[string]any{
		"ok": true, "message": platformi18n.Text(r, "stack.actionComplete"), "messageKey": "stack.actionComplete", "output": output,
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
			return httpx.BadRequest(platformi18n.Text(r, "stack.invalidDeployOption"))
		}
	}
	deploy := boolValue(input.Deploy, true)
	stack, ok, err := s.repository.Activate(r.Context(), stackID, versionID)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.rollbackFailed"), err)
	}
	if !ok {
		return httpx.NotFound(platformi18n.Text(r, "stack.versionNotFound"))
	}
	if deploy {
		if _, err := s.compose.Materialize(r.Context(), stack.Key, stack.ComposeYAML, stack.Environment, stack.Secrets); err != nil {
			return composeError(r, http.StatusInternalServerError, err)
		}
		if _, err := s.compose.Action(r.Context(), stack.Key, "start"); err != nil {
			return composeError(r, http.StatusBadGateway, err)
		}
		if err := s.repository.MarkDeployed(r.Context(), stack.ID, stack.CurrentVersionID); err != nil {
			return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
		}
	}
	details := map[string]any{"stackId": stack.ID, "version": stack.VersionNumber, "deployed": deploy}
	s.writeAudit(r.Context(), principal.ID, "docker.stack.rollback", stack.Key, details)
	messageKey := "stack.rollbackSelected"
	if deploy {
		messageKey = "stack.rollbackDeployed"
	}
	return httpx.OK(w, map[string]any{"ok": true, "version": stack.VersionNumber, "deployed": deploy, "message": platformi18n.Text(r, messageKey), "messageKey": messageKey})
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
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	if !ok {
		return notFoundStack(r)
	}
	if stack.DeployedVersionID != 0 {
		if _, err := s.compose.Action(r.Context(), stack.Key, "down"); err != nil {
			return composeError(r, http.StatusBadGateway, err)
		}
	}
	deleted, err := s.repository.Delete(r.Context(), stack.ID)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.deleteFailed"), err)
	}
	if !deleted {
		return httpx.NotFound(platformi18n.Text(r, "stack.notFound"))
	}
	if err := s.compose.RemoveProjectFiles(stack.Key); err != nil {
		return composeError(r, http.StatusInternalServerError, err)
	}
	details := map[string]any{"stackId": stack.ID, "volumesRetained": true}
	s.writeAudit(r.Context(), principal.ID, "docker.stack.delete", stack.Key, details)
	return httpx.OK(w, map[string]any{
		"ok": true, "message": platformi18n.Text(r, "stack.deleted"), "messageKey": "stack.deleted",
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
		return httpx.BadRequest(platformi18n.Text(r, "stack.invalidImportKey"))
	}
	runtime, err := dockerRuntime(r.Context(), s.engine)
	if err != nil {
		return httpx.ServiceUnavailable(platformi18n.Text(r, "docker.daemonNoResponse"), err)
	}
	discovered := runtime[input.Key]
	if discovered == nil {
		return httpx.NotFound(platformi18n.Text(r, "stack.projectMissing"))
	}
	if discovered.WorkingDirectory == "" || len(discovered.ConfigFiles) == 0 {
		return httpx.BadRequest(platformi18n.Text(r, "stack.projectPathMissing"))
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
		Description: platformi18n.Text(r, "stack.importDescription"),
		ComposeYAML: project.ComposeYAML, Environment: project.Environment, Secrets: map[string]string{},
		Note: platformi18n.Text(r, "stack.importNote"),
	}
	if _, err := s.compose.Materialize(r.Context(), input.Key, payload.ComposeYAML, payload.Environment, payload.Secrets); err != nil {
		return composeError(r, http.StatusInternalServerError, err)
	}
	stack, created, err := s.repository.Create(r.Context(), payload, validation.Config, principal.ID)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.importFailed"), err)
	}
	if !created {
		return httpx.Conflict(platformi18n.Text(r, "stack.alreadyManaged"))
	}
	if err := s.repository.MarkDeployed(r.Context(), stack.ID, stack.CurrentVersionID); err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	details := map[string]any{
		"stackId": stack.ID, "sourceDirectory": project.WorkingDirectory,
		"configFileCount": len(project.ConfigFiles), "deployed": true,
	}
	s.writeAudit(r.Context(), principal.ID, "docker.stack.import", stack.Key, details)
	return httpx.JSON(w, http.StatusCreated, map[string]any{
		"ok": true, "id": stack.ID, "key": stack.Key, "deployed": true,
		"message": platformi18n.Text(r, "stack.imported"), "messageKey": "stack.imported",
	})
}

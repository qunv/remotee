package stacks

import (
	"net/http"
	"strings"

	"github.com/qunv/remotee/internal/access"
	"github.com/qunv/remotee/internal/platform/httpx"
	platformi18n "github.com/qunv/remotee/internal/platform/i18n"
)

func (s *Service) create(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireWritable(r)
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
	scope, err := s.repository.ResolveCreateScope(r.Context(), payload.ProjectID, payload.EnvironmentID, payload.ServerID, principal.ID, principal.Role == access.RoleAdmin)
	if err != nil {
		return httpx.Forbidden(platformi18n.Text(r, "stack.scopeDenied"))
	}
	if scope.NamingPrefix != "" && !strings.HasPrefix(payload.Key, scope.NamingPrefix+"-") {
		return httpx.BadRequest(platformi18n.Text(r, "stack.namingBoundary"))
	}
	payload.ProjectID, payload.EnvironmentID, payload.ServerID = scope.ProjectID, scope.EnvironmentID, scope.ServerID
	validation, err := s.targets.Validate(r.Context(), payload.ServerID, payload.Key, payload.ComposeYAML, payload.Environment, payload.Secrets, principal.Role == access.RoleAdmin)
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
	var deployment Deployment
	deploymentCreated := false
	if deploy {
		deployment, deploymentCreated, err = s.enqueueDeployment(r, stack, "create", principal.ID)
		if err != nil {
			return err
		}
	}
	details := stackAuditDetails(stack)
	details["deployRequested"] = deploy
	if deploy {
		details["deploymentId"] = deployment.ID
		details["reused"] = !deploymentCreated
	}
	s.writeAudit(r.Context(), principal.ID, "docker.stack.create", stack.Key, details)
	if deploy {
		output := queuedDeploymentResponse(deployment, deploymentCreated, platformi18n.Text(r, "stack.deploymentQueued"))
		output["id"], output["key"], output["version"] = stack.ID, stack.Key, stack.VersionNumber
		output["deployed"] = false
		return httpx.JSON(w, http.StatusAccepted, output)
	}
	return httpx.JSON(w, http.StatusCreated, map[string]any{
		"ok": true, "id": stack.ID, "key": stack.Key, "version": stack.VersionNumber,
		"deployed": false, "message": platformi18n.Text(r, "stack.createSaved"), "messageKey": "stack.createSaved",
	})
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
	validation, err := s.targets.Validate(r.Context(), existing.ServerID, existing.Key, payload.ComposeYAML, payload.Environment, payload.Secrets, principal.Role == access.RoleAdmin)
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
	var deployment Deployment
	deploymentCreated := false
	if deploy {
		deployment, deploymentCreated, err = s.enqueueDeployment(r, stack, "update", principal.ID)
		if err != nil {
			return err
		}
	}
	details := stackAuditDetails(stack)
	details["deployRequested"] = deploy
	if deploy {
		details["deploymentId"] = deployment.ID
		details["reused"] = !deploymentCreated
	}
	s.writeAudit(r.Context(), principal.ID, "docker.stack.version.create", stack.Key, details)
	if deploy {
		output := queuedDeploymentResponse(deployment, deploymentCreated, platformi18n.Text(r, "stack.deploymentQueued"))
		output["id"], output["version"], output["deployed"] = stack.ID, stack.VersionNumber, false
		return httpx.JSON(w, http.StatusAccepted, output)
	}
	return httpx.OK(w, map[string]any{
		"ok": true, "id": stack.ID, "version": stack.VersionNumber, "deployed": false,
		"message": platformi18n.Text(r, "stack.updateSaved"), "messageKey": "stack.updateSaved",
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
	if trackedDeploymentAction(action) {
		deployment, created, err := s.enqueueDeployment(r, stack, action, principal.ID)
		if err != nil {
			return err
		}
		details := operationDetails(stack, action)
		details["deploymentId"], details["reused"] = deployment.ID, !created
		s.writeAudit(r.Context(), principal.ID, "docker.stack."+action, stack.Key, details)
		return httpx.JSON(w, http.StatusAccepted, queuedDeploymentResponse(deployment, created, platformi18n.Text(r, "stack.deploymentQueued")))
	}
	output, err := s.targets.Action(r.Context(), stack.ServerID, stack.Key, action)
	if err != nil {
		return composeError(r, http.StatusBadGateway, err)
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
	var deployment Deployment
	deploymentCreated := false
	if deploy {
		deployment, deploymentCreated, err = s.enqueueDeployment(r, stack, "rollback", principal.ID)
		if err != nil {
			return err
		}
	}
	details := stackAuditDetails(stack)
	details["deployRequested"] = deploy
	if deploy {
		details["deploymentId"], details["reused"] = deployment.ID, !deploymentCreated
	}
	s.writeAudit(r.Context(), principal.ID, "docker.stack.rollback", stack.Key, details)
	if deploy {
		output := queuedDeploymentResponse(deployment, deploymentCreated, platformi18n.Text(r, "stack.deploymentQueued"))
		output["version"], output["deployed"] = stack.VersionNumber, false
		return httpx.JSON(w, http.StatusAccepted, output)
	}
	return httpx.OK(w, map[string]any{
		"ok": true, "version": stack.VersionNumber, "deployed": false,
		"message": platformi18n.Text(r, "stack.rollbackSelected"), "messageKey": "stack.rollbackSelected",
	})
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
	active, err := s.repository.HasActiveDeployment(r.Context(), stack.ID)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	if active {
		return httpx.Conflict(platformi18n.Text(r, "stack.deploymentActive"))
	}
	if stack.DeployedVersionID != 0 {
		if _, err := s.targets.Action(r.Context(), stack.ServerID, stack.Key, "down"); err != nil {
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
	if err := s.targets.RemoveProjectFiles(r.Context(), stack.ServerID, stack.Key); err != nil {
		return composeError(r, http.StatusInternalServerError, err)
	}
	details := stackAuditDetails(stack)
	details["volumesRetained"] = true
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
	scope, err := s.repository.ResolveCreateScope(r.Context(), 0, 0, 0, principal.ID, principal.Role == access.RoleAdmin)
	if err != nil {
		return httpx.Forbidden(platformi18n.Text(r, "stack.scopeDenied"))
	}
	validation, err := s.targets.Validate(r.Context(), scope.ServerID, input.Key, project.ComposeYAML, project.Environment, map[string]string{}, principal.Role == access.RoleAdmin)
	if err != nil {
		return httpx.BadRequest(err.Error())
	}
	payload := StackPayload{
		ProjectID: scope.ProjectID, EnvironmentID: scope.EnvironmentID, ServerID: scope.ServerID,
		Key: input.Key, Name: input.Key,
		Description: platformi18n.Text(r, "stack.importDescription"),
		ComposeYAML: project.ComposeYAML, Environment: project.Environment, Secrets: map[string]string{},
		Note: platformi18n.Text(r, "stack.importNote"),
	}
	if _, err := s.targets.Materialize(r.Context(), scope.ServerID, input.Key, payload.ComposeYAML, payload.Environment, payload.Secrets); err != nil {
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
	details := stackAuditDetails(stack)
	details["sourceDirectory"] = project.WorkingDirectory
	details["configFileCount"] = len(project.ConfigFiles)
	details["deployed"] = true
	s.writeAudit(r.Context(), principal.ID, "docker.stack.import", stack.Key, details)
	return httpx.JSON(w, http.StatusCreated, map[string]any{
		"ok": true, "id": stack.ID, "key": stack.Key, "deployed": true,
		"message": platformi18n.Text(r, "stack.imported"), "messageKey": "stack.imported",
	})
}

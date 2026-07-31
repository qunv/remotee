package dockerops

import (
	"context"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/qunv/remotee/internal/access"
	platformdocker "github.com/qunv/remotee/internal/platform/docker"
	"github.com/qunv/remotee/internal/platform/httpx"
	platformi18n "github.com/qunv/remotee/internal/platform/i18n"
	"github.com/qunv/remotee/internal/validation"
)

type createContainerInput struct {
	Name          string          `json:"name"`
	Image         string          `json:"image"`
	Command       string          `json:"command"`
	Environment   []string        `json:"environment"`
	Ports         []containerPort `json:"ports"`
	RestartPolicy string          `json:"restartPolicy"`
	Start         *bool           `json:"start"`
}

type containerPort struct {
	HostPort      int    `json:"hostPort"`
	ContainerPort int    `json:"containerPort"`
	Protocol      string `json:"protocol"`
}

type createContainerResponse struct {
	ID       string   `json:"Id"`
	Warnings []string `json:"Warnings"`
}

func (s *Service) createContainer(w http.ResponseWriter, r *http.Request) error {
	principal, _ := access.PrincipalFrom(r.Context())
	if !principal.Role.OperateDocker() {
		return httpx.Forbidden(platformi18n.Text(r, "docker.roleCreateDenied"))
	}
	if s.engine.ReadOnly() {
		return httpx.Forbidden(platformi18n.Text(r, "docker.readOnly"))
	}

	var input createContainerInput
	if err := httpx.DecodeJSON(r, 2<<20, &input); err != nil {
		return httpx.BadRequest(platformi18n.Text(r, "docker.invalidContainer"))
	}
	input.Name = strings.TrimSpace(input.Name)
	input.Image = strings.TrimSpace(input.Image)
	if !validation.ContainerName(input.Name) || !validation.ImageReference(input.Image) {
		return httpx.BadRequest(platformi18n.Text(r, "docker.invalidContainer"))
	}
	if len(input.Command) > 4096 {
		return httpx.BadRequest(platformi18n.Text(r, "docker.invalidCommand"))
	}
	if len(input.Environment) > 100 {
		return httpx.BadRequest(platformi18n.Text(r, "docker.invalidEnvironment"))
	}
	for _, variable := range input.Environment {
		if !validation.Environment(variable) {
			return httpx.BadRequest(platformi18n.Text(r, "docker.invalidEnvironmentVar"))
		}
	}
	if len(input.Ports) > 100 {
		return httpx.BadRequest(platformi18n.Text(r, "docker.invalidPorts"))
	}

	exposedPorts := map[string]any{}
	portBindings := map[string][]map[string]string{}
	for _, port := range input.Ports {
		protocol := port.Protocol
		if protocol == "" {
			protocol = "tcp"
		}
		if port.HostPort < 1 || port.HostPort > 65535 || port.ContainerPort < 1 ||
			port.ContainerPort > 65535 || (protocol != "tcp" && protocol != "udp") {
			return httpx.BadRequest(platformi18n.Text(r, "docker.invalidPort"))
		}
		key := strings.Join([]string{strconvItoa(port.ContainerPort), protocol}, "/")
		exposedPorts[key] = map[string]any{}
		portBindings[key] = append(portBindings[key], map[string]string{
			"HostIp": "0.0.0.0", "HostPort": strconvItoa(port.HostPort),
		})
	}

	restartPolicy := input.RestartPolicy
	if restartPolicy == "" {
		restartPolicy = "no"
	}
	switch restartPolicy {
	case "no", "always", "unless-stopped", "on-failure":
	default:
		return httpx.BadRequest(platformi18n.Text(r, "docker.invalidRestartPolicy"))
	}
	shouldStart := true
	if input.Start != nil {
		shouldStart = *input.Start
	}

	hostConfig := map[string]any{
		"RestartPolicy": map[string]any{"Name": restartPolicy, "MaximumRetryCount": 0},
	}
	configuration := map[string]any{
		"Image":      input.Image,
		"HostConfig": hostConfig,
	}
	if input.Command != "" {
		configuration["Entrypoint"] = []string{"/bin/sh", "-c"}
		configuration["Cmd"] = []string{input.Command}
	}
	if len(input.Environment) > 0 {
		configuration["Env"] = input.Environment
	}
	if len(exposedPorts) > 0 {
		configuration["ExposedPorts"] = exposedPorts
		hostConfig["PortBindings"] = portBindings
	}

	var created createContainerResponse
	if err := s.engine.Do(r.Context(), http.MethodPost, "/containers/create", url.Values{"name": []string{input.Name}}, configuration, &created); err != nil {
		return dockerOperationError(r, err)
	}
	if created.ID == "" {
		return &httpx.Error{Status: http.StatusBadGateway, Message: platformi18n.Text(r, "docker.invalidCreateResult")}
	}

	started := false
	warning := ""
	if shouldStart {
		startCtx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
		err := s.engine.Do(startCtx, http.MethodPost, "/containers/"+platformdocker.EscapeID(created.ID)+"/start", nil, nil, nil)
		cancel()
		started = err == nil
		if err != nil {
			warning = platformi18n.Text(r, "docker.createdStartWarning")
		}
	}

	s.audit.Write(r.Context(), principal.ID, "docker.create", input.Name, map[string]any{
		"containerId": created.ID, "image": input.Image,
		"environmentCount": len(input.Environment), "portCount": len(input.Ports),
		"restartPolicy": restartPolicy, "startRequested": shouldStart, "started": started,
	})
	output := map[string]any{
		"ok": true, "id": created.ID, "name": input.Name,
		"startRequested": shouldStart, "started": started,
	}
	if warning != "" {
		output["warning"] = warning
	}
	if created.Warnings != nil {
		output["warnings"] = created.Warnings
	}
	return httpx.JSON(w, http.StatusCreated, output)
}

func (s *Service) containerAction(w http.ResponseWriter, r *http.Request) error {
	principal, _ := access.PrincipalFrom(r.Context())
	if !principal.Role.OperateDocker() {
		return httpx.Forbidden(platformi18n.Text(r, "docker.roleOperateDenied"))
	}
	if s.engine.ReadOnly() {
		return httpx.Forbidden(platformi18n.Text(r, "docker.readOnly"))
	}
	containerID := r.PathValue("id")
	action := r.PathValue("action")
	if !validation.ContainerReference(containerID) || !validContainerAction(action) {
		return httpx.BadRequest(platformi18n.Text(r, "docker.invalidAction"))
	}

	method := http.MethodPost
	endpoint := "/containers/" + platformdocker.EscapeID(containerID) + "/" + action
	query := url.Values(nil)
	timeout := 30 * time.Second
	if action == "remove" {
		method = http.MethodDelete
		endpoint = "/containers/" + platformdocker.EscapeID(containerID)
		query = url.Values{"force": []string{"1"}}
		timeout = 2 * time.Minute
	}
	operationCtx, cancel := context.WithTimeout(r.Context(), timeout)
	err := s.engine.Do(operationCtx, method, endpoint, query, nil, nil)
	cancel()
	if err != nil {
		return dockerOperationError(r, err)
	}
	s.audit.Write(r.Context(), principal.ID, "docker."+action, containerID, map[string]any{"containerId": containerID})
	return httpx.OK(w, map[string]any{"ok": true, "message": platformi18n.Text(r, "docker.action."+action), "messageKey": "docker.action." + action})
}

type pullImageInput struct {
	Reference string `json:"reference"`
}

func (s *Service) pullImage(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireDockerMutation(r)
	if err != nil {
		return err
	}
	var input pullImageInput
	if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil {
		return httpx.BadRequest(platformi18n.Text(r, "docker.invalidPullImage"))
	}
	input.Reference = strings.TrimSpace(input.Reference)
	if !validation.ImageReference(input.Reference) {
		return httpx.BadRequest(platformi18n.Text(r, "docker.invalidPullImage"))
	}
	query := pullImageQuery(input.Reference)
	operationCtx, cancel := context.WithTimeout(r.Context(), 5*time.Minute)
	err = s.engine.Do(operationCtx, http.MethodPost, "/images/create", query, nil, io.Discard)
	cancel()
	if err != nil {
		return dockerOperationError(r, err)
	}
	s.audit.Write(r.Context(), principal.ID, "docker.image.pull", input.Reference, map[string]any{"reference": input.Reference})
	return httpx.JSON(w, http.StatusCreated, map[string]any{"ok": true, "message": platformi18n.Text(r, "docker.imagePulled"), "messageKey": "docker.imagePulled"})
}

type tagImageInput struct {
	Repository string `json:"repository"`
	Tag        string `json:"tag"`
}

func (s *Service) tagImage(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireDockerMutation(r)
	if err != nil {
		return err
	}
	imageID := r.PathValue("id")
	var input tagImageInput
	if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil {
		return httpx.BadRequest(platformi18n.Text(r, "docker.invalidTagImage"))
	}
	input.Repository = strings.TrimSpace(input.Repository)
	input.Tag = strings.TrimSpace(input.Tag)
	if !validation.ImageReference(imageID) || !validation.ImageRepository(input.Repository) || !validation.ImageTag(input.Tag) {
		return httpx.BadRequest(platformi18n.Text(r, "docker.invalidTagImage"))
	}
	operationCtx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
	err = s.engine.Do(operationCtx, http.MethodPost, "/images/"+platformdocker.EscapeID(imageID)+"/tag", url.Values{"repo": []string{input.Repository}, "tag": []string{input.Tag}}, nil, nil)
	cancel()
	if err != nil {
		return dockerOperationError(r, err)
	}
	s.audit.Write(r.Context(), principal.ID, "docker.image.tag", imageID, map[string]any{"repository": input.Repository, "tag": input.Tag})
	return httpx.OK(w, map[string]any{"ok": true, "message": platformi18n.Text(r, "docker.imageTagged"), "messageKey": "docker.imageTagged"})
}

func (s *Service) removeImage(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireDockerMutation(r)
	if err != nil {
		return err
	}
	imageID := r.PathValue("id")
	if !validation.ImageReference(imageID) {
		return httpx.BadRequest(platformi18n.Text(r, "docker.invalidRemoveImage"))
	}
	operationCtx, cancel := context.WithTimeout(r.Context(), 2*time.Minute)
	err = s.engine.Do(operationCtx, http.MethodDelete, "/images/"+platformdocker.EscapeID(imageID), nil, nil, nil)
	cancel()
	if err != nil {
		return dockerOperationError(r, err)
	}
	s.audit.Write(r.Context(), principal.ID, "docker.image.remove", imageID, nil)
	return httpx.OK(w, map[string]any{"ok": true, "message": platformi18n.Text(r, "docker.imageRemoved"), "messageKey": "docker.imageRemoved"})
}

func (s *Service) requireDockerMutation(r *http.Request) (access.Principal, error) {
	principal, _ := access.PrincipalFrom(r.Context())
	if !principal.Role.OperateDocker() {
		return principal, httpx.Forbidden(platformi18n.Text(r, "docker.roleOperateDenied"))
	}
	if s.engine.ReadOnly() {
		return principal, httpx.Forbidden(platformi18n.Text(r, "docker.readOnly"))
	}
	return principal, nil
}

func pullImageQuery(reference string) url.Values {
	query := url.Values{}
	if at := strings.IndexByte(reference, '@'); at >= 0 {
		query.Set("fromImage", reference)
		return query
	}
	lastSlash := strings.LastIndexByte(reference, '/')
	lastColon := strings.LastIndexByte(reference, ':')
	if lastColon >= 0 && (lastSlash < 0 || lastColon > lastSlash) {
		query.Set("fromImage", reference[:lastColon])
		query.Set("tag", reference[lastColon+1:])
		return query
	}
	query.Set("fromImage", reference)
	return query
}

func validContainerAction(action string) bool {
	switch action {
	case "start", "stop", "restart", "remove":
		return true
	default:
		return false
	}
}

func dockerOperationError(r *http.Request, cause error) error {
	return &httpx.Error{Status: http.StatusBadGateway, Message: platformi18n.Text(r, "docker.operationFailed"), Cause: cause}
}

func strconvItoa(value int) string {
	return strconv.Itoa(value)
}

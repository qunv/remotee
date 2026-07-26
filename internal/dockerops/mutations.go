package dockerops

import (
	"context"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/qunv/server-manager/remotee/internal/access"
	platformdocker "github.com/qunv/server-manager/remotee/internal/platform/docker"
	"github.com/qunv/server-manager/remotee/internal/platform/httpx"
	"github.com/qunv/server-manager/remotee/internal/validation"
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
		return httpx.Forbidden("Vai trò hiện tại không được tạo container.")
	}
	if s.engine.ReadOnly() {
		return httpx.Forbidden("Docker đang ở chế độ chỉ đọc.")
	}

	var input createContainerInput
	if err := httpx.DecodeJSON(r, 2<<20, &input); err != nil {
		return httpx.BadRequest("Tên container hoặc image không hợp lệ.")
	}
	input.Name = strings.TrimSpace(input.Name)
	input.Image = strings.TrimSpace(input.Image)
	if !validation.ContainerName(input.Name) || !validation.ImageReference(input.Image) {
		return httpx.BadRequest("Tên container hoặc image không hợp lệ.")
	}
	if len(input.Command) > 4096 {
		return httpx.BadRequest("Lệnh khởi động container không hợp lệ.")
	}
	if len(input.Environment) > 100 {
		return httpx.BadRequest("Danh sách biến môi trường không hợp lệ.")
	}
	for _, variable := range input.Environment {
		if !validation.Environment(variable) {
			return httpx.BadRequest("Biến môi trường phải có dạng TEN=gia_tri.")
		}
	}
	if len(input.Ports) > 100 {
		return httpx.BadRequest("Danh sách port không hợp lệ.")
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
			return httpx.BadRequest("Port phải nằm trong khoảng 1-65535 và dùng TCP hoặc UDP.")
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
		return httpx.BadRequest("Restart policy không được hỗ trợ.")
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
		return badGateway(err.Error(), err)
	}
	if created.ID == "" {
		return badGateway("Docker đã tạo container nhưng trả về dữ liệu không hợp lệ.", nil)
	}

	started := false
	warning := ""
	if shouldStart {
		startCtx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
		err := s.engine.Do(startCtx, http.MethodPost, "/containers/"+platformdocker.EscapeID(created.ID)+"/start", nil, nil, nil)
		cancel()
		started = err == nil
		if err != nil {
			warning = "Container đã được tạo nhưng không thể khởi động: " + err.Error()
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
		return httpx.Forbidden("Vai trò hiện tại không được thao tác Docker.")
	}
	if s.engine.ReadOnly() {
		return httpx.Forbidden("Docker đang ở chế độ chỉ đọc.")
	}
	containerID := r.PathValue("id")
	action := r.PathValue("action")
	if !validation.ContainerReference(containerID) || !validContainerAction(action) {
		return httpx.BadRequest("Yêu cầu thao tác container không hợp lệ.")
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
		return badGateway(err.Error(), err)
	}
	s.audit.Write(r.Context(), principal.ID, "docker."+action, containerID, map[string]any{"containerId": containerID})
	return httpx.OK(w, map[string]any{"ok": true, "message": "Đã " + action + " container."})
}

type pullImageInput struct {
	Reference string `json:"reference"`
}

func (s *Service) pullImage(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireDockerMutation(r, "Vai trò hiện tại không được thao tác Docker.")
	if err != nil {
		return err
	}
	var input pullImageInput
	if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil {
		return httpx.BadRequest("Tên image cần tải không hợp lệ.")
	}
	input.Reference = strings.TrimSpace(input.Reference)
	if !validation.ImageReference(input.Reference) {
		return httpx.BadRequest("Tên image cần tải không hợp lệ.")
	}
	query := pullImageQuery(input.Reference)
	operationCtx, cancel := context.WithTimeout(r.Context(), 5*time.Minute)
	err = s.engine.Do(operationCtx, http.MethodPost, "/images/create", query, nil, io.Discard)
	cancel()
	if err != nil {
		return badGateway(err.Error(), err)
	}
	s.audit.Write(r.Context(), principal.ID, "docker.image.pull", input.Reference, map[string]any{"reference": input.Reference})
	return httpx.JSON(w, http.StatusCreated, map[string]any{"ok": true})
}

type tagImageInput struct {
	Repository string `json:"repository"`
	Tag        string `json:"tag"`
}

func (s *Service) tagImage(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireDockerMutation(r, "Vai trò hiện tại không được thao tác Docker.")
	if err != nil {
		return err
	}
	imageID := r.PathValue("id")
	var input tagImageInput
	if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil {
		return httpx.BadRequest("Image nguồn, repository hoặc tag không hợp lệ.")
	}
	input.Repository = strings.TrimSpace(input.Repository)
	input.Tag = strings.TrimSpace(input.Tag)
	if !validation.ImageReference(imageID) || !validation.ImageRepository(input.Repository) || !validation.ImageTag(input.Tag) {
		return httpx.BadRequest("Image nguồn, repository hoặc tag không hợp lệ.")
	}
	operationCtx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
	err = s.engine.Do(operationCtx, http.MethodPost, "/images/"+platformdocker.EscapeID(imageID)+"/tag", url.Values{"repo": []string{input.Repository}, "tag": []string{input.Tag}}, nil, nil)
	cancel()
	if err != nil {
		return badGateway(err.Error(), err)
	}
	s.audit.Write(r.Context(), principal.ID, "docker.image.tag", imageID, map[string]any{"repository": input.Repository, "tag": input.Tag})
	return httpx.OK(w, map[string]any{"ok": true})
}

func (s *Service) removeImage(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireDockerMutation(r, "Vai trò hiện tại không được thao tác Docker.")
	if err != nil {
		return err
	}
	imageID := r.PathValue("id")
	if !validation.ImageReference(imageID) {
		return httpx.BadRequest("Image cần xoá không hợp lệ.")
	}
	operationCtx, cancel := context.WithTimeout(r.Context(), 2*time.Minute)
	err = s.engine.Do(operationCtx, http.MethodDelete, "/images/"+platformdocker.EscapeID(imageID), nil, nil, nil)
	cancel()
	if err != nil {
		return badGateway(err.Error(), err)
	}
	s.audit.Write(r.Context(), principal.ID, "docker.image.remove", imageID, nil)
	return httpx.OK(w, map[string]any{"ok": true})
}

func (s *Service) requireDockerMutation(r *http.Request, roleMessage string) (access.Principal, error) {
	principal, _ := access.PrincipalFrom(r.Context())
	if !principal.Role.OperateDocker() {
		return principal, httpx.Forbidden(roleMessage)
	}
	if s.engine.ReadOnly() {
		return principal, httpx.Forbidden("Docker đang ở chế độ chỉ đọc.")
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

func badGateway(message string, cause error) error {
	return &httpx.Error{Status: http.StatusBadGateway, Message: message, Cause: cause}
}

func strconvItoa(value int) string {
	return strconv.Itoa(value)
}

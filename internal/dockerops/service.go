package dockerops

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"strings"

	"github.com/qunv/remotee/internal/access"
	"github.com/qunv/remotee/internal/platform/httpx"
	platformi18n "github.com/qunv/remotee/internal/platform/i18n"
)

type Engine interface {
	Do(context.Context, string, string, url.Values, any, any) error
	ReadOnly() bool
}

type Auditor interface {
	Write(context.Context, int64, string, string, any)
}

type Service struct {
	engine Engine
	audit  Auditor
}

func New(engine Engine, audit Auditor) *Service {
	return &Service{engine: engine, audit: audit}
}

func (s *Service) Register(mux *http.ServeMux, authorize func(httpx.Handler, bool) http.Handler) {
	mux.Handle("GET /api/dashboard", authorize(s.dashboard, false))
	mux.Handle("GET /api/docker/containers", authorize(s.containers, false))
	mux.Handle("GET /api/docker/images", authorize(s.images, false))
	mux.Handle("POST /api/docker/containers", authorize(s.createContainer, false))
	mux.Handle("POST /api/docker/containers/{id}/{action}", authorize(s.containerAction, false))
	mux.Handle("POST /api/docker/images/pull", authorize(s.pullImage, false))
	mux.Handle("POST /api/docker/images/{id}/tag", authorize(s.tagImage, false))
	mux.Handle("DELETE /api/docker/images/{id}", authorize(s.removeImage, false))
}

type dockerInfo struct {
	Containers        int    `json:"Containers"`
	ContainersRunning int    `json:"ContainersRunning"`
	ContainersStopped int    `json:"ContainersStopped"`
	Images            int    `json:"Images"`
	NCPU              int    `json:"NCPU"`
	MemTotal          uint64 `json:"MemTotal"`
	ServerVersion     string `json:"ServerVersion"`
	OperatingSystem   string `json:"OperatingSystem"`
	DockerRootDir     string `json:"DockerRootDir"`
}

func (s *Service) dashboard(w http.ResponseWriter, r *http.Request) error {
	var info dockerInfo
	if err := s.engine.Do(r.Context(), http.MethodGet, "/info", nil, nil, &info); err != nil {
		return httpx.OK(w, map[string]any{
			"docker": map[string]any{
				"readOnly":   s.engine.ReadOnly(),
				"available":  false,
				"message":    platformi18n.Text(r, "dashboard.daemonNoResponse"),
				"messageKey": "dashboard.daemonNoResponse",
			},
		})
	}
	serverVersion := info.ServerVersion
	if serverVersion == "" {
		serverVersion = "-"
	}
	operatingSystem := info.OperatingSystem
	if operatingSystem == "" {
		operatingSystem = "-"
	}
	rootDir := info.DockerRootDir
	if rootDir == "" {
		rootDir = "-"
	}
	return httpx.OK(w, map[string]any{
		"docker": map[string]any{
			"readOnly":        s.engine.ReadOnly(),
			"available":       true,
			"containers":      info.Containers,
			"running":         info.ContainersRunning,
			"stopped":         info.ContainersStopped,
			"images":          info.Images,
			"cpuCount":        info.NCPU,
			"memoryBytes":     info.MemTotal,
			"serverVersion":   serverVersion,
			"operatingSystem": operatingSystem,
			"rootDir":         rootDir,
		},
	})
}

type dockerContainer struct {
	ID      string            `json:"Id"`
	Names   []string          `json:"Names"`
	Image   string            `json:"Image"`
	State   string            `json:"State"`
	Status  string            `json:"Status"`
	Created int64             `json:"Created"`
	Ports   json.RawMessage   `json:"Ports"`
	Labels  map[string]string `json:"Labels"`
}

type containerItem struct {
	ID           string          `json:"id"`
	ShortID      string          `json:"shortId"`
	Name         string          `json:"name"`
	Image        string          `json:"image"`
	State        string          `json:"state"`
	Status       string          `json:"status"`
	Created      int64           `json:"created"`
	Ports        json.RawMessage `json:"ports"`
	StackProject string          `json:"stackProject,omitempty"`
	StackService string          `json:"stackService,omitempty"`
}

func (s *Service) containers(w http.ResponseWriter, r *http.Request) error {
	query := url.Values{"all": []string{"1"}}
	var containers []dockerContainer
	if err := s.engine.Do(r.Context(), http.MethodGet, "/containers/json", query, nil, &containers); err != nil {
		return httpx.ServiceUnavailable(platformi18n.Text(r, "docker.daemonNoResponse"), err)
	}
	items := make([]containerItem, 0, len(containers))
	for _, container := range containers {
		name := "-"
		if len(container.Names) > 0 {
			name = strings.TrimPrefix(container.Names[0], "/")
			if name == "" {
				name = "-"
			}
		}
		image := container.Image
		if image == "" {
			image = "-"
		}
		status := container.Status
		if status == "" {
			status = "-"
		}
		ports := container.Ports
		if len(ports) == 0 || string(ports) == "null" {
			ports = json.RawMessage("[]")
		}
		item := containerItem{
			ID: container.ID, ShortID: short(container.ID, 12), Name: name, Image: image,
			State: containerState(container.State), Status: status, Created: container.Created,
			Ports: ports,
		}
		if container.Labels != nil {
			item.StackProject = container.Labels["com.docker.compose.project"]
			item.StackService = container.Labels["com.docker.compose.service"]
		}
		items = append(items, item)
	}
	principal, _ := access.PrincipalFrom(r.Context())
	return httpx.OK(w, map[string]any{
		"readOnly":   s.engine.ReadOnly(),
		"canOperate": principal.Role.OperateDocker(),
		"items":      items,
	})
}

type dockerImage struct {
	ID         string   `json:"Id"`
	RepoTags   []string `json:"RepoTags"`
	Created    int64    `json:"Created"`
	Size       uint64   `json:"Size"`
	Containers int64    `json:"Containers"`
}

type imageItem struct {
	ID         string   `json:"id"`
	ShortID    string   `json:"shortId"`
	Created    int64    `json:"created"`
	Size       uint64   `json:"size"`
	Containers int64    `json:"containers"`
	Tags       []string `json:"tags,omitempty"`
}

func (s *Service) images(w http.ResponseWriter, r *http.Request) error {
	query := url.Values{"all": []string{"1"}}
	var images []dockerImage
	if err := s.engine.Do(r.Context(), http.MethodGet, "/images/json", query, nil, &images); err != nil {
		return httpx.ServiceUnavailable(platformi18n.Text(r, "docker.daemonNoResponse"), err)
	}
	items := make([]imageItem, 0, len(images))
	for _, image := range images {
		item := imageItem{
			ID: image.ID, ShortID: short(image.ID, 20), Created: image.Created,
			Size: image.Size, Containers: image.Containers,
		}
		for _, tag := range image.RepoTags {
			if tag != "" && tag != "<none>:<none>" {
				item.Tags = append(item.Tags, tag)
			}
		}
		items = append(items, item)
	}
	principal, _ := access.PrincipalFrom(r.Context())
	return httpx.OK(w, map[string]any{
		"readOnly":   s.engine.ReadOnly(),
		"canOperate": principal.Role.OperateDocker(),
		"items":      items,
	})
}

func short(value string, length int) string {
	if len(value) <= length {
		return value
	}
	return value[:length]
}

func containerState(value string) string {
	switch value {
	case "created", "restarting", "running", "removing", "paused", "exited", "dead":
		return value
	default:
		return "unknown"
	}
}

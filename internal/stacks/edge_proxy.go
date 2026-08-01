package stacks

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/qunv/remotee/internal/platform/filesystem"
	"github.com/qunv/remotee/internal/platform/httpx"
)

const edgeProxyStackKey = "remotee-edge"

type edgeProxyApplyInput struct {
	HTTPPort  int `json:"httpPort"`
	HTTPSPort int `json:"httpsPort"`
}

func (s *Service) edgeProxyPreview(ctx context.Context, input edgeProxyApplyInput) (map[string]any, error) {
	state, err := s.repository.EdgeProxyState(ctx)
	if err != nil {
		return nil, databaseError("Unable to read edge proxy state.", err)
	}
	if input.HTTPPort == 0 {
		input.HTTPPort = state.HTTPPort
	}
	if input.HTTPSPort == 0 {
		input.HTTPSPort = state.HTTPSPort
	}
	if input.HTTPPort < 1 || input.HTTPPort > 65535 || input.HTTPSPort < 1 || input.HTTPSPort > 65535 || input.HTTPPort == input.HTTPSPort {
		return nil, httpx.BadRequest("Edge proxy ports are invalid.")
	}
	routes, err := s.repository.StackRoutes(ctx, 0)
	if err != nil {
		return nil, databaseError("Unable to read stack routes.", err)
	}
	caddyfile := renderCaddyfile(routes)
	composeYAML, err := s.edgeProxyCompose(input.HTTPPort, input.HTTPSPort)
	if err != nil {
		return nil, err
	}
	return map[string]any{
		"httpPort": input.HTTPPort, "httpsPort": input.HTTPSPort,
		"caddyfile": caddyfile, "composeYaml": composeYAML,
		"revision":   configRevision(caddyfile + "\n---\n" + composeYAML),
		"routeCount": enabledRouteCount(routes), "state": edgeProxyView(state),
	}, nil
}

func (s *Service) applyEdgeProxyConfig(ctx context.Context, input edgeProxyApplyInput, actorID int64) (map[string]any, error) {
	s.edgeMu.Lock()
	defer s.edgeMu.Unlock()

	preview, err := s.edgeProxyPreview(ctx, input)
	if err != nil {
		return nil, err
	}
	httpPort := preview["httpPort"].(int)
	httpsPort := preview["httpsPort"].(int)
	caddyfile := preview["caddyfile"].(string)
	composeYAML := preview["composeYaml"].(string)
	revision := preview["revision"].(string)
	state, err := s.repository.EdgeProxyState(ctx)
	if err != nil {
		return nil, databaseError("Unable to read edge proxy state.", err)
	}
	projectDirectory, err := s.compose.ProjectDirectory(edgeProxyStackKey)
	if err != nil {
		return nil, err
	}
	if err := os.MkdirAll(projectDirectory, 0o700); err != nil {
		return nil, err
	}
	for _, directory := range []string{filepath.Join(projectDirectory, "data"), filepath.Join(projectDirectory, "config")} {
		if err := os.MkdirAll(directory, 0o700); err != nil {
			return nil, err
		}
		if err := os.Chmod(directory, 0o700); err != nil {
			return nil, err
		}
	}
	path := filepath.Join(projectDirectory, "Caddyfile")
	previous, previousErr := os.ReadFile(path)
	if previousErr != nil && !os.IsNotExist(previousErr) {
		return nil, previousErr
	}
	if err := filesystem.AtomicWrite(path, 0o600, 1<<20, strings.NewReader(caddyfile)); err != nil {
		return nil, err
	}
	if err := s.repository.SaveEdgeProxyState(ctx, httpPort, httpsPort, revision, "pending", ""); err != nil {
		return nil, databaseError("Unable to save pending edge proxy state.", err)
	}
	validation, err := s.compose.Validate(ctx, edgeProxyStackKey, composeYAML, map[string]string{}, map[string]string{}, true)
	if err == nil {
		_, err = s.compose.Deploy(ctx, edgeProxyStackKey, composeYAML, map[string]string{}, map[string]string{}, "redeploy")
	}
	if err == nil {
		err = s.waitEdgeProxyHealthy(ctx, 60*time.Second)
	}
	if err != nil {
		if previousErr == nil {
			_ = filesystem.AtomicWrite(path, 0o600, 1<<20, strings.NewReader(string(previous)))
			oldCompose, composeErr := s.edgeProxyCompose(state.HTTPPort, state.HTTPSPort)
			if composeErr == nil && state.AppliedRevision != strings.Repeat("0", 64) {
				_, _ = s.compose.Deploy(context.WithoutCancel(ctx), edgeProxyStackKey, oldCompose, map[string]string{}, map[string]string{}, "redeploy")
			}
		} else {
			_ = os.Remove(path)
		}
		_ = s.repository.SaveEdgeProxyState(context.WithoutCancel(ctx), httpPort, httpsPort, revision, "failed", err.Error())
		_ = s.repository.MarkRoutesApplied(context.WithoutCancel(ctx), false, err.Error())
		return nil, &httpx.Error{Status: 502, Message: "Unable to apply edge proxy configuration.", Cause: err}
	}
	_ = validation
	if err := s.repository.SaveEdgeProxyState(ctx, httpPort, httpsPort, revision, "applied", ""); err != nil {
		return nil, databaseError("Unable to save edge proxy state.", err)
	}
	if err := s.repository.MarkRoutesApplied(ctx, true, ""); err != nil {
		return nil, databaseError("Unable to save route state.", err)
	}
	s.writeAudit(ctx, actorID, "docker.edge.apply", edgeProxyStackKey, map[string]any{"revision": revision, "httpPort": httpPort, "httpsPort": httpsPort, "routeCount": preview["routeCount"]})
	preview["ok"] = true
	preview["status"] = "applied"
	return preview, nil
}

func (s *Service) edgeProxyCompose(httpPort, httpsPort int) (string, error) {
	projectDirectory, err := s.compose.ProjectDirectory(edgeProxyStackKey)
	if err != nil {
		return "", err
	}
	caddyfile := filepath.Join(projectDirectory, "Caddyfile")
	dataDirectory := filepath.Join(projectDirectory, "data")
	configDirectory := filepath.Join(projectDirectory, "config")
	return fmt.Sprintf(`services:
  caddy:
    image: caddy:2.10-alpine
    restart: unless-stopped
    extra_hosts:
      - host.docker.internal:host-gateway
    ports:
      - "%d:80"
      - "%d:443"
      - "%d:443/udp"
    volumes:
      - type: bind
        source: %s
        target: /etc/caddy/Caddyfile
        read_only: true
      - type: bind
        source: %s
        target: /data
      - type: bind
        source: %s
        target: /config
    healthcheck:
      test: ["CMD", "caddy", "validate", "--config", "/etc/caddy/Caddyfile"]
      interval: 5s
      timeout: 5s
      retries: 5
`, httpPort, httpsPort, httpsPort, caddyfile, dataDirectory, configDirectory), nil
}

func renderCaddyfile(routes []StackRoute) string {
	sort.Slice(routes, func(i, j int) bool { return routes[i].Domain < routes[j].Domain })
	var output strings.Builder
	output.WriteString("{\n  admin off\n}\n\n")
	for _, route := range routes {
		if !route.Enabled {
			continue
		}
		site := route.Domain
		if route.TLSMode == "off" {
			site = "http://" + site
		}
		output.WriteString(site + " {\n")
		if route.TLSMode == "internal" {
			output.WriteString("  tls internal\n")
		}
		output.WriteString(fmt.Sprintf("  reverse_proxy host.docker.internal:%d\n", route.TargetPort))
		output.WriteString("}\n\n")
	}
	return output.String()
}

func (s *Service) waitEdgeProxyHealthy(ctx context.Context, timeout time.Duration) error {
	checkCtx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	ticker := time.NewTicker(2 * time.Second)
	defer ticker.Stop()
	last := "Caddy service has not appeared yet"
	for {
		services, err := s.compose.Inspect(checkCtx, edgeProxyStackKey)
		if err != nil {
			last = err.Error()
		} else {
			for _, service := range services {
				if firstMapString(service, "Service", "service") != "caddy" {
					continue
				}
				state := strings.ToLower(firstMapString(service, "State", "state"))
				health := strings.ToLower(firstMapString(service, "Health", "health"))
				last = fmt.Sprintf("caddy state=%s health=%s", state, health)
				if state == "running" && (health == "healthy" || health == "") {
					return nil
				}
			}
		}
		select {
		case <-checkCtx.Done():
			return fmt.Errorf("edge proxy did not become healthy: %s: %w", last, checkCtx.Err())
		case <-ticker.C:
		}
	}
}

func enabledRouteCount(routes []StackRoute) int {
	count := 0
	for _, route := range routes {
		if route.Enabled {
			count++
		}
	}
	return count
}

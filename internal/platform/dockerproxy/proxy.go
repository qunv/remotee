package dockerproxy

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"regexp"
	"strings"
	"sync/atomic"
	"time"
)

var ownershipLabelPattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$`)

type Proxy struct {
	socket  string
	policy  Policy
	logger  *slog.Logger
	proxy   *httputil.ReverseProxy
	docker  *http.Client
	allowed atomic.Uint64
	denied  atomic.Uint64
	errors  atomic.Uint64
}

func New(socket string, readOnly bool, logger *slog.Logger, allowedBindRoots ...string) (*Proxy, error) {
	socket = strings.TrimSpace(socket)
	if socket == "" {
		return nil, fmt.Errorf("Docker proxy socket is empty")
	}
	info, err := os.Lstat(socket)
	if err != nil {
		return nil, fmt.Errorf("stat Docker socket: %w", err)
	}
	if info.Mode()&os.ModeSymlink != 0 || info.Mode()&os.ModeSocket == 0 {
		return nil, fmt.Errorf("Docker proxy target is not a Unix socket")
	}
	if logger == nil {
		logger = slog.Default()
	}
	target, _ := url.Parse("http://docker")
	transport := &http.Transport{
		DialContext: func(ctx context.Context, _, _ string) (net.Conn, error) {
			return (&net.Dialer{Timeout: 5 * time.Second}).DialContext(ctx, "unix", socket)
		},
		MaxIdleConns: 50, MaxIdleConnsPerHost: 50, IdleConnTimeout: 90 * time.Second,
	}
	reverse := httputil.NewSingleHostReverseProxy(target)
	reverse.Transport = transport
	reverse.FlushInterval = -1
	instance := &Proxy{
		socket: socket,
		policy: Policy{ReadOnly: readOnly, AllowedBindRoots: allowedBindRoots},
		logger: logger,
		proxy:  reverse,
		docker: &http.Client{Transport: transport, Timeout: 5 * time.Second},
	}
	reverse.ErrorHandler = func(w http.ResponseWriter, request *http.Request, cause error) {
		instance.errors.Add(1)
		logger.Error("Docker proxy upstream error", "method", request.Method, "path", request.URL.Path, "error", cause)
		writeJSON(w, http.StatusBadGateway, map[string]any{"message": "Docker daemon unavailable", "code": "docker_proxy_upstream"})
	}
	originalDirector := reverse.Director
	reverse.Director = func(request *http.Request) {
		originalDirector(request)
		request.Host = "docker"
		request.Header.Del("Forwarded")
		request.Header.Del("X-Forwarded-For")
		request.Header.Del("X-Forwarded-Host")
		request.Header.Del("X-Forwarded-Proto")
	}
	return instance, nil
}

func (p *Proxy) ServeHTTP(w http.ResponseWriter, request *http.Request) {
	switch request.URL.Path {
	case "/healthz":
		p.health(w, request)
		return
	case "/metrics":
		p.metrics(w, request)
		return
	}
	if request.URL.RawPath != "" {
		decoded, err := url.PathUnescape(request.URL.RawPath)
		if err != nil || decoded != request.URL.Path {
			p.reject(w, request, http.StatusForbidden, "invalid escaped path")
			return
		}
	}
	normalized, ok := normalizePath(request.URL.Path)
	if !ok || (isUpgrade(request) && normalized != "/session" && !terminalUpgradePath(normalized)) || !p.policy.Allowed(request.Method, request.URL.Path) {
		p.reject(w, request, http.StatusForbidden, "endpoint is not allowlisted")
		return
	}
	if err := p.authorizeExecTarget(request, normalized); err != nil {
		p.reject(w, request, http.StatusForbidden, err.Error())
		return
	}
	if err := p.policy.ValidateRequest(request); err != nil {
		status := http.StatusForbidden
		var policyError *requestPolicyError
		if errors.As(err, &policyError) && policyError.Status != 0 {
			status = policyError.Status
		}
		p.reject(w, request, status, err.Error())
		return
	}
	request.Header.Del("X-Remotee-Terminal-Mode")
	p.allowed.Add(1)
	w.Header().Set("X-Remotee-Docker-Proxy", "allowed")
	p.proxy.ServeHTTP(w, request)
}

func (p *Proxy) authorizeExecTarget(request *http.Request, normalized string) error {
	if request.Method != http.MethodPost || !strings.HasPrefix(normalized, "/containers/") || !strings.HasSuffix(normalized, "/exec") {
		return nil
	}
	project := strings.TrimSpace(request.Header.Get("X-Remotee-Compose-Project"))
	service := strings.TrimSpace(request.Header.Get("X-Remotee-Compose-Service"))
	request.Header.Del("X-Remotee-Compose-Project")
	request.Header.Del("X-Remotee-Compose-Service")
	if !ownershipLabelPattern.MatchString(project) || !ownershipLabelPattern.MatchString(service) {
		return fmt.Errorf("exec target ownership headers are missing or invalid")
	}
	rest := strings.TrimSuffix(strings.TrimPrefix(normalized, "/containers/"), "/exec")
	if !validIdentifier(rest) {
		return fmt.Errorf("exec target container is invalid")
	}
	inspect, err := http.NewRequestWithContext(request.Context(), http.MethodGet, "http://docker/containers/"+url.PathEscape(rest)+"/json", nil)
	if err != nil {
		return fmt.Errorf("build exec ownership request: %w", err)
	}
	response, err := p.docker.Do(inspect)
	if err != nil {
		return fmt.Errorf("inspect exec target: %w", err)
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		return fmt.Errorf("exec target cannot be inspected")
	}
	var value struct {
		Config struct {
			Labels map[string]string `json:"Labels"`
		} `json:"Config"`
		State struct {
			Running bool `json:"Running"`
		} `json:"State"`
	}
	if err := json.NewDecoder(io.LimitReader(response.Body, 1<<20)).Decode(&value); err != nil {
		return fmt.Errorf("decode exec target: %w", err)
	}
	if !value.State.Running || value.Config.Labels["com.docker.compose.project"] != project || value.Config.Labels["com.docker.compose.service"] != service {
		return fmt.Errorf("exec target does not belong to the requested Compose service")
	}
	return nil
}

func (p *Proxy) reject(w http.ResponseWriter, request *http.Request, status int, reason string) {
	p.denied.Add(1)
	p.logger.Warn("Docker proxy request denied", "method", request.Method, "path", request.URL.Path, "status", status, "reason", reason, "remote", request.RemoteAddr)
	writeJSON(w, status, map[string]any{"message": "Docker API request is not allowed", "code": "docker_proxy_denied"})
}

func (p *Proxy) health(w http.ResponseWriter, request *http.Request) {
	if request.Method != http.MethodGet && request.Method != http.MethodHead {
		w.Header().Set("Allow", "GET, HEAD")
		writeJSON(w, http.StatusMethodNotAllowed, map[string]any{"status": "method_not_allowed"})
		return
	}
	connection, err := net.DialTimeout("unix", p.socket, time.Second)
	if err != nil {
		writeJSON(w, http.StatusServiceUnavailable, map[string]any{"status": "unavailable"})
		return
	}
	_ = connection.Close()
	writeJSON(w, http.StatusOK, map[string]any{"status": "ok", "readOnly": p.policy.ReadOnly})
}

func (p *Proxy) metrics(w http.ResponseWriter, request *http.Request) {
	if request.Method != http.MethodGet {
		w.Header().Set("Allow", "GET")
		http.Error(w, "method not allowed", http.StatusMethodNotAllowed)
		return
	}
	w.Header().Set("Content-Type", "text/plain; version=0.0.4; charset=utf-8")
	_, _ = fmt.Fprintf(w,
		"# TYPE remotee_docker_proxy_requests_total counter\nremotee_docker_proxy_requests_total{decision=\"allowed\"} %d\nremotee_docker_proxy_requests_total{decision=\"denied\"} %d\n# TYPE remotee_docker_proxy_upstream_errors_total counter\nremotee_docker_proxy_upstream_errors_total %d\n",
		p.allowed.Load(), p.denied.Load(), p.errors.Load())
}

func terminalUpgradePath(value string) bool {
	return strings.HasPrefix(value, "/exec/") && strings.HasSuffix(value, "/start")
}

func isUpgrade(request *http.Request) bool {
	return strings.TrimSpace(request.Header.Get("Upgrade")) != "" || strings.Contains(strings.ToLower(request.Header.Get("Connection")), "upgrade")
}

func writeJSON(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}

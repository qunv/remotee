package dockerproxy

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"strings"
	"sync/atomic"
	"time"
)

type Proxy struct {
	socket  string
	policy  Policy
	logger  *slog.Logger
	proxy   *httputil.ReverseProxy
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
	if !ok || (isUpgrade(request) && normalized != "/session") || !p.policy.Allowed(request.Method, request.URL.Path) {
		p.reject(w, request, http.StatusForbidden, "endpoint is not allowlisted")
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
	p.allowed.Add(1)
	w.Header().Set("X-Remotee-Docker-Proxy", "allowed")
	p.proxy.ServeHTTP(w, request)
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

func isUpgrade(request *http.Request) bool {
	return strings.TrimSpace(request.Header.Get("Upgrade")) != "" || strings.Contains(strings.ToLower(request.Header.Get("Connection")), "upgrade")
}

func writeJSON(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(body)
}

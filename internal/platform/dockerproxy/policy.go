package dockerproxy

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"path"
	"path/filepath"
	"regexp"
	"strings"
)

var apiVersionPrefix = regexp.MustCompile(`^/v[0-9]+\.[0-9]+`)

type Policy struct {
	ReadOnly          bool
	AllowedBindRoots  []string
	MaxJSONBodyBytes  int64
	MaxBuildBodyBytes int64
}

func (p Policy) Allowed(method, requestPath string) bool {
	normalized, ok := normalizePath(requestPath)
	if !ok {
		return false
	}
	if p.ReadOnly && method != http.MethodGet && method != http.MethodHead {
		return false
	}
	switch normalized {
	case "/_ping":
		return method == http.MethodGet || method == http.MethodHead
	case "/version", "/info", "/events", "/system/df":
		return method == http.MethodGet
	case "/containers/json", "/images/json", "/networks", "/volumes":
		return method == http.MethodGet
	case "/containers/create", "/images/create", "/networks/create", "/volumes/create":
		return method == http.MethodPost
	case "/build":
		return method == http.MethodPost
	}
	if allowedContainer(method, normalized) || allowedExec(method, normalized) || allowedImage(method, normalized) ||
		allowedNetwork(method, normalized) || allowedVolume(method, normalized) ||
		allowedDistribution(method, normalized) {
		return true
	}
	return false
}

type requestPolicyError struct {
	Status int
	Reason string
}

func (e *requestPolicyError) Error() string { return e.Reason }

func (p Policy) ValidateRequest(request *http.Request) error {
	normalized, ok := normalizePath(request.URL.Path)
	if !ok {
		return &requestPolicyError{Status: http.StatusForbidden, Reason: "invalid Docker API path"}
	}
	if normalized == "/containers/create" && request.Method == http.MethodPost {
		return p.validateContainerCreate(request)
	}
	if request.Method == http.MethodPost && strings.HasPrefix(normalized, "/containers/") && strings.HasSuffix(normalized, "/exec") {
		return p.validateExecCreate(request)
	}
	if request.Method == http.MethodPost && strings.HasPrefix(normalized, "/exec/") && strings.HasSuffix(normalized, "/start") {
		return p.validateExecStart(request)
	}
	if normalized == "/build" && request.Method == http.MethodPost {
		return p.validateBuild(request)
	}
	return nil
}

func (p Policy) validateContainerCreate(request *http.Request) error {
	maximum := p.MaxJSONBodyBytes
	if maximum <= 0 {
		maximum = 2 << 20
	}
	if request.ContentLength > maximum {
		return &requestPolicyError{Status: http.StatusRequestEntityTooLarge, Reason: "container create body exceeds limit"}
	}
	data, err := io.ReadAll(io.LimitReader(request.Body, maximum+1))
	if err != nil {
		return &requestPolicyError{Status: http.StatusBadRequest, Reason: "cannot read container create body"}
	}
	if int64(len(data)) > maximum {
		return &requestPolicyError{Status: http.StatusRequestEntityTooLarge, Reason: "container create body exceeds limit"}
	}
	request.Body = io.NopCloser(bytes.NewReader(data))
	request.ContentLength = int64(len(data))
	var value struct {
		HostConfig struct {
			Privileged     bool              `json:"Privileged"`
			NetworkMode    string            `json:"NetworkMode"`
			PidMode        string            `json:"PidMode"`
			IpcMode        string            `json:"IpcMode"`
			UTSMode        string            `json:"UTSMode"`
			CgroupnsMode   string            `json:"CgroupnsMode"`
			UsernsMode     string            `json:"UsernsMode"`
			Runtime        string            `json:"Runtime"`
			ProcMount      string            `json:"ProcMount"`
			Binds          []string          `json:"Binds"`
			VolumesFrom    []string          `json:"VolumesFrom"`
			Mounts         []containerMount  `json:"Mounts"`
			Devices        []json.RawMessage `json:"Devices"`
			DeviceRequests []json.RawMessage `json:"DeviceRequests"`
			CapAdd         []string          `json:"CapAdd"`
			SecurityOpt    []string          `json:"SecurityOpt"`
		} `json:"HostConfig"`
	}
	decoder := json.NewDecoder(bytes.NewReader(data))
	if err := decoder.Decode(&value); err != nil {
		return &requestPolicyError{Status: http.StatusBadRequest, Reason: "container create body is not valid JSON"}
	}
	var trailing any
	if err := decoder.Decode(&trailing); err != io.EOF {
		return &requestPolicyError{Status: http.StatusBadRequest, Reason: "container create body contains trailing data"}
	}
	host := value.HostConfig
	if host.Privileged {
		return denyBody("privileged containers are not allowed")
	}
	for name, mode := range map[string]string{
		"network": host.NetworkMode, "pid": host.PidMode, "ipc": host.IpcMode,
		"uts": host.UTSMode, "cgroup": host.CgroupnsMode,
	} {
		if strings.EqualFold(strings.TrimSpace(mode), "host") {
			return denyBody(name + " host namespace is not allowed")
		}
	}
	if strings.EqualFold(strings.TrimSpace(host.UsernsMode), "host") {
		return denyBody("host user namespace is not allowed")
	}
	if runtime := strings.TrimSpace(host.Runtime); runtime != "" && !strings.EqualFold(runtime, "runc") {
		return denyBody("custom container runtimes are not allowed")
	}
	if strings.EqualFold(strings.TrimSpace(host.ProcMount), "unmasked") {
		return denyBody("unmasked proc filesystem is not allowed")
	}
	if len(host.VolumesFrom) > 0 {
		return denyBody("inheriting volumes from another container is not allowed")
	}
	if len(host.Devices) > 0 || len(host.DeviceRequests) > 0 {
		return denyBody("host devices are not allowed")
	}
	if len(host.CapAdd) > 0 {
		return denyBody("additional Linux capabilities are not allowed")
	}
	for _, option := range host.SecurityOpt {
		normalized := strings.ToLower(strings.ReplaceAll(strings.TrimSpace(option), ":", "="))
		if normalized == "seccomp=unconfined" || normalized == "apparmor=unconfined" || normalized == "label=disable" {
			return denyBody("unconfined security options are not allowed")
		}
	}
	for _, bind := range host.Binds {
		parts := strings.Split(bind, ":")
		if len(parts) < 2 || !p.allowedBind(parts[0]) || dockerSocketPath(parts[0]) || dockerSocketPath(parts[1]) {
			return denyBody("bind mount is outside the configured safe roots")
		}
	}
	for _, mount := range host.Mounts {
		if dockerSocketPath(mount.Source) || dockerSocketPath(mount.Target) {
			return denyBody("mounting the Docker socket is not allowed")
		}
		if strings.EqualFold(mount.Type, "bind") && !p.allowedBind(mount.Source) {
			return denyBody("bind mount is outside the configured safe roots")
		}
	}
	return nil
}

type containerMount struct {
	Type   string `json:"Type"`
	Source string `json:"Source"`
	Target string `json:"Target"`
}

func (p Policy) validateExecCreate(request *http.Request) error {
	terminalMode := strings.EqualFold(strings.TrimSpace(request.Header.Get("X-Remotee-Terminal-Mode")), "tty")
	var value struct {
		AttachStdin  bool     `json:"AttachStdin"`
		AttachStdout bool     `json:"AttachStdout"`
		AttachStderr bool     `json:"AttachStderr"`
		DetachKeys   string   `json:"DetachKeys"`
		Tty          bool     `json:"Tty"`
		Privileged   bool     `json:"Privileged"`
		User         string   `json:"User"`
		WorkingDir   string   `json:"WorkingDir"`
		Env          []string `json:"Env"`
		Cmd          []string `json:"Cmd"`
	}
	if err := p.decodeJSONBody(request, &value, "exec create"); err != nil {
		return err
	}
	if !value.AttachStdout || !value.AttachStderr || value.Privileged || value.DetachKeys != "" {
		return denyBody("detached or privileged exec sessions are not allowed")
	}
	if value.AttachStdin && !terminalMode {
		return denyBody("interactive exec stdin requires terminal mode")
	}
	if terminalMode && (!value.AttachStdin || !value.Tty) {
		return denyBody("terminal mode requires attached stdin and TTY")
	}
	if len(value.Env) > 0 || strings.TrimSpace(value.User) != "" || strings.TrimSpace(value.WorkingDir) != "" {
		return denyBody("exec environment, user, and working directory overrides are not allowed")
	}
	if len(value.Cmd) == 0 || len(value.Cmd) > 64 {
		return denyBody("exec command must contain between 1 and 64 arguments")
	}
	for _, argument := range value.Cmd {
		if len(argument) == 0 || len(argument) > 8192 || strings.IndexByte(argument, 0) >= 0 {
			return denyBody("exec command contains an invalid argument")
		}
	}
	return nil
}

func (p Policy) validateExecStart(request *http.Request) error {
	var value struct {
		Detach bool `json:"Detach"`
		Tty    bool `json:"Tty"`
	}
	if err := p.decodeJSONBody(request, &value, "exec start"); err != nil {
		return err
	}
	if value.Detach {
		return denyBody("detached exec sessions are not allowed")
	}
	return nil
}

func (p Policy) decodeJSONBody(request *http.Request, destination any, label string) error {
	maximum := p.MaxJSONBodyBytes
	if maximum <= 0 {
		maximum = 2 << 20
	}
	if request.ContentLength > maximum {
		return &requestPolicyError{Status: http.StatusRequestEntityTooLarge, Reason: label + " body exceeds limit"}
	}
	data, err := io.ReadAll(io.LimitReader(request.Body, maximum+1))
	if err != nil {
		return &requestPolicyError{Status: http.StatusBadRequest, Reason: "cannot read " + label + " body"}
	}
	if int64(len(data)) > maximum {
		return &requestPolicyError{Status: http.StatusRequestEntityTooLarge, Reason: label + " body exceeds limit"}
	}
	request.Body = io.NopCloser(bytes.NewReader(data))
	request.ContentLength = int64(len(data))
	decoder := json.NewDecoder(bytes.NewReader(data))
	if err := decoder.Decode(destination); err != nil {
		return &requestPolicyError{Status: http.StatusBadRequest, Reason: label + " body is not valid JSON"}
	}
	var trailing any
	if err := decoder.Decode(&trailing); err != io.EOF {
		return &requestPolicyError{Status: http.StatusBadRequest, Reason: label + " body contains trailing data"}
	}
	return nil
}

func (p Policy) validateBuild(request *http.Request) error {
	maximum := p.MaxBuildBodyBytes
	if maximum <= 0 {
		maximum = 256 << 20
	}
	if request.ContentLength > maximum {
		return &requestPolicyError{Status: http.StatusRequestEntityTooLarge, Reason: "Docker build context exceeds limit"}
	}
	query := request.URL.Query()
	if strings.TrimSpace(query.Get("remote")) != "" {
		return denyBody("remote Docker build contexts are not allowed")
	}
	if strings.EqualFold(strings.TrimSpace(query.Get("networkmode")), "host") {
		return denyBody("host networking is not allowed during Docker builds")
	}
	for _, option := range query["securityopt"] {
		if strings.Contains(strings.ToLower(option), "unconfined") {
			return denyBody("unconfined Docker build security options are not allowed")
		}
	}
	dockerfile := strings.TrimSpace(query.Get("dockerfile"))
	if dockerfile != "" {
		cleaned := path.Clean("/" + strings.TrimPrefix(dockerfile, "/"))
		if strings.Contains(dockerfile, "..") || cleaned == "/" {
			return denyBody("invalid Dockerfile path")
		}
	}
	if request.Body != nil {
		request.Body = &maximumReadCloser{reader: request.Body, closer: request.Body, remaining: maximum}
	}
	return nil
}

type maximumReadCloser struct {
	reader    io.Reader
	closer    io.Closer
	remaining int64
}

func (r *maximumReadCloser) Read(data []byte) (int, error) {
	if r.remaining == 0 {
		var probe [1]byte
		n, err := r.reader.Read(probe[:])
		if n > 0 {
			return 0, fmt.Errorf("Docker request body exceeds configured limit")
		}
		return 0, err
	}
	if int64(len(data)) > r.remaining {
		data = data[:r.remaining]
	}
	n, err := r.reader.Read(data)
	r.remaining -= int64(n)
	return n, err
}

func (r *maximumReadCloser) Close() error { return r.closer.Close() }

func denyBody(reason string) error {
	return &requestPolicyError{Status: http.StatusForbidden, Reason: reason}
}

func (p Policy) allowedBind(source string) bool {
	source = filepath.Clean(strings.TrimSpace(source))
	if !filepath.IsAbs(source) {
		return false
	}
	for _, root := range p.AllowedBindRoots {
		root = filepath.Clean(strings.TrimSpace(root))
		relative, err := filepath.Rel(root, source)
		if err == nil && relative != ".." && !strings.HasPrefix(relative, ".."+string(filepath.Separator)) {
			return true
		}
	}
	return false
}

func dockerSocketPath(value string) bool {
	value = filepath.ToSlash(filepath.Clean(strings.TrimSpace(value)))
	return value == "/var/run/docker.sock" || strings.HasSuffix(value, "/docker.sock")
}

func normalizePath(value string) (string, bool) {
	if value == "" || value[0] != '/' || strings.ContainsAny(value, "\\\x00") {
		return "", false
	}
	value = apiVersionPrefix.ReplaceAllString(value, "")
	if value == "" {
		value = "/"
	}
	if cleaned := path.Clean(value); cleaned != value {
		return "", false
	}
	return value, true
}

func allowedContainer(method, value string) bool {
	if !strings.HasPrefix(value, "/containers/") {
		return false
	}
	rest := strings.TrimPrefix(value, "/containers/")
	parts := strings.Split(rest, "/")
	if len(parts) == 1 && validIdentifier(parts[0]) {
		return method == http.MethodDelete
	}
	if len(parts) != 2 || !validIdentifier(parts[0]) {
		return false
	}
	switch parts[1] {
	case "json", "logs", "stats":
		return method == http.MethodGet
	case "start", "stop", "restart", "kill", "pause", "unpause", "wait", "rename", "exec":
		return method == http.MethodPost
	default:
		return false
	}
}

func allowedExec(method, value string) bool {
	if !strings.HasPrefix(value, "/exec/") {
		return false
	}
	rest := strings.TrimPrefix(value, "/exec/")
	parts := strings.Split(rest, "/")
	if len(parts) != 2 || !validIdentifier(parts[0]) {
		return false
	}
	switch parts[1] {
	case "start":
		return method == http.MethodPost
	case "json":
		return method == http.MethodGet
	default:
		return false
	}
}

func allowedImage(method, value string) bool {
	if !strings.HasPrefix(value, "/images/") {
		return false
	}
	rest := strings.TrimPrefix(value, "/images/")
	if rest == "" {
		return false
	}
	if method == http.MethodGet && strings.HasSuffix(rest, "/json") {
		return strings.TrimSuffix(rest, "/json") != ""
	}
	if method == http.MethodPost && (strings.HasSuffix(rest, "/tag") || strings.HasSuffix(rest, "/push")) {
		return strings.TrimSuffix(strings.TrimSuffix(rest, "/tag"), "/push") != ""
	}
	return method == http.MethodDelete && !strings.HasSuffix(rest, "/get")
}

func allowedNetwork(method, value string) bool {
	if !strings.HasPrefix(value, "/networks/") {
		return false
	}
	rest := strings.TrimPrefix(value, "/networks/")
	parts := strings.Split(rest, "/")
	if len(parts) == 1 && validIdentifier(parts[0]) {
		return method == http.MethodGet || method == http.MethodDelete
	}
	if len(parts) == 2 && validIdentifier(parts[0]) && (parts[1] == "connect" || parts[1] == "disconnect") {
		return method == http.MethodPost
	}
	return false
}

func allowedVolume(method, value string) bool {
	if !strings.HasPrefix(value, "/volumes/") {
		return false
	}
	name := strings.TrimPrefix(value, "/volumes/")
	return validIdentifier(name) && (method == http.MethodGet || method == http.MethodDelete)
}

func allowedDistribution(method, value string) bool {
	if method != http.MethodGet || !strings.HasPrefix(value, "/distribution/") || !strings.HasSuffix(value, "/json") {
		return false
	}
	return strings.TrimSuffix(strings.TrimPrefix(value, "/distribution/"), "/json") != ""
}

func validIdentifier(value string) bool {
	return value != "" && value != "." && value != ".." && !strings.ContainsAny(value, "/\\\x00")
}

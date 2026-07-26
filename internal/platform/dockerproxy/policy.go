package dockerproxy

import (
	"net/http"
	"path"
	"regexp"
	"strings"
)

var apiVersionPrefix = regexp.MustCompile(`^/v[0-9]+\.[0-9]+`)

type Policy struct {
	ReadOnly bool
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
	if allowedContainer(method, normalized) || allowedImage(method, normalized) ||
		allowedNetwork(method, normalized) || allowedVolume(method, normalized) ||
		allowedDistribution(method, normalized) {
		return true
	}
	return false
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
	case "start", "stop", "restart", "kill", "pause", "unpause", "wait", "rename":
		return method == http.MethodPost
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
	if method == http.MethodPost && strings.HasSuffix(rest, "/tag") {
		return strings.TrimSuffix(rest, "/tag") != ""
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

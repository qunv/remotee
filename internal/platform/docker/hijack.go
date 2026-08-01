package docker

import (
	"bufio"
	"bytes"
	"context"
	"crypto/tls"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"path"
	"strconv"
	"strings"
	"time"
)

func (c *Client) Hijack(ctx context.Context, method, endpoint string, query url.Values, headers http.Header, body any) (net.Conn, *bufio.Reader, error) {
	if c.readOnly && method != http.MethodGet && method != http.MethodHead {
		return nil, nil, fmt.Errorf("Docker integration is read-only")
	}
	parsed, err := url.Parse(c.endpoint)
	if err != nil {
		return nil, nil, err
	}
	var connection net.Conn
	host := parsed.Host
	basePath := strings.TrimRight(parsed.Path, "/")
	switch parsed.Scheme {
	case "unix":
		socket := parsed.Path
		if socket == "" {
			socket = parsed.Host
		}
		connection, err = (&net.Dialer{Timeout: 10 * time.Second}).DialContext(ctx, "unix", socket)
		host, basePath = "docker", ""
	case "tcp", "http":
		connection, err = (&net.Dialer{Timeout: 10 * time.Second}).DialContext(ctx, "tcp", parsed.Host)
	case "https":
		dialer := &tls.Dialer{NetDialer: &net.Dialer{Timeout: 10 * time.Second}, Config: &tls.Config{MinVersion: tls.VersionTLS12, ServerName: parsed.Hostname()}}
		connection, err = dialer.DialContext(ctx, "tcp", parsed.Host)
	default:
		return nil, nil, fmt.Errorf("unsupported Docker endpoint scheme %q", parsed.Scheme)
	}
	if err != nil {
		return nil, nil, err
	}
	closeOnError := true
	defer func() {
		if closeOnError {
			_ = connection.Close()
		}
	}()

	var requestBody io.Reader
	if body != nil {
		data, err := json.Marshal(body)
		if err != nil {
			return nil, nil, err
		}
		requestBody = bytes.NewReader(data)
	}
	if !strings.HasPrefix(endpoint, "/") {
		endpoint = "/" + endpoint
	}
	requestPath := path.Clean(basePath + endpoint)
	if requestPath == "." || !strings.HasPrefix(requestPath, "/") {
		requestPath = "/" + strings.TrimPrefix(requestPath, "/")
	}
	requestURL := &url.URL{Scheme: "http", Host: host, Path: requestPath, RawQuery: query.Encode()}
	request, err := http.NewRequestWithContext(ctx, method, requestURL.String(), requestBody)
	if err != nil {
		return nil, nil, err
	}
	request.Host = host
	for name, values := range headers {
		for _, value := range values {
			request.Header.Add(name, value)
		}
	}
	request.Header.Set("Connection", "Upgrade")
	request.Header.Set("Upgrade", "tcp")
	if body != nil {
		request.Header.Set("Content-Type", "application/json")
	}
	if err := request.Write(connection); err != nil {
		return nil, nil, err
	}
	reader := bufio.NewReaderSize(connection, 64<<10)
	response, err := http.ReadResponse(reader, request)
	if err != nil {
		return nil, nil, err
	}
	if response.StatusCode != http.StatusSwitchingProtocols {
		data, _ := io.ReadAll(io.LimitReader(response.Body, 1<<20))
		_ = response.Body.Close()
		message := strings.TrimSpace(string(data))
		if message == "" {
			message = "Docker hijack returned HTTP " + strconv.Itoa(response.StatusCode)
		}
		return nil, nil, &APIError{Method: method, Endpoint: endpoint, Status: response.StatusCode, Message: message}
	}
	closeOnError = false
	return connection, reader, nil
}

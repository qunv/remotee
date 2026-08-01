package docker

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"
)

type APIError struct {
	Method   string
	Endpoint string
	Status   int
	Message  string
}

func (e *APIError) Error() string {
	if e.Message != "" {
		return e.Message
	}
	return fmt.Sprintf("Docker daemon returned HTTP %d", e.Status)
}

type Client struct {
	http           *http.Client
	baseURL        string
	endpoint       string
	readOnly       bool
	defaultTimeout time.Duration
}

func New(endpoint string, readOnly bool, timeout time.Duration) (*Client, error) {
	endpoint = strings.TrimSpace(endpoint)
	if endpoint == "" {
		return nil, fmt.Errorf("Docker endpoint is empty")
	}
	if !strings.Contains(endpoint, "://") {
		endpoint = "unix://" + endpoint
	}
	parsed, err := url.Parse(endpoint)
	if err != nil {
		return nil, fmt.Errorf("parse Docker endpoint: %w", err)
	}
	transport := &http.Transport{MaxIdleConns: 20, MaxIdleConnsPerHost: 20, IdleConnTimeout: 90 * time.Second}
	baseURL := ""
	switch parsed.Scheme {
	case "unix":
		socket := parsed.Path
		if socket == "" {
			socket = parsed.Host
		}
		if socket == "" {
			return nil, fmt.Errorf("Docker Unix socket path is empty")
		}
		transport.DialContext = func(ctx context.Context, _, _ string) (net.Conn, error) {
			return (&net.Dialer{}).DialContext(ctx, "unix", socket)
		}
		baseURL = "http://docker"
	case "tcp", "http", "https":
		if parsed.Host == "" {
			return nil, fmt.Errorf("Docker network endpoint host is empty")
		}
		scheme := parsed.Scheme
		if scheme == "tcp" {
			scheme = "http"
		}
		baseURL = (&url.URL{Scheme: scheme, Host: parsed.Host, Path: strings.TrimRight(parsed.Path, "/")}).String()
		transport.Proxy = http.ProxyFromEnvironment
	case "":
		return nil, fmt.Errorf("Docker endpoint scheme is empty")
	default:
		return nil, fmt.Errorf("unsupported Docker endpoint scheme %q", parsed.Scheme)
	}
	return &Client{
		http: &http.Client{Transport: transport}, baseURL: strings.TrimRight(baseURL, "/"), endpoint: endpoint,
		readOnly: readOnly, defaultTimeout: timeout,
	}, nil
}

func (c *Client) ReadOnly() bool { return c.readOnly }

func (c *Client) Do(ctx context.Context, method, endpoint string, query url.Values, body any, output any) error {
	return c.DoWithHeaders(ctx, method, endpoint, query, nil, body, output)
}

func (c *Client) DoWithHeaders(ctx context.Context, method, endpoint string, query url.Values, headers http.Header, body any, output any) error {
	if c.readOnly && method != http.MethodGet && method != http.MethodHead {
		return fmt.Errorf("Docker integration is read-only")
	}
	if _, hasDeadline := ctx.Deadline(); !hasDeadline && c.defaultTimeout > 0 {
		var cancel context.CancelFunc
		ctx, cancel = context.WithTimeout(ctx, c.defaultTimeout)
		defer cancel()
	}
	var reader io.Reader
	if body != nil {
		data, err := json.Marshal(body)
		if err != nil {
			return err
		}
		reader = bytes.NewReader(data)
	}
	if !strings.HasPrefix(endpoint, "/") {
		endpoint = "/" + endpoint
	}
	u := c.baseURL + endpoint
	if len(query) > 0 {
		u += "?" + query.Encode()
	}
	req, err := http.NewRequestWithContext(ctx, method, u, reader)
	if err != nil {
		return err
	}
	for name, values := range headers {
		for _, value := range values {
			req.Header.Add(name, value)
		}
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := c.http.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	limited := io.LimitReader(resp.Body, 16<<20)
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		data, _ := io.ReadAll(limited)
		message := strings.TrimSpace(string(data))
		var dockerError struct {
			Message string `json:"message"`
		}
		if json.Unmarshal(data, &dockerError) == nil && dockerError.Message != "" {
			message = dockerError.Message
		}
		return &APIError{Method: method, Endpoint: endpoint, Status: resp.StatusCode, Message: message}
	}
	if output == nil {
		_, _ = io.Copy(io.Discard, limited)
		return nil
	}
	if writer, ok := output.(io.Writer); ok {
		_, err = io.Copy(writer, limited)
		return err
	}
	return json.NewDecoder(limited).Decode(output)
}

func (c *Client) DoRaw(ctx context.Context, method, endpoint string, query url.Values, contentType string, body io.Reader, output io.Writer) error {
	return c.DoRawWithHeaders(ctx, method, endpoint, query, nil, contentType, body, output)
}

func (c *Client) DoRawWithHeaders(ctx context.Context, method, endpoint string, query url.Values, headers http.Header, contentType string, body io.Reader, output io.Writer) error {
	if c.readOnly && method != http.MethodGet && method != http.MethodHead {
		return fmt.Errorf("Docker integration is read-only")
	}
	if _, hasDeadline := ctx.Deadline(); !hasDeadline && c.defaultTimeout > 0 {
		var cancel context.CancelFunc
		ctx, cancel = context.WithTimeout(ctx, c.defaultTimeout)
		defer cancel()
	}
	if !strings.HasPrefix(endpoint, "/") {
		endpoint = "/" + endpoint
	}
	u := c.baseURL + endpoint
	if len(query) > 0 {
		u += "?" + query.Encode()
	}
	req, err := http.NewRequestWithContext(ctx, method, u, body)
	if err != nil {
		return err
	}
	for name, values := range headers {
		for _, value := range values {
			req.Header.Add(name, value)
		}
	}
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	resp, err := c.http.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		data, _ := io.ReadAll(io.LimitReader(resp.Body, 16<<20))
		message := strings.TrimSpace(string(data))
		var dockerError struct {
			Message string `json:"message"`
		}
		if json.Unmarshal(data, &dockerError) == nil && dockerError.Message != "" {
			message = dockerError.Message
		}
		return &APIError{Method: method, Endpoint: endpoint, Status: resp.StatusCode, Message: message}
	}
	if output == nil {
		_, err = io.Copy(io.Discard, resp.Body)
		return err
	}
	_, err = io.Copy(output, resp.Body)
	return err
}

func EscapeID(value string) string { return url.PathEscape(value) }

package stacks

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"sync"
	"time"

	platformcrypto "github.com/qunv/remotee/internal/platform/crypto"
)

type targetLimiter struct {
	limit int
	gate  chan struct{}
}

type TargetManager struct {
	repository *Repository
	local      *ComposeManager
	box        *platformcrypto.Box
	logger     *slog.Logger
	http       *http.Client
	mu         sync.Mutex
	limiters   map[int64]*targetLimiter
}

func NewTargetManager(repository *Repository, local *ComposeManager, box *platformcrypto.Box, logger *slog.Logger) *TargetManager {
	if logger == nil {
		logger = slog.Default()
	}
	client := &http.Client{Transport: &http.Transport{
		Proxy: http.ProxyFromEnvironment, MaxIdleConns: 40, MaxIdleConnsPerHost: 10,
		IdleConnTimeout: 90 * time.Second, TLSHandshakeTimeout: 10 * time.Second,
	}}
	client.CheckRedirect = func(_ *http.Request, _ []*http.Request) error {
		return http.ErrUseLastResponse
	}
	return &TargetManager{
		repository: repository, local: local, box: box, logger: logger,
		http: client, limiters: map[int64]*targetLimiter{},
	}
}

func (m *TargetManager) Validate(ctx context.Context, serverID int64, key, composeYAML string, environment, secrets map[string]string, allowPrivileged bool) (Validation, error) {
	var output Validation
	err := m.withServer(ctx, serverID, func(operation context.Context, server Server) error {
		if server.Type == "local" {
			value, err := m.local.Validate(operation, key, composeYAML, environment, secrets, allowPrivileged)
			output = value
			return err
		}
		return m.agentJSON(operation, server, http.MethodPost, "/v1/compose/validate", map[string]any{
			"key": key, "composeYaml": composeYAML, "environment": environment,
			"secrets": secrets, "allowPrivileged": allowPrivileged,
		}, &output)
	})
	return output, err
}

func (m *TargetManager) Deploy(ctx context.Context, serverID int64, key, composeYAML string, environment, secrets map[string]string, action string) (string, error) {
	var response struct {
		Output string `json:"output"`
	}
	err := m.withServer(ctx, serverID, func(operation context.Context, server Server) error {
		if server.Type == "local" {
			value, err := m.local.Deploy(operation, key, composeYAML, environment, secrets, action)
			response.Output = value
			return err
		}
		return m.agentJSON(operation, server, http.MethodPost, "/v1/compose/deploy", map[string]any{
			"key": key, "composeYaml": composeYAML, "environment": environment,
			"secrets": secrets, "action": action,
		}, &response)
	})
	return response.Output, err
}

func (m *TargetManager) Materialize(ctx context.Context, serverID int64, key, composeYAML string, environment, secrets map[string]string) (string, error) {
	var response struct {
		Output string `json:"output"`
	}
	err := m.withServer(ctx, serverID, func(operation context.Context, server Server) error {
		if server.Type == "local" {
			value, err := m.local.Materialize(operation, key, composeYAML, environment, secrets)
			response.Output = value
			return err
		}
		return m.agentJSON(operation, server, http.MethodPost, "/v1/compose/materialize", map[string]any{
			"key": key, "composeYaml": composeYAML, "environment": environment, "secrets": secrets,
		}, &response)
	})
	return response.Output, err
}

func (m *TargetManager) Action(ctx context.Context, serverID int64, key, action string) (string, error) {
	var response struct {
		Output string `json:"output"`
	}
	err := m.withServer(ctx, serverID, func(operation context.Context, server Server) error {
		if server.Type == "local" {
			value, err := m.local.Action(operation, key, action)
			response.Output = value
			return err
		}
		return m.agentJSON(operation, server, http.MethodPost, "/v1/compose/action", map[string]any{"key": key, "action": action}, &response)
	})
	return response.Output, err
}

func (m *TargetManager) Logs(ctx context.Context, serverID int64, key string, tail int) (string, int, error) {
	var response struct {
		Logs string `json:"logs"`
		Tail int    `json:"tail"`
	}
	err := m.withServer(ctx, serverID, func(operation context.Context, server Server) error {
		if server.Type == "local" {
			logs, actual, err := m.local.Logs(operation, key, tail)
			response.Logs, response.Tail = logs, actual
			return err
		}
		return m.agentJSON(operation, server, http.MethodPost, "/v1/compose/logs", map[string]any{"key": key, "tail": tail}, &response)
	})
	return response.Logs, response.Tail, err
}

func (m *TargetManager) Inspect(ctx context.Context, serverID int64, key string) ([]map[string]any, error) {
	var response struct {
		Items []map[string]any `json:"items"`
	}
	err := m.withServer(ctx, serverID, func(operation context.Context, server Server) error {
		if server.Type == "local" {
			items, err := m.local.Inspect(operation, key)
			response.Items = items
			return err
		}
		return m.agentJSON(operation, server, http.MethodPost, "/v1/compose/inspect", map[string]any{"key": key}, &response)
	})
	return response.Items, err
}

func (m *TargetManager) RemoveProjectFiles(ctx context.Context, serverID int64, key string) error {
	return m.withServer(ctx, serverID, func(operation context.Context, server Server) error {
		if server.Type == "local" {
			return m.local.RemoveProjectFiles(key)
		}
		return m.agentJSON(operation, server, http.MethodPost, "/v1/compose/remove", map[string]any{"key": key}, nil)
	})
}

func (m *TargetManager) Available(ctx context.Context, serverID int64) (bool, string) {
	var response struct {
		Available bool   `json:"available"`
		Message   string `json:"message"`
	}
	err := m.withServer(ctx, serverID, func(operation context.Context, server Server) error {
		if server.Type == "local" {
			response.Available, response.Message = m.local.Available(operation)
			return nil
		}
		return m.agentJSON(operation, server, http.MethodGet, "/v1/health", nil, &response)
	})
	if err != nil {
		return false, err.Error()
	}
	return response.Available, response.Message
}

func (m *TargetManager) Server(ctx context.Context, id int64) (Server, error) {
	server, ok, err := m.repository.Server(ctx, id)
	if err != nil {
		return Server{}, err
	}
	if !ok || !server.Enabled {
		return Server{}, fmt.Errorf("Docker target is unavailable")
	}
	return server, nil
}

func (m *TargetManager) withServer(ctx context.Context, serverID int64, operation func(context.Context, Server) error) error {
	server, err := m.Server(ctx, serverID)
	if err != nil {
		return err
	}
	limiter := m.limiter(server)
	select {
	case limiter.gate <- struct{}{}:
		defer func() { <-limiter.gate }()
	case <-ctx.Done():
		return ctx.Err()
	}
	operationCtx := ctx
	cancel := func() {}
	if server.TimeoutSeconds > 0 {
		operationCtx, cancel = context.WithTimeout(ctx, time.Duration(server.TimeoutSeconds)*time.Second)
	}
	defer cancel()
	return operation(operationCtx, server)
}

func (m *TargetManager) limiter(server Server) *targetLimiter {
	m.mu.Lock()
	defer m.mu.Unlock()
	current := m.limiters[server.ID]
	if current == nil || current.limit != server.ConcurrencyLimit {
		current = &targetLimiter{limit: server.ConcurrencyLimit, gate: make(chan struct{}, server.ConcurrencyLimit)}
		m.limiters[server.ID] = current
	}
	return current
}

func (m *TargetManager) agentJSON(ctx context.Context, server Server, method, path string, body, output any) error {
	token, err := m.box.Decrypt(server.AgentTokenCipher)
	if err != nil {
		return fmt.Errorf("decrypt Remotee agent token: %w", err)
	}
	var reader io.Reader
	if body != nil {
		data, err := json.Marshal(body)
		if err != nil {
			return err
		}
		reader = bytes.NewReader(data)
	}
	request, err := http.NewRequestWithContext(ctx, method, strings.TrimRight(server.Endpoint, "/")+path, reader)
	if err != nil {
		return err
	}
	request.Header.Set("Authorization", "Bearer "+string(token))
	request.Header.Set("Accept", "application/json")
	if body != nil {
		request.Header.Set("Content-Type", "application/json")
	}
	response, err := m.http.Do(request)
	if err != nil {
		return err
	}
	defer response.Body.Close()
	limited := io.LimitReader(response.Body, 16<<20)
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		data, _ := io.ReadAll(limited)
		var remoteError struct {
			Message string `json:"message"`
		}
		_ = json.Unmarshal(data, &remoteError)
		if remoteError.Message == "" {
			remoteError.Message = strings.TrimSpace(string(data))
		}
		if remoteError.Message == "" {
			remoteError.Message = fmt.Sprintf("Remotee agent returned HTTP %d", response.StatusCode)
		}
		return errors.New(remoteError.Message)
	}
	if output == nil {
		_, err = io.Copy(io.Discard, limited)
		return err
	}
	return json.NewDecoder(limited).Decode(output)
}

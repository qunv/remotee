package agent

import (
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/qunv/remotee/internal/stacks"
)

type Config struct {
	Listen      string
	Token       string
	StackRoot   string
	ImportRoots []string
	DockerHost  string
}

func ConfigFromEnvironment() (Config, error) {
	cfg := Config{
		Listen: os.Getenv("REMOTEE_AGENT_LISTEN"), Token: os.Getenv("REMOTEE_AGENT_TOKEN"),
		StackRoot: os.Getenv("REMOTEE_AGENT_STACK_ROOT"), DockerHost: os.Getenv("REMOTEE_AGENT_DOCKER_HOST"),
	}
	if cfg.Listen == "" {
		cfg.Listen = ":8090"
	}
	if cfg.StackRoot == "" {
		cfg.StackRoot = "/opt/remotee-agent/stacks"
	}
	if cfg.DockerHost == "" {
		cfg.DockerHost = "unix:///var/run/docker.sock"
	}
	for _, item := range strings.Split(os.Getenv("REMOTEE_AGENT_IMPORT_ROOTS"), ",") {
		if item = strings.TrimSpace(item); item != "" {
			cfg.ImportRoots = append(cfg.ImportRoots, item)
		}
	}
	if len(cfg.Token) < 24 {
		return Config{}, fmt.Errorf("REMOTEE_AGENT_TOKEN must contain at least 24 characters")
	}
	return cfg, nil
}

type Service struct {
	config  Config
	compose *stacks.ComposeManager
	logger  *slog.Logger
}

func New(cfg Config, logger *slog.Logger) (*Service, error) {
	compose, err := stacks.NewComposeManager(cfg.StackRoot, cfg.ImportRoots, cfg.DockerHost)
	if err != nil {
		return nil, err
	}
	if logger == nil {
		logger = slog.Default()
	}
	return &Service{config: cfg, compose: compose, logger: logger}, nil
}

func (s *Service) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/health", s.health)
	mux.HandleFunc("POST /v1/compose/validate", s.validate)
	mux.HandleFunc("POST /v1/compose/materialize", s.materialize)
	mux.HandleFunc("POST /v1/compose/deploy", s.deploy)
	mux.HandleFunc("POST /v1/compose/action", s.action)
	mux.HandleFunc("POST /v1/compose/logs", s.logs)
	mux.HandleFunc("POST /v1/compose/inspect", s.inspect)
	mux.HandleFunc("POST /v1/compose/remove", s.remove)
	return s.authorize(mux)
}

func (s *Service) Run(ctx context.Context) error {
	server := &http.Server{
		Addr: s.config.Listen, Handler: s.Handler(), ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout: 30 * time.Second, WriteTimeout: 0, IdleTimeout: 60 * time.Second,
		MaxHeaderBytes: 32 << 10,
	}
	errorsCh := make(chan error, 1)
	go func() {
		s.logger.Info("Remotee agent listening", "address", server.Addr)
		errorsCh <- server.ListenAndServe()
	}()
	select {
	case <-ctx.Done():
		shutdown, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		return server.Shutdown(shutdown)
	case err := <-errorsCh:
		if errors.Is(err, http.ErrServerClosed) {
			return nil
		}
		return err
	}
}

func (s *Service) authorize(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		value := strings.TrimSpace(strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer "))
		if len(value) != len(s.config.Token) || subtle.ConstantTimeCompare([]byte(value), []byte(s.config.Token)) != 1 {
			writeJSON(w, http.StatusUnauthorized, map[string]any{"message": "Invalid Remotee agent token."})
			return
		}
		next.ServeHTTP(w, r)
	})
}

type composePayload struct {
	Key             string            `json:"key"`
	ComposeYAML     string            `json:"composeYaml"`
	Environment     map[string]string `json:"environment"`
	Secrets         map[string]string `json:"secrets"`
	AllowPrivileged bool              `json:"allowPrivileged"`
	Action          string            `json:"action"`
	Tail            int               `json:"tail"`
}

func (s *Service) health(w http.ResponseWriter, r *http.Request) {
	available, message := s.compose.Available(r.Context())
	status := http.StatusOK
	if !available {
		status = http.StatusServiceUnavailable
	}
	writeJSON(w, status, map[string]any{"available": available, "message": message, "service": "remotee-agent"})
}

func (s *Service) validate(w http.ResponseWriter, r *http.Request) {
	input, ok := decodePayload(w, r)
	if !ok {
		return
	}
	value, err := s.compose.Validate(r.Context(), input.Key, input.ComposeYAML, input.Environment, input.Secrets, input.AllowPrivileged)
	if err != nil {
		writeOperationError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, value)
}

func (s *Service) materialize(w http.ResponseWriter, r *http.Request) {
	input, ok := decodePayload(w, r)
	if !ok {
		return
	}
	output, err := s.compose.Materialize(r.Context(), input.Key, input.ComposeYAML, input.Environment, input.Secrets)
	if err != nil {
		writeOperationError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"output": output})
}

func (s *Service) deploy(w http.ResponseWriter, r *http.Request) {
	input, ok := decodePayload(w, r)
	if !ok {
		return
	}
	output, err := s.compose.Deploy(r.Context(), input.Key, input.ComposeYAML, input.Environment, input.Secrets, input.Action)
	if err != nil {
		writeOperationError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"output": output})
}

func (s *Service) action(w http.ResponseWriter, r *http.Request) {
	input, ok := decodePayload(w, r)
	if !ok {
		return
	}
	output, err := s.compose.Action(r.Context(), input.Key, input.Action)
	if err != nil {
		writeOperationError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"output": output})
}

func (s *Service) logs(w http.ResponseWriter, r *http.Request) {
	input, ok := decodePayload(w, r)
	if !ok {
		return
	}
	output, tail, err := s.compose.Logs(r.Context(), input.Key, input.Tail)
	if err != nil {
		writeOperationError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"logs": output, "tail": tail})
}

func (s *Service) inspect(w http.ResponseWriter, r *http.Request) {
	input, ok := decodePayload(w, r)
	if !ok {
		return
	}
	items, err := s.compose.Inspect(r.Context(), input.Key)
	if err != nil {
		writeOperationError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"items": items})
}

func (s *Service) remove(w http.ResponseWriter, r *http.Request) {
	input, ok := decodePayload(w, r)
	if !ok {
		return
	}
	if err := s.compose.RemoveProjectFiles(input.Key); err != nil {
		writeOperationError(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true})
}

func decodePayload(w http.ResponseWriter, r *http.Request) (composePayload, bool) {
	var input composePayload
	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4<<20))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(&input); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"message": "Invalid Remotee agent request."})
		return composePayload{}, false
	}
	var trailing any
	if err := decoder.Decode(&trailing); err != io.EOF {
		writeJSON(w, http.StatusBadRequest, map[string]any{"message": "Remotee agent request contains trailing data."})
		return composePayload{}, false
	}
	if input.Environment == nil {
		input.Environment = map[string]string{}
	}
	if input.Secrets == nil {
		input.Secrets = map[string]string{}
	}
	return input, true
}

func writeOperationError(w http.ResponseWriter, err error) {
	writeJSON(w, http.StatusBadGateway, map[string]any{"message": err.Error()})
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}

func ParseIntEnvironment(name string, fallback int) int {
	value, err := strconv.Atoi(strings.TrimSpace(os.Getenv(name)))
	if err != nil || value <= 0 {
		return fallback
	}
	return value
}

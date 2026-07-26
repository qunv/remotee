package officeworker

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
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"time"
)

const maxConverterLogBytes = 64 << 10

var supportedExtensions = map[string]struct{}{
	"doc": {}, "docx": {}, "odt": {}, "rtf": {},
	"xls": {}, "xlsx": {}, "ods": {},
	"ppt": {}, "pptx": {}, "odp": {},
}

type Options struct {
	Token          string
	Binary         string
	MaxInputBytes  int64
	MaxOutputBytes int64
	Timeout        time.Duration
	Concurrency    int
	Logger         *slog.Logger
}

type Service struct {
	options Options
	sem     chan struct{}
}

func New(options Options) (*Service, error) {
	options.Token = strings.TrimSpace(options.Token)
	if len(options.Token) < 32 {
		return nil, fmt.Errorf("office preview token must contain at least 32 characters")
	}
	if strings.TrimSpace(options.Binary) == "" {
		options.Binary = "libreoffice"
	}
	if options.MaxInputBytes <= 0 {
		options.MaxInputBytes = 64 << 20
	}
	if options.MaxOutputBytes <= 0 {
		options.MaxOutputBytes = 128 << 20
	}
	if options.Timeout <= 0 {
		options.Timeout = 2 * time.Minute
	}
	if options.Concurrency <= 0 {
		options.Concurrency = 1
	}
	if options.Logger == nil {
		options.Logger = slog.Default()
	}
	return &Service{options: options, sem: make(chan struct{}, options.Concurrency)}, nil
}

func (s *Service) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /healthz", s.health)
	mux.HandleFunc("POST /convert", s.convert)
	return mux
}

func (s *Service) health(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"status": "ok"})
}

func (s *Service) convert(w http.ResponseWriter, r *http.Request) {
	if !s.authorized(r.Header.Get("Authorization")) {
		writeJSON(w, http.StatusUnauthorized, map[string]any{"error": "unauthorized"})
		return
	}
	extension := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("extension")))
	if _, ok := supportedExtensions[extension]; !ok {
		writeJSON(w, http.StatusUnsupportedMediaType, map[string]any{"error": "unsupported office format"})
		return
	}
	if r.ContentLength > s.options.MaxInputBytes {
		writeJSON(w, http.StatusRequestEntityTooLarge, map[string]any{"error": "office input is too large"})
		return
	}
	select {
	case s.sem <- struct{}{}:
		defer func() { <-s.sem }()
	case <-r.Context().Done():
		return
	}
	work, err := os.MkdirTemp("", "remotee-office-")
	if err != nil {
		s.fail(w, http.StatusInternalServerError, "create temporary directory", err)
		return
	}
	defer os.RemoveAll(work)
	if err := os.Chmod(work, 0o700); err != nil {
		s.fail(w, http.StatusInternalServerError, "protect temporary directory", err)
		return
	}
	input := filepath.Join(work, "input."+extension)
	if err := writeLimitedFile(input, r.Body, s.options.MaxInputBytes); err != nil {
		status := http.StatusBadRequest
		if errors.Is(err, errTooLarge) {
			status = http.StatusRequestEntityTooLarge
		}
		s.fail(w, status, "read office input", err)
		return
	}
	output := filepath.Join(work, "output")
	profile := filepath.Join(work, "profile")
	home := filepath.Join(work, "home")
	for _, directory := range []string{output, profile, home} {
		if err := os.Mkdir(directory, 0o700); err != nil {
			s.fail(w, http.StatusInternalServerError, "prepare converter directories", err)
			return
		}
	}
	ctx, cancel := context.WithTimeout(r.Context(), s.options.Timeout)
	defer cancel()
	converterLog, err := runConverter(ctx, s.options.Binary, output, profile, home, input, work)
	if err != nil {
		if errors.Is(ctx.Err(), context.DeadlineExceeded) {
			s.fail(w, http.StatusGatewayTimeout, "office conversion timed out", err)
			return
		}
		s.options.Logger.Warn("office conversion failed", "error", err, "converter_output", converterLog)
		s.fail(w, http.StatusUnsupportedMediaType, "office conversion failed", err)
		return
	}
	pdf, size, err := findPDF(output, s.options.MaxOutputBytes)
	if err != nil {
		status := http.StatusUnsupportedMediaType
		if errors.Is(err, errTooLarge) {
			status = http.StatusRequestEntityTooLarge
		}
		s.fail(w, status, "invalid converter output", err)
		return
	}
	file, err := os.Open(pdf)
	if err != nil {
		s.fail(w, http.StatusInternalServerError, "open converter output", err)
		return
	}
	defer file.Close()
	w.Header().Set("Content-Type", "application/pdf")
	w.Header().Set("Content-Length", fmt.Sprintf("%d", size))
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	_, _ = io.Copy(w, file)
}

func (s *Service) authorized(value string) bool {
	const prefix = "Bearer "
	if !strings.HasPrefix(value, prefix) {
		return false
	}
	candidate := strings.TrimSpace(strings.TrimPrefix(value, prefix))
	if len(candidate) != len(s.options.Token) {
		return false
	}
	return subtle.ConstantTimeCompare([]byte(candidate), []byte(s.options.Token)) == 1
}

func (s *Service) fail(w http.ResponseWriter, status int, message string, err error) {
	s.options.Logger.Warn(message, "error", err)
	writeJSON(w, status, map[string]any{"error": message})
}

var errTooLarge = errors.New("data exceeds configured limit")

func writeLimitedFile(path string, source io.Reader, maximum int64) error {
	file, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	defer file.Close()
	written, err := io.Copy(file, io.LimitReader(source, maximum+1))
	if err != nil {
		return err
	}
	if written > maximum {
		return errTooLarge
	}
	if written == 0 {
		return fmt.Errorf("office input is empty")
	}
	return file.Sync()
}

func runConverter(ctx context.Context, binary, output, profile, home, input, work string) (string, error) {
	profileURL := "file://" + filepath.ToSlash(profile)
	command := exec.Command(binary,
		"--headless", "--nologo", "--nodefault", "--nofirststartwizard", "--nolockcheck",
		"-env:UserInstallation="+profileURL,
		"--convert-to", "pdf", "--outdir", output, input,
	)
	command.Dir = work
	command.Env = []string{
		"PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
		"HOME=" + home,
		"TMPDIR=" + work,
		"SAL_USE_VCLPLUGIN=svp",
		"LC_ALL=C.UTF-8",
	}
	command.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	log := &boundedWriter{maximum: maxConverterLogBytes}
	command.Stdout = log
	command.Stderr = log
	if err := command.Start(); err != nil {
		return log.String(), err
	}
	done := make(chan error, 1)
	go func() { done <- command.Wait() }()
	select {
	case err := <-done:
		return log.String(), err
	case <-ctx.Done():
		_ = syscall.Kill(-command.Process.Pid, syscall.SIGKILL)
		<-done
		return log.String(), ctx.Err()
	}
}

func findPDF(directory string, maximum int64) (string, int64, error) {
	entries, err := os.ReadDir(directory)
	if err != nil {
		return "", 0, err
	}
	for _, entry := range entries {
		if entry.IsDir() || !strings.EqualFold(filepath.Ext(entry.Name()), ".pdf") {
			continue
		}
		path := filepath.Join(directory, entry.Name())
		file, err := os.Open(path)
		if err != nil {
			continue
		}
		info, statErr := file.Stat()
		header := make([]byte, 5)
		_, readErr := io.ReadFull(file, header)
		_ = file.Close()
		if statErr != nil || readErr != nil || !info.Mode().IsRegular() || string(header) != "%PDF-" {
			continue
		}
		if info.Size() <= 0 || info.Size() > maximum {
			return "", 0, errTooLarge
		}
		return path, info.Size(), nil
	}
	return "", 0, fmt.Errorf("converter did not produce a valid PDF")
}

type boundedWriter struct {
	mu      sync.Mutex
	data    []byte
	maximum int
}

func (w *boundedWriter) Write(data []byte) (int, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	remaining := w.maximum - len(w.data)
	if remaining > 0 {
		remaining = min(remaining, len(data))
		w.data = append(w.data, data[:remaining]...)
	}
	return len(data), nil
}

func (w *boundedWriter) String() string {
	w.mu.Lock()
	defer w.mu.Unlock()
	return strings.TrimSpace(string(w.data))
}

func writeJSON(w http.ResponseWriter, status int, value any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(value)
}

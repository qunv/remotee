package stacks

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"

	composeplatform "github.com/qunv/remotee/internal/platform/compose"
	"github.com/qunv/remotee/internal/platform/filesystem"
)

var (
	stackKeyPattern        = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{1,62}$`)
	environmentNamePattern = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]{0,127}$`)
	secretNamePattern      = regexp.MustCompile(`^[A-Za-z0-9_.-]{1,128}$`)
)

type Validation struct {
	Config map[string]any
}

type DiscoveredProject struct {
	ComposeYAML      string
	Environment      map[string]string
	WorkingDirectory string
	ConfigFiles      []string
}

const composeProcessLimit = 4

type composeKeyLock struct {
	gate chan struct{}
	refs int
}

type ComposeManager struct {
	root        string
	importRoots []string
	runner      *composeplatform.Runner
	processes   chan struct{}
	locksMu     sync.Mutex
	locks       map[string]*composeKeyLock
}

func NewComposeManager(root string, importRoots []string, dockerHost string) (*ComposeManager, error) {
	absolute, err := filepath.Abs(root)
	if err != nil {
		return nil, err
	}
	if err := os.MkdirAll(absolute, 0o700); err != nil {
		return nil, err
	}
	if err := os.Chmod(absolute, 0o700); err != nil {
		return nil, err
	}
	canonicalRoots := make([]string, 0, len(importRoots))
	for _, configured := range importRoots {
		root, err := filepath.EvalSymlinks(configured)
		if err != nil {
			continue
		}
		root, err = filepath.Abs(root)
		if err == nil {
			canonicalRoots = append(canonicalRoots, filepath.Clean(root))
		}
	}
	runner := composeplatform.New()
	dockerHost = strings.TrimSpace(dockerHost)
	if dockerHost != "" {
		if !strings.Contains(dockerHost, "://") {
			dockerHost = "unix://" + dockerHost
		}
		runner.DockerHost = dockerHost
	}
	return &ComposeManager{
		root: filepath.Clean(absolute), importRoots: canonicalRoots, runner: runner,
		processes: make(chan struct{}, composeProcessLimit), locks: map[string]*composeKeyLock{},
	}, nil
}

func (m *ComposeManager) Available(ctx context.Context) (bool, string) {
	result, err := m.runCompose(ctx, "", 10*time.Second, m.runner.MaxOutput, "version", "--short")
	if err != nil {
		return false, resultMessage(result, err)
	}
	return true, ""
}

func (m *ComposeManager) ProjectDirectory(key string) (string, error) {
	if !validStackKey(key) {
		return "", fmt.Errorf("Mã stack không hợp lệ.")
	}
	return filepath.Join(m.root, key), nil
}

func (m *ComposeManager) Validate(ctx context.Context, key, composeYAML string, environment, secrets map[string]string, allowPrivileged bool) (Validation, error) {
	release, err := m.acquireKey(ctx, key)
	if err != nil {
		return Validation{}, err
	}
	defer release()
	if !validStackKey(key) {
		return Validation{}, fmt.Errorf("Mã stack không hợp lệ.")
	}
	if composeYAML == "" || len(composeYAML) > 1<<20 {
		return Validation{}, fmt.Errorf("compose.yaml phải có nội dung và nhỏ hơn 1 MB.")
	}
	validationDirectory, err := os.MkdirTemp(m.root, ".validate-"+key+"-")
	if err != nil {
		return Validation{}, fmt.Errorf("Không thể tạo thư mục lưu stack: %w", err)
	}
	defer os.RemoveAll(validationDirectory)
	if err := writeProjectFiles(validationDirectory, composeYAML, environment, secrets); err != nil {
		return Validation{}, err
	}
	result, err := m.runProject(ctx, key, validationDirectory, 30*time.Second, 4<<20, "config", "--format", "json")
	if err != nil {
		return Validation{}, errors.New(resultMessage(result, err))
	}
	var interpolated map[string]any
	if json.Unmarshal([]byte(result.Stdout), &interpolated) != nil || interpolated == nil {
		return Validation{}, fmt.Errorf("Không đọc được cấu hình chuẩn hoá từ Docker Compose.")
	}
	if err := composePolicy(interpolated, validationDirectory, allowPrivileged); err != nil {
		return Validation{}, err
	}
	structural, err := m.runProject(ctx, key, validationDirectory, 30*time.Second, 4<<20,
		"config", "--format", "json", "--no-interpolate", "--no-env-resolution")
	if err != nil {
		return Validation{}, errors.New(resultMessage(structural, err))
	}
	var config map[string]any
	if json.Unmarshal([]byte(structural.Stdout), &config) != nil || config == nil {
		return Validation{}, fmt.Errorf("Không đọc được cấu trúc Compose an toàn để lưu phiên bản.")
	}
	finalDirectory, _ := m.ProjectDirectory(key)
	replacePathPrefix(config, filepath.Clean(validationDirectory), filepath.Clean(finalDirectory))
	return Validation{Config: config}, nil
}

func (m *ComposeManager) Materialize(ctx context.Context, key, composeYAML string, environment, secrets map[string]string) (string, error) {
	release, err := m.acquireKey(ctx, key)
	if err != nil {
		return "", err
	}
	defer release()
	directory, err := m.ProjectDirectory(key)
	if err != nil {
		return "", err
	}
	if err := writeProjectFiles(directory, composeYAML, environment, secrets); err != nil {
		return "", err
	}
	return "Đã lưu cấu hình stack.", nil
}

func (m *ComposeManager) Deploy(ctx context.Context, key, composeYAML string, environment, secrets map[string]string, action string) (string, error) {
	release, err := m.acquireKey(ctx, key)
	if err != nil {
		return "", err
	}
	defer release()
	directory, err := m.ProjectDirectory(key)
	if err != nil {
		return "", err
	}
	if err := writeProjectFiles(directory, composeYAML, environment, secrets); err != nil {
		return "", err
	}
	return m.actionProject(ctx, key, directory, action)
}

func (m *ComposeManager) Action(ctx context.Context, key, action string) (string, error) {
	release, err := m.acquireKey(ctx, key)
	if err != nil {
		return "", err
	}
	defer release()
	directory, err := m.ProjectDirectory(key)
	if err != nil {
		return "", err
	}
	return m.actionProject(ctx, key, directory, action)
}

func (m *ComposeManager) actionProject(ctx context.Context, key, directory, action string) (string, error) {
	var timeout time.Duration
	var arguments []string
	switch action {
	case "start", "up":
		timeout, arguments = 5*time.Minute, []string{"up", "-d", "--remove-orphans"}
	case "stop":
		timeout, arguments = 2*time.Minute, []string{"stop"}
	case "restart":
		timeout, arguments = 3*time.Minute, []string{"restart"}
	case "rebuild":
		timeout, arguments = 15*time.Minute, []string{"up", "-d", "--build", "--remove-orphans"}
	case "pull":
		timeout, arguments = 15*time.Minute, []string{"pull"}
	case "down":
		timeout, arguments = 3*time.Minute, []string{"down", "--remove-orphans"}
	case "redeploy", "update":
		pulled, pullErr := m.runProject(ctx, key, directory, 15*time.Minute, 4<<20, "pull")
		if pullErr != nil {
			return "", errors.New(resultMessage(pulled, pullErr))
		}
		deployed, deployErr := m.runProject(ctx, key, directory, 10*time.Minute, 4<<20,
			"up", "-d", "--force-recreate", "--remove-orphans")
		output := joinOutput(pulled.Stdout, deployed.Stdout)
		if deployErr != nil {
			return output, errors.New(resultMessage(deployed, deployErr))
		}
		return output, nil
	default:
		return "", fmt.Errorf("Thao tác stack không được hỗ trợ.")
	}
	result, err := m.runProject(ctx, key, directory, timeout, 4<<20, arguments...)
	if err != nil {
		return result.Stdout, errors.New(resultMessage(result, err))
	}
	return strings.TrimSpace(result.Stdout), nil
}

func (m *ComposeManager) Logs(ctx context.Context, key string, tail int) (string, int, error) {
	release, err := m.acquireKey(ctx, key)
	if err != nil {
		return "", tail, err
	}
	defer release()
	tail = min(max(tail, 20), 2000)
	directory, err := m.ProjectDirectory(key)
	if err != nil {
		return "", tail, err
	}
	result, err := m.runProject(ctx, key, directory, 30*time.Second, 2<<20,
		"logs", "--no-color", "--timestamps", "--tail", fmt.Sprintf("%d", tail))
	if err != nil {
		return "", tail, errors.New(resultMessage(result, err))
	}
	return strings.TrimSpace(result.Stdout), tail, nil
}

func (m *ComposeManager) Inspect(ctx context.Context, key string) ([]map[string]any, error) {
	release, err := m.acquireKey(ctx, key)
	if err != nil {
		return nil, err
	}
	defer release()
	directory, err := m.ProjectDirectory(key)
	if err != nil {
		return nil, err
	}
	result, err := m.runProject(ctx, key, directory, 30*time.Second, 2<<20,
		"ps", "--all", "--format", "json")
	if err != nil {
		return nil, errors.New(resultMessage(result, err))
	}
	return parseComposeObjects(result.Stdout), nil
}

func (m *ComposeManager) RemoveProjectFiles(key string) error {
	release, err := m.acquireKey(context.Background(), key)
	if err != nil {
		return err
	}
	defer release()
	directory, err := m.ProjectDirectory(key)
	if err != nil {
		return err
	}
	for _, name := range []string{"compose.yaml", ".env", ".gitignore"} {
		if err := os.Remove(filepath.Join(directory, name)); err != nil && !errors.Is(err, os.ErrNotExist) {
			return err
		}
	}
	if err := os.RemoveAll(filepath.Join(directory, "secrets")); err != nil {
		return err
	}
	entries, err := os.ReadDir(directory)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	if len(entries) == 0 {
		return os.Remove(directory)
	}
	return nil
}

func (m *ComposeManager) LoadDiscovered(ctx context.Context, key, workingDirectory string, configFiles []string) (DiscoveredProject, error) {
	release, err := m.acquireKey(ctx, key)
	if err != nil {
		return DiscoveredProject{}, err
	}
	defer release()
	if !validStackKey(key) {
		return DiscoveredProject{}, fmt.Errorf("Mã project Compose không hợp lệ.")
	}
	working, err := filepath.EvalSymlinks(workingDirectory)
	if err != nil {
		return DiscoveredProject{}, fmt.Errorf("Thư mục Compose không nằm trong vùng được phép nhập hoặc chưa được mount vào Remotee.")
	}
	working, _ = filepath.Abs(working)
	if !m.importAllowed(working) {
		return DiscoveredProject{}, fmt.Errorf("Thư mục Compose không nằm trong vùng được phép nhập hoặc chưa được mount vào Remotee.")
	}
	canonicalFiles := make([]string, 0, len(configFiles))
	for _, configured := range configFiles {
		path := configured
		if !filepath.IsAbs(path) {
			path = filepath.Join(working, path)
		}
		path, err = filepath.EvalSymlinks(path)
		if err != nil || !m.importAllowed(path) {
			return DiscoveredProject{}, fmt.Errorf("Không thể đọc một file Compose của project trong vùng được phép.")
		}
		info, statErr := os.Stat(path)
		if statErr != nil || !info.Mode().IsRegular() {
			return DiscoveredProject{}, fmt.Errorf("Không thể đọc một file Compose của project trong vùng được phép.")
		}
		canonicalFiles = append(canonicalFiles, path)
	}
	arguments := []string{"--ansi", "never", "-p", key, "--project-directory", working}
	for _, path := range canonicalFiles {
		arguments = append(arguments, "-f", path)
	}
	arguments = append(arguments, "config", "--no-interpolate", "--no-env-resolution")
	result, err := m.runCompose(ctx, working, 45*time.Second, 4<<20, arguments...)
	if err != nil {
		return DiscoveredProject{}, errors.New(resultMessage(result, err))
	}
	composeYAML := strings.TrimSpace(result.Stdout)
	if composeYAML == "" || len(composeYAML) > 1<<20 {
		return DiscoveredProject{}, fmt.Errorf("Cấu hình Compose sau khi chuẩn hoá rỗng hoặc vượt quá 1 MB.")
	}
	environment, err := loadDotEnv(filepath.Join(working, ".env"))
	if err != nil {
		return DiscoveredProject{}, err
	}
	return DiscoveredProject{ComposeYAML: composeYAML, Environment: environment,
		WorkingDirectory: working, ConfigFiles: canonicalFiles}, nil
}

func (m *ComposeManager) runProject(ctx context.Context, key, directory string, timeout time.Duration, maxOutput int, arguments ...string) (composeplatform.Result, error) {
	if _, err := os.Stat(filepath.Join(directory, "compose.yaml")); err != nil {
		return composeplatform.Result{}, fmt.Errorf("Chưa có compose.yaml được materialize cho stack.")
	}
	prefix := []string{"--ansi", "never", "-p", key,
		"--project-directory", directory, "-f", filepath.Join(directory, "compose.yaml"),
		"--env-file", filepath.Join(directory, ".env")}
	return m.runCompose(ctx, directory, timeout, maxOutput, append(prefix, arguments...)...)
}

func (m *ComposeManager) acquireKey(ctx context.Context, key string) (func(), error) {
	m.locksMu.Lock()
	entry := m.locks[key]
	if entry == nil {
		entry = &composeKeyLock{gate: make(chan struct{}, 1)}
		entry.gate <- struct{}{}
		m.locks[key] = entry
	}
	entry.refs++
	m.locksMu.Unlock()

	select {
	case <-entry.gate:
		return func() {
			entry.gate <- struct{}{}
			m.releaseKeyReference(key, entry)
		}, nil
	case <-ctx.Done():
		m.releaseKeyReference(key, entry)
		return nil, ctx.Err()
	}
}

func (m *ComposeManager) releaseKeyReference(key string, entry *composeKeyLock) {
	m.locksMu.Lock()
	defer m.locksMu.Unlock()
	entry.refs--
	if entry.refs == 0 && m.locks[key] == entry {
		delete(m.locks, key)
	}
}

func (m *ComposeManager) runCompose(ctx context.Context, directory string, timeout time.Duration, maxOutput int, arguments ...string) (composeplatform.Result, error) {
	select {
	case m.processes <- struct{}{}:
		defer func() { <-m.processes }()
	case <-ctx.Done():
		return composeplatform.Result{}, ctx.Err()
	}
	runner := *m.runner
	runner.MaxOutput = maxOutput
	return runner.RunWithTimeout(ctx, directory, timeout, arguments...)
}

func writeProjectFiles(directory, composeYAML string, environment, secrets map[string]string) error {
	if len(environment) > 300 || len(secrets) > 100 {
		return fmt.Errorf("Stack có quá nhiều environment hoặc secret.")
	}
	if err := os.MkdirAll(directory, 0o700); err != nil {
		return fmt.Errorf("Không thể tạo thư mục stack: %w", err)
	}
	if err := os.Chmod(directory, 0o700); err != nil {
		return err
	}
	if err := filesystem.AtomicWrite(filepath.Join(directory, "compose.yaml"), 0o600, 1<<20, strings.NewReader(composeYAML)); err != nil {
		return fmt.Errorf("Không thể ghi tệp compose.yaml: %w", err)
	}
	names := sortedKeys(environment)
	var env strings.Builder
	for _, name := range names {
		value := environment[name]
		if !environmentNamePattern.MatchString(name) || len(value) > 16384 {
			return fmt.Errorf("Biến môi trường '%s' không hợp lệ.", name)
		}
		env.WriteString(name)
		env.WriteByte('=')
		env.WriteString(quoteDotEnv(value))
		env.WriteByte('\n')
	}
	if err := filesystem.AtomicWrite(filepath.Join(directory, ".env"), 0o600, 0, strings.NewReader(env.String())); err != nil {
		return fmt.Errorf("Không thể ghi tệp .env: %w", err)
	}
	secretDirectory := filepath.Join(directory, "secrets")
	if err := os.MkdirAll(secretDirectory, 0o700); err != nil {
		return fmt.Errorf("Không thể tạo thư mục secrets: %w", err)
	}
	if err := os.Chmod(secretDirectory, 0o700); err != nil {
		return err
	}
	retained := map[string]struct{}{}
	for _, name := range sortedKeys(secrets) {
		value := secrets[name]
		if !secretNamePattern.MatchString(name) || name == "." || name == ".." || len(value) > 65536 {
			return fmt.Errorf("Secret '%s' không hợp lệ.", name)
		}
		retained[name] = struct{}{}
		if err := filesystem.AtomicWrite(filepath.Join(secretDirectory, name), 0o600, 65536, strings.NewReader(value)); err != nil {
			return fmt.Errorf("Không thể ghi secret '%s': %w", name, err)
		}
	}
	entries, err := os.ReadDir(secretDirectory)
	if err != nil {
		return err
	}
	for _, entry := range entries {
		if _, ok := retained[entry.Name()]; ok {
			continue
		}
		if entry.Type()&os.ModeSymlink != 0 || entry.Type().IsRegular() {
			if err := os.Remove(filepath.Join(secretDirectory, entry.Name())); err != nil {
				return err
			}
		}
	}
	ignorePath := filepath.Join(directory, ".gitignore")
	if _, err := os.Lstat(ignorePath); errors.Is(err, os.ErrNotExist) {
		if err := filesystem.AtomicWrite(ignorePath, 0o600, 0, strings.NewReader(".env\nsecrets/\n")); err != nil {
			return err
		}
	}
	return nil
}

func composePolicy(config map[string]any, validationDirectory string, allowPrivileged bool) error {
	services, ok := config["services"].(map[string]any)
	if !ok || len(services) == 0 {
		return fmt.Errorf("Compose phải khai báo ít nhất một service.")
	}
	if len(services) > 50 {
		return fmt.Errorf("Một stack chỉ được tối đa 50 service.")
	}
	if allowPrivileged {
		return nil
	}
	allowedRoot := filepath.Clean(validationDirectory)
	for serviceName, raw := range services {
		service, _ := raw.(map[string]any)
		if privileged, _ := service["privileged"].(bool); privileged {
			return fmt.Errorf("Service '%s' yêu cầu privileged; chỉ admin được phép.", serviceName)
		}
		for _, field := range []string{"network_mode", "pid", "ipc", "uts"} {
			if value, _ := service[field].(string); value == "host" {
				return fmt.Errorf("Service '%s' dùng %s=host; chỉ admin được phép.", serviceName, field)
			}
		}
		if nonEmptyArray(service["devices"]) || nonEmptyArray(service["cap_add"]) {
			return fmt.Errorf("Service '%s' yêu cầu device hoặc Linux capability; chỉ admin được phép.", serviceName)
		}
		volumes, _ := service["volumes"].([]any)
		for _, rawVolume := range volumes {
			volume, _ := rawVolume.(map[string]any)
			source, _ := volume["source"].(string)
			target, _ := volume["target"].(string)
			if source == "/var/run/docker.sock" || target == "/var/run/docker.sock" {
				return fmt.Errorf("Không cho phép gắn Docker socket trong stack của operator.")
			}
			if kind, _ := volume["type"].(string); kind == "bind" && !pathWithin(source, allowedRoot) {
				return fmt.Errorf("Service '%s' bind mount ra ngoài thư mục stack; chỉ admin được phép.", serviceName)
			}
		}
	}
	return nil
}

func replacePathPrefix(value any, source, target string) {
	switch current := value.(type) {
	case map[string]any:
		for key, child := range current {
			if text, ok := child.(string); ok && pathWithin(text, source) {
				current[key] = target + strings.TrimPrefix(filepath.Clean(text), filepath.Clean(source))
			} else {
				replacePathPrefix(child, source, target)
			}
		}
	case []any:
		for index, child := range current {
			if text, ok := child.(string); ok && pathWithin(text, source) {
				current[index] = target + strings.TrimPrefix(filepath.Clean(text), filepath.Clean(source))
			} else {
				replacePathPrefix(child, source, target)
			}
		}
	}
}

func (m *ComposeManager) importAllowed(path string) bool {
	for _, root := range m.importRoots {
		if pathWithin(path, root) {
			return true
		}
	}
	return false
}

func pathWithin(path, root string) bool {
	path, root = filepath.Clean(path), filepath.Clean(root)
	relative, err := filepath.Rel(root, path)
	return err == nil && relative != ".." && !strings.HasPrefix(relative, ".."+string(filepath.Separator))
}

func parseComposeObjects(output string) []map[string]any {
	output = strings.TrimSpace(output)
	if output == "" {
		return []map[string]any{}
	}
	var array []map[string]any
	if json.Unmarshal([]byte(output), &array) == nil {
		return array
	}
	var object map[string]any
	if json.Unmarshal([]byte(output), &object) == nil {
		return []map[string]any{object}
	}
	items := make([]map[string]any, 0)
	scanner := bufio.NewScanner(strings.NewReader(output))
	scanner.Buffer(make([]byte, 64<<10), 2<<20)
	for scanner.Scan() {
		var item map[string]any
		if json.Unmarshal(scanner.Bytes(), &item) == nil {
			items = append(items, item)
		}
	}
	return items
}

func loadDotEnv(path string) (map[string]string, error) {
	environment := map[string]string{}
	file, err := os.Open(path)
	if errors.Is(err, os.ErrNotExist) {
		return environment, nil
	}
	if err != nil {
		return nil, fmt.Errorf("Không thể đọc tệp .env của project.")
	}
	defer file.Close()
	if info, err := file.Stat(); err != nil || !info.Mode().IsRegular() || info.Size() > 1<<20 {
		return nil, fmt.Errorf("Tệp .env của project vượt quá 1 MB hoặc không hợp lệ.")
	}
	scanner := bufio.NewScanner(io.LimitReader(file, 1<<20))
	for lineNumber := 1; scanner.Scan(); lineNumber++ {
		line := strings.TrimSpace(strings.TrimSuffix(scanner.Text(), "\r"))
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		line = strings.TrimSpace(strings.TrimPrefix(line, "export "))
		separator := strings.IndexByte(line, '=')
		if separator < 0 {
			continue
		}
		name := strings.TrimSpace(line[:separator])
		if !environmentNamePattern.MatchString(name) {
			return nil, fmt.Errorf("Tên biến môi trường ở dòng %d không hợp lệ.", lineNumber)
		}
		value := decodeDotEnv(strings.TrimSpace(line[separator+1:]))
		if len(value) > 16384 {
			return nil, fmt.Errorf("Giá trị biến môi trường '%s' quá dài.", name)
		}
		environment[name] = value
	}
	return environment, scanner.Err()
}

func decodeDotEnv(value string) string {
	if len(value) >= 2 && value[0] == '\'' && value[len(value)-1] == '\'' {
		return value[1 : len(value)-1]
	}
	if len(value) >= 2 && value[0] == '"' && value[len(value)-1] == '"' {
		quoted := value[1 : len(value)-1]
		replacer := strings.NewReplacer(`\n`, "\n", `\r`, "\r", `\t`, "\t", `\\`, `\`, `\"`, `"`)
		return replacer.Replace(quoted)
	}
	for index, character := range value {
		if character == '#' && (index == 0 || value[index-1] == ' ' || value[index-1] == '\t') {
			value = value[:index]
			break
		}
	}
	return strings.TrimSpace(value)
}

func quoteDotEnv(value string) string {
	replacer := strings.NewReplacer(`\`, `\\`, `"`, `\"`, "\n", `\n`, "\r", `\r`, "\t", `\t`)
	return `"` + replacer.Replace(value) + `"`
}

func validStackKey(value string) bool { return stackKeyPattern.MatchString(value) }
func nonEmptyArray(value any) bool    { items, ok := value.([]any); return ok && len(items) > 0 }
func sortedKeys[V any](values map[string]V) []string {
	keys := make([]string, 0, len(values))
	for key := range values {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	return keys
}
func resultMessage(result composeplatform.Result, err error) string {
	message := strings.TrimSpace(joinOutput(result.Stdout, result.Stderr))
	if message != "" {
		return message
	}
	if err != nil {
		return err.Error()
	}
	return "Docker Compose không chấp nhận cấu hình."
}
func joinOutput(left, right string) string {
	left, right = strings.TrimSpace(left), strings.TrimSpace(right)
	if left == "" {
		return right
	}
	if right == "" {
		return left
	}
	return left + "\n" + right
}

package privatedrive

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"mime"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/qunv/server-manager/remotee/internal/platform/httpx"
)

const (
	defaultOfficePreviewMaxInputBytes  = int64(64 << 20)
	defaultOfficePreviewMaxOutputBytes = int64(128 << 20)
	defaultOfficePreviewTimeout        = 2 * time.Minute
	defaultOfficePreviewCacheRetention = 7 * 24 * time.Hour
	defaultOfficePreviewConcurrency    = 1
	maxOfficeConverterOutputBytes      = 64 << 10
)

var (
	ErrOfficePreviewUnsupported = errors.New("office preview format is unsupported")
	ErrOfficePreviewTooLarge    = errors.New("office preview input is too large")
	ErrOfficePreviewTimeout     = errors.New("office preview conversion timed out")
	ErrOfficePreviewUnavailable = errors.New("office preview converter is unavailable")
	ErrOfficePreviewFailed      = errors.New("office preview conversion failed")
)

var officePreviewExtensions = map[string]struct{}{
	"doc": {}, "docx": {}, "odt": {}, "rtf": {},
	"xls": {}, "xlsx": {}, "ods": {},
	"ppt": {}, "pptx": {}, "odp": {},
}

type OfficePreviewOptions struct {
	Binary         string
	ServiceURL     string
	ServiceToken   string
	HTTPClient     *http.Client
	MaxInputBytes  int64
	MaxOutputBytes int64
	Timeout        time.Duration
	CacheRetention time.Duration
	Concurrency    int
}

func (o OfficePreviewOptions) normalized() OfficePreviewOptions {
	o.ServiceURL = strings.TrimRight(strings.TrimSpace(o.ServiceURL), "/")
	o.ServiceToken = strings.TrimSpace(o.ServiceToken)
	if strings.TrimSpace(o.Binary) == "" {
		o.Binary = "libreoffice"
	}
	if o.MaxInputBytes <= 0 {
		o.MaxInputBytes = defaultOfficePreviewMaxInputBytes
	}
	if o.MaxOutputBytes <= 0 {
		o.MaxOutputBytes = defaultOfficePreviewMaxOutputBytes
	}
	if o.Timeout <= 0 {
		o.Timeout = defaultOfficePreviewTimeout
	}
	if o.CacheRetention <= 0 {
		o.CacheRetention = defaultOfficePreviewCacheRetention
	}
	if o.Concurrency <= 0 {
		o.Concurrency = defaultOfficePreviewConcurrency
	}
	return o
}

type officePreviewResult struct {
	Path     string
	CacheHit bool
	Size     int64
}

type OfficePreviewer struct {
	store     *Store
	options   OfficePreviewOptions
	client    *http.Client
	semaphore chan struct{}
	cleanupMu sync.Mutex
	lastClean time.Time
	now       func() time.Time
}

func NewOfficePreviewer(store *Store, options OfficePreviewOptions) *OfficePreviewer {
	options = options.normalized()
	client := options.HTTPClient
	if client == nil {
		client = &http.Client{
			Transport: &http.Transport{
				Proxy:        nil,
				DialContext:  (&net.Dialer{Timeout: 5 * time.Second, KeepAlive: 30 * time.Second}).DialContext,
				MaxIdleConns: 4, MaxIdleConnsPerHost: 4, IdleConnTimeout: 30 * time.Second,
			},
			CheckRedirect: func(_ *http.Request, _ []*http.Request) error {
				return errors.New("Office preview service redirects are not allowed")
			},
		}
	}
	return &OfficePreviewer{
		store: store, options: options, client: client, semaphore: make(chan struct{}, options.Concurrency),
		now: time.Now,
	}
}

func (p *OfficePreviewer) Start(ctx context.Context) {
	p.cleanup(ctx, "")
	go func() {
		ticker := time.NewTicker(6 * time.Hour)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				p.cleanup(ctx, "")
			}
		}
	}()
}

func (p *OfficePreviewer) Preview(ctx context.Context, target Target) (officePreviewResult, error) {
	extension := strings.TrimPrefix(strings.ToLower(filepath.Ext(target.Absolute)), ".")
	if _, supported := officePreviewExtensions[extension]; !supported {
		return officePreviewResult{}, ErrOfficePreviewUnsupported
	}
	select {
	case p.semaphore <- struct{}{}:
		defer func() { <-p.semaphore }()
	case <-ctx.Done():
		return officePreviewResult{}, ctx.Err()
	}

	source, info, revision, err := openOfficeSource(target.Absolute, p.options.MaxInputBytes)
	if err != nil {
		return officePreviewResult{}, err
	}
	defer source.Close()

	digest := sha256.Sum256([]byte(revision))
	cacheKey := hex.EncodeToString(digest[:])[:32]
	storage, err := p.store.ensureStorage()
	if err != nil {
		return officePreviewResult{}, fmt.Errorf("prepare Office preview storage: %w", err)
	}
	cacheDirectory, err := p.store.root.MkdirAllNoSymlinks(filepath.ToSlash(filepath.Join(storageName, "previews", cacheKey)), 0o700)
	if err != nil {
		return officePreviewResult{}, fmt.Errorf("prepare Office preview cache: %w", err)
	}
	lock, err := acquireFileLock(ctx, filepath.Join(cacheDirectory, "preview.lock"))
	if err != nil {
		return officePreviewResult{}, err
	}
	defer lock.Close()

	if cached, size, ok := validCachedPreview(cacheDirectory, p.options.MaxOutputBytes); ok {
		_ = os.Chtimes(cacheDirectory, p.now(), p.now())
		return officePreviewResult{Path: cached, CacheHit: true, Size: size}, nil
	}
	p.cleanup(ctx, cacheKey)

	workDirectory, err := os.MkdirTemp(filepath.Join(storage, "staging"), "office-preview-")
	if err != nil {
		return officePreviewResult{}, fmt.Errorf("create Office preview work directory: %w", err)
	}
	defer os.RemoveAll(workDirectory)
	if err := os.Chmod(workDirectory, 0o700); err != nil {
		return officePreviewResult{}, err
	}
	inputPath := filepath.Join(workDirectory, "input."+extension)
	if err := copyOfficeSource(source, info.Size(), inputPath, p.options.MaxInputBytes); err != nil {
		return officePreviewResult{}, err
	}
	outputDirectory := filepath.Join(workDirectory, "output")
	profileDirectory := filepath.Join(workDirectory, "profile")
	homeDirectory := filepath.Join(workDirectory, "home")
	for _, directory := range []string{outputDirectory, profileDirectory, homeDirectory} {
		if err := os.Mkdir(directory, 0o700); err != nil {
			return officePreviewResult{}, err
		}
	}

	profileURL := (&url.URL{Scheme: "file", Path: profileDirectory}).String()
	convertCtx, cancel := context.WithTimeout(ctx, p.options.Timeout)
	defer cancel()
	var converterOutput string
	if p.options.ServiceURL != "" {
		converterOutput, err = runRemoteOfficeConverter(convertCtx, p.client, p.options.ServiceURL, p.options.ServiceToken, extension, inputPath, outputDirectory, info.Size(), p.options.MaxOutputBytes)
	} else {
		converterOutput, err = runOfficeConverter(convertCtx, p.options.Binary, profileURL, outputDirectory, inputPath, workDirectory)
	}
	if err != nil {
		if errors.Is(err, context.DeadlineExceeded) || errors.Is(convertCtx.Err(), context.DeadlineExceeded) {
			return officePreviewResult{}, fmt.Errorf("%w: %s", ErrOfficePreviewTimeout, converterOutput)
		}
		var executableError *exec.Error
		if errors.As(err, &executableError) || errors.Is(err, exec.ErrNotFound) {
			return officePreviewResult{}, fmt.Errorf("%w: %v", ErrOfficePreviewUnavailable, err)
		}
		return officePreviewResult{}, fmt.Errorf("%w: %v: %s", ErrOfficePreviewFailed, err, converterOutput)
	}

	convertedPath, convertedInfo, err := locateConvertedPDF(outputDirectory, p.options.MaxOutputBytes)
	if err != nil {
		return officePreviewResult{}, err
	}
	cachedPath := filepath.Join(cacheDirectory, "preview.pdf")
	if err := movePreviewAtomically(convertedPath, cachedPath, p.options.MaxOutputBytes); err != nil {
		return officePreviewResult{}, fmt.Errorf("cache Office preview: %w", err)
	}
	_ = os.Chtimes(cacheDirectory, p.now(), p.now())
	return officePreviewResult{Path: cachedPath, Size: convertedInfo.Size()}, nil
}

func openOfficeSource(path string, maximum int64) (*os.File, os.FileInfo, string, error) {
	fd, err := syscall.Open(path, syscall.O_RDONLY|syscall.O_CLOEXEC|syscall.O_NOFOLLOW, 0)
	if err != nil {
		if errors.Is(err, syscall.ELOOP) {
			return nil, nil, "", ErrOfficePreviewUnsupported
		}
		return nil, nil, "", err
	}
	file := os.NewFile(uintptr(fd), path)
	info, err := file.Stat()
	if err != nil {
		file.Close()
		return nil, nil, "", err
	}
	if !info.Mode().IsRegular() {
		file.Close()
		return nil, nil, "", ErrOfficePreviewUnsupported
	}
	if info.Size() < 0 || info.Size() > maximum {
		file.Close()
		return nil, nil, "", ErrOfficePreviewTooLarge
	}
	_, revision, err := fileIdentityAndRevision(path, info)
	if err != nil {
		file.Close()
		return nil, nil, "", err
	}
	return file, info, revision, nil
}

func copyOfficeSource(source *os.File, expectedSize int64, destination string, maximum int64) error {
	output, err := os.OpenFile(destination, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	ok := false
	defer func() {
		_ = output.Close()
		if !ok {
			_ = os.Remove(destination)
		}
	}()
	written, err := io.Copy(output, io.LimitReader(source, maximum+1))
	if err != nil {
		return err
	}
	if written > maximum {
		return ErrOfficePreviewTooLarge
	}
	if written != expectedSize {
		return fmt.Errorf("Office document changed while preparing preview")
	}
	if err := output.Sync(); err != nil {
		return err
	}
	if err := output.Close(); err != nil {
		return err
	}
	ok = true
	return nil
}

func runRemoteOfficeConverter(ctx context.Context, client *http.Client, serviceURL, token, extension, inputPath, outputDirectory string, inputSize, maximum int64) (string, error) {
	input, err := os.Open(inputPath)
	if err != nil {
		return "", err
	}
	defer input.Close()
	endpoint := strings.TrimRight(serviceURL, "/") + "/convert?extension=" + url.QueryEscape(extension)
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, input)
	if err != nil {
		return "", err
	}
	request.ContentLength = inputSize
	request.Header.Set("Content-Type", "application/octet-stream")
	request.Header.Set("Authorization", "Bearer "+token)
	response, err := client.Do(request)
	if err != nil {
		return "", fmt.Errorf("%w: %v", ErrOfficePreviewUnavailable, err)
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		message, _ := io.ReadAll(io.LimitReader(response.Body, 4096))
		detail := strings.TrimSpace(string(message))
		switch response.StatusCode {
		case http.StatusRequestEntityTooLarge:
			return detail, ErrOfficePreviewTooLarge
		case http.StatusGatewayTimeout:
			return detail, ErrOfficePreviewTimeout
		case http.StatusUnauthorized, http.StatusForbidden, http.StatusServiceUnavailable, http.StatusBadGateway:
			return detail, ErrOfficePreviewUnavailable
		default:
			return detail, ErrOfficePreviewFailed
		}
	}
	outputPath := filepath.Join(outputDirectory, "preview.pdf")
	output, err := os.OpenFile(outputPath, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
	if err != nil {
		return "", err
	}
	ok := false
	defer func() {
		_ = output.Close()
		if !ok {
			_ = os.Remove(outputPath)
		}
	}()
	written, err := io.Copy(output, io.LimitReader(response.Body, maximum+1))
	if err != nil {
		return "", err
	}
	if written <= 0 || written > maximum {
		return "", ErrOfficePreviewTooLarge
	}
	if err := output.Sync(); err != nil {
		return "", err
	}
	if err := output.Close(); err != nil {
		return "", err
	}
	ok = true
	return "", nil
}

func runOfficeConverter(ctx context.Context, binary, profileURL, outputDirectory, inputPath, workDirectory string) (string, error) {
	command := exec.Command(binary,
		"--headless", "--nologo", "--nodefault", "--nofirststartwizard", "--nolockcheck",
		"-env:UserInstallation="+profileURL,
		"--convert-to", "pdf", "--outdir", outputDirectory, inputPath,
	)
	command.Dir = workDirectory
	command.Env = []string{
		"PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
		"HOME=" + filepath.Join(workDirectory, "home"),
		"TMPDIR=" + workDirectory,
		"SAL_USE_VCLPLUGIN=svp",
		"LC_ALL=C.UTF-8",
	}
	command.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	output := &boundedWriter{maximum: maxOfficeConverterOutputBytes}
	command.Stdout = output
	command.Stderr = output
	if err := command.Start(); err != nil {
		return output.String(), err
	}
	done := make(chan error, 1)
	go func() { done <- command.Wait() }()
	select {
	case err := <-done:
		return output.String(), err
	case <-ctx.Done():
		_ = syscall.Kill(-command.Process.Pid, syscall.SIGKILL)
		<-done
		return output.String(), ctx.Err()
	}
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
		if len(data) < remaining {
			remaining = len(data)
		}
		w.data = append(w.data, data[:remaining]...)
	}
	return len(data), nil
}

func (w *boundedWriter) String() string {
	w.mu.Lock()
	defer w.mu.Unlock()
	return strings.TrimSpace(string(w.data))
}

func locateConvertedPDF(directory string, maximum int64) (string, os.FileInfo, error) {
	entries, err := os.ReadDir(directory)
	if err != nil {
		return "", nil, fmt.Errorf("%w: cannot read converter output: %v", ErrOfficePreviewFailed, err)
	}
	for _, entry := range entries {
		if !strings.EqualFold(filepath.Ext(entry.Name()), ".pdf") {
			continue
		}
		path := filepath.Join(directory, entry.Name())
		info, valid, tooLarge := validatePDF(path, maximum)
		if tooLarge {
			return "", nil, fmt.Errorf("%w: generated PDF exceeds limit", ErrOfficePreviewTooLarge)
		}
		if valid {
			return path, info, nil
		}
	}
	return "", nil, fmt.Errorf("%w: LibreOffice did not produce a PDF", ErrOfficePreviewFailed)
}

func movePreviewAtomically(source, destination string, maximum int64) error {
	input, err := os.Open(source)
	if err != nil {
		return err
	}
	defer input.Close()
	temporary, err := os.CreateTemp(filepath.Dir(destination), ".preview-*.pdf")
	if err != nil {
		return err
	}
	temporaryPath := temporary.Name()
	defer os.Remove(temporaryPath)
	if err := temporary.Chmod(0o600); err != nil {
		return err
	}
	written, err := io.Copy(temporary, io.LimitReader(input, maximum+1))
	if err != nil {
		return err
	}
	if written <= 0 || written > maximum {
		return ErrOfficePreviewTooLarge
	}
	if err := temporary.Sync(); err != nil {
		return err
	}
	if err := temporary.Close(); err != nil {
		return err
	}
	return os.Rename(temporaryPath, destination)
}

func validCachedPreview(directory string, maximum int64) (string, int64, bool) {
	entries, err := os.ReadDir(directory)
	if err != nil {
		return "", 0, false
	}
	sort.Slice(entries, func(i, j int) bool { return entries[i].Name() < entries[j].Name() })
	for _, entry := range entries {
		if !strings.EqualFold(filepath.Ext(entry.Name()), ".pdf") {
			continue
		}
		path := filepath.Join(directory, entry.Name())
		info, valid, _ := validatePDF(path, maximum)
		if valid {
			return path, info.Size(), true
		}
	}
	return "", 0, false
}

func validatePDF(path string, maximum int64) (os.FileInfo, bool, bool) {
	fd, err := syscall.Open(path, syscall.O_RDONLY|syscall.O_CLOEXEC|syscall.O_NOFOLLOW, 0)
	if err != nil {
		return nil, false, false
	}
	file := os.NewFile(uintptr(fd), path)
	defer file.Close()
	info, err := file.Stat()
	if err != nil || !info.Mode().IsRegular() || info.Size() <= 0 {
		return nil, false, false
	}
	if info.Size() > maximum {
		return info, false, true
	}
	header := make([]byte, 5)
	if _, err := io.ReadFull(file, header); err != nil || string(header) != "%PDF-" {
		return info, false, false
	}
	return info, true, false
}

func openPreviewPDF(path string) (*os.File, os.FileInfo, error) {
	fd, err := syscall.Open(path, syscall.O_RDONLY|syscall.O_CLOEXEC|syscall.O_NOFOLLOW, 0)
	if err != nil {
		return nil, nil, err
	}
	file := os.NewFile(uintptr(fd), path)
	info, err := file.Stat()
	if err != nil || !info.Mode().IsRegular() {
		file.Close()
		if err != nil {
			return nil, nil, err
		}
		return nil, nil, fmt.Errorf("preview is not a regular file")
	}
	return file, info, nil
}

func (p *OfficePreviewer) cleanup(ctx context.Context, keepKey string) {
	p.cleanupMu.Lock()
	defer p.cleanupMu.Unlock()
	now := p.now()
	if !p.lastClean.IsZero() && now.Sub(p.lastClean) < time.Hour {
		return
	}
	p.lastClean = now
	storage, err := p.store.ensureStorage()
	if err != nil {
		return
	}
	cleanupDirectories(ctx, filepath.Join(storage, "previews"), keepKey, now.Add(-p.options.CacheRetention), false)
	cleanupDirectories(ctx, filepath.Join(storage, "staging"), "", now.Add(-max(p.options.Timeout*2, time.Hour)), true)
}

func cleanupDirectories(ctx context.Context, root, keep string, cutoff time.Time, officeStagingOnly bool) {
	entries, err := os.ReadDir(root)
	if err != nil {
		return
	}
	for _, entry := range entries {
		if ctx.Err() != nil || !entry.IsDir() || entry.Name() == keep {
			continue
		}
		if officeStagingOnly && !strings.HasPrefix(entry.Name(), "office-preview-") {
			continue
		}
		path := filepath.Join(root, entry.Name())
		info, err := os.Lstat(path)
		if err != nil || info.Mode()&os.ModeSymlink != 0 || !info.ModTime().Before(cutoff) {
			continue
		}
		_ = os.RemoveAll(path)
	}
}

func (s *Service) officePreview(w http.ResponseWriter, r *http.Request) error {
	if s.officePreviewer == nil {
		return httpx.ServiceUnavailable("Chức năng xem trước Office chưa được cấu hình.", ErrOfficePreviewUnavailable)
	}
	target, err := s.regularFile(r.URL.Query().Get("path"))
	if err != nil {
		return err
	}
	result, err := s.officePreviewer.Preview(r.Context(), target)
	if err != nil {
		switch {
		case errors.Is(err, ErrOfficePreviewUnsupported):
			return &httpx.Error{Status: http.StatusUnsupportedMediaType, Message: "Định dạng tài liệu không hỗ trợ xem trước Office.", Cause: err}
		case errors.Is(err, ErrOfficePreviewTooLarge):
			return &httpx.Error{Status: http.StatusRequestEntityTooLarge, Message: "Tài liệu hoặc bản PDF preview vượt quá giới hạn cho phép.", Cause: err}
		case errors.Is(err, ErrOfficePreviewTimeout):
			return &httpx.Error{Status: http.StatusGatewayTimeout, Message: "Quá trình tạo preview Office vượt quá thời gian cho phép.", Cause: err}
		case errors.Is(err, ErrOfficePreviewUnavailable):
			return httpx.ServiceUnavailable("LibreOffice chưa sẵn sàng để tạo preview.", err)
		default:
			return &httpx.Error{Status: http.StatusUnsupportedMediaType, Message: "Không thể chuyển tài liệu Office thành PDF preview.", Cause: err}
		}
	}
	file, info, err := openPreviewPDF(result.Path)
	if err != nil {
		return httpx.NotFound("Bản PDF preview không còn tồn tại.")
	}
	defer file.Close()
	w.Header().Set("Content-Type", "application/pdf")
	w.Header().Set("Content-Disposition", mime.FormatMediaType("inline", map[string]string{"filename": strings.TrimSuffix(filepath.Base(target.Absolute), filepath.Ext(target.Absolute)) + ".pdf"}))
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("Content-Security-Policy", "sandbox; default-src 'none'; frame-ancestors 'self'")
	w.Header().Set("Referrer-Policy", "no-referrer")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("X-Frame-Options", "SAMEORIGIN")
	w.Header().Set("X-Office-Preview-Cache", map[bool]string{true: "hit", false: "miss"}[result.CacheHit])
	http.ServeContent(w, r, filepath.Base(result.Path), info.ModTime(), file)
	return nil
}

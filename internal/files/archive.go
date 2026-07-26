package files

import (
	"archive/zip"
	"context"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/qunv/server-manager/remotee/internal/access"
	cryptox "github.com/qunv/server-manager/remotee/internal/platform/crypto"
	"github.com/qunv/server-manager/remotee/internal/platform/httpx"
)

const (
	archiveRetention       = time.Hour
	archiveMaximumWait     = 30 * time.Minute
	archiveMaximumFiles    = 100_000
	archiveMaximumBytes    = uint64(20 << 30)
	archiveMaximumZIPBytes = int64(20 << 30)
	archiveWorkerLimit     = 2
)

type archiveSnapshot struct {
	ID             string `json:"id"`
	SourcePath     string `json:"sourcePath"`
	DownloadName   string `json:"downloadName"`
	Phase          string `json:"phase"`
	Message        string `json:"message"`
	CurrentItem    string `json:"currentItem"`
	TotalBytes     uint64 `json:"totalBytes"`
	ProcessedBytes uint64 `json:"processedBytes"`
	ArchiveBytes   uint64 `json:"archiveBytes"`
	TotalFiles     uint64 `json:"totalFiles"`
	ProcessedFiles uint64 `json:"processedFiles"`
	Percent        int    `json:"percent"`
	Ready          bool   `json:"ready"`
	Cancellable    bool   `json:"cancellable"`
	DownloadURL    string `json:"downloadUrl,omitempty"`
}

type archiveJob struct {
	mu sync.Mutex

	id              string
	userID          int64
	sourceDirectory string
	archivePath     string
	sourcePath      string
	downloadName    string
	phase           string
	message         string
	currentItem     string
	totalBytes      uint64
	processedBytes  uint64
	archiveBytes    uint64
	totalFiles      uint64
	processedFiles  uint64
	createdAt       time.Time
	finishedAt      time.Time
	cancel          context.CancelFunc
	done            chan struct{}
	doneOnce        sync.Once
}

func terminalArchivePhase(phase string) bool {
	return phase == "ready" || phase == "failed" || phase == "cancelled"
}

func (j *archiveJob) finish(phase, message string) {
	j.mu.Lock()
	if terminalArchivePhase(j.phase) {
		j.mu.Unlock()
		return
	}
	j.phase = phase
	j.message = message
	j.finishedAt = time.Now()
	j.cancel = nil
	j.mu.Unlock()
	j.doneOnce.Do(func() { close(j.done) })
}

func (j *archiveJob) snapshot() archiveSnapshot {
	j.mu.Lock()
	defer j.mu.Unlock()
	percent := 5
	switch j.phase {
	case "queued":
		percent = 0
	case "scanning":
		percent = 3
	case "ready":
		percent = 100
	default:
		if j.totalBytes > 0 {
			percent = 5 + int((j.processedBytes*90)/j.totalBytes)
		} else if j.totalFiles > 0 {
			percent = 5 + int((j.processedFiles*90)/j.totalFiles)
		}
		if percent > 95 {
			percent = 95
		}
		if terminalArchivePhase(j.phase) && percent > 99 {
			percent = 99
		}
	}
	output := archiveSnapshot{
		ID: j.id, SourcePath: j.sourcePath, DownloadName: j.downloadName,
		Phase: j.phase, Message: j.message, CurrentItem: j.currentItem,
		TotalBytes: j.totalBytes, ProcessedBytes: j.processedBytes, ArchiveBytes: j.archiveBytes,
		TotalFiles: j.totalFiles, ProcessedFiles: j.processedFiles,
		Percent: percent, Ready: j.phase == "ready", Cancellable: !terminalArchivePhase(j.phase),
	}
	if output.Ready {
		output.DownloadURL = "/api/files/archive/" + j.id + "/download"
	}
	return output
}

type archiveManager struct {
	mu        sync.Mutex
	jobs      map[string]*archiveJob
	root      string
	sem       chan struct{}
	retention time.Duration
}

func newArchiveManager() *archiveManager {
	return &archiveManager{
		jobs: map[string]*archiveJob{},
		root: filepath.Join(os.TempDir(), "server-manager-remotee-archives"),
		sem:  make(chan struct{}, archiveWorkerLimit), retention: archiveRetention,
	}
}

func (m *archiveManager) startLifecycle(ctx context.Context) {
	_ = os.MkdirAll(m.root, 0o700)
	m.cleanupOrphans()
	go func() {
		ticker := time.NewTicker(10 * time.Minute)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				m.cancelAll()
				return
			case <-ticker.C:
				m.cleanupExpired()
			}
		}
	}()
}

func (m *archiveManager) cleanupOrphans() {
	entries, err := os.ReadDir(m.root)
	if err != nil {
		return
	}
	cutoff := time.Now().Add(-m.retention)
	for _, entry := range entries {
		info, err := entry.Info()
		if err == nil && !entry.IsDir() && info.ModTime().Before(cutoff) {
			_ = os.Remove(filepath.Join(m.root, entry.Name()))
		}
	}
}

func (m *archiveManager) cleanupExpired() {
	now := time.Now()
	paths := []string{}
	m.mu.Lock()
	for id, job := range m.jobs {
		job.mu.Lock()
		expired := terminalArchivePhase(job.phase) && !job.finishedAt.IsZero() && now.Sub(job.finishedAt) > m.retention
		path := job.archivePath
		job.mu.Unlock()
		if expired {
			delete(m.jobs, id)
			paths = append(paths, path, path+".partial")
		}
	}
	m.mu.Unlock()
	for _, path := range paths {
		_ = os.Remove(path)
	}
}

func (m *archiveManager) cancelAll() {
	m.mu.Lock()
	jobs := make([]*archiveJob, 0, len(m.jobs))
	for _, job := range m.jobs {
		jobs = append(jobs, job)
	}
	m.mu.Unlock()
	for _, job := range jobs {
		job.mu.Lock()
		cancel := job.cancel
		job.mu.Unlock()
		if cancel != nil {
			cancel()
		}
	}
}

func (m *archiveManager) start(parent context.Context, userID int64, sourceDirectory, relativePath, sourceName string) (archiveSnapshot, error) {
	m.cleanupExpired()
	if err := os.MkdirAll(m.root, 0o700); err != nil {
		return archiveSnapshot{}, fmt.Errorf("Không thể tạo thư mục tạm để nén ZIP: %w", err)
	}
	id, err := cryptox.UUIDString()
	if err != nil {
		return archiveSnapshot{}, fmt.Errorf("Không thể tạo mã tiến trình nén: %w", err)
	}
	ctx, cancel := context.WithCancel(parent)
	job := &archiveJob{
		id: id, userID: userID, sourceDirectory: sourceDirectory,
		sourcePath: relativePath, downloadName: safeArchiveName(sourceName) + ".zip",
		archivePath: filepath.Join(m.root, id+".zip"), phase: "queued",
		message: "Đang chờ nén thư mục…", createdAt: time.Now(), cancel: cancel, done: make(chan struct{}),
	}
	m.mu.Lock()
	for _, existing := range m.jobs {
		existing.mu.Lock()
		active := !terminalArchivePhase(existing.phase)
		same := active && existing.userID == userID && existing.sourcePath == relativePath && existing.sourceDirectory == sourceDirectory
		other := active && existing.userID == userID
		snapshot := existing.snapshotUnlocked()
		existing.mu.Unlock()
		if same {
			m.mu.Unlock()
			cancel()
			return snapshot, nil
		}
		if other {
			m.mu.Unlock()
			cancel()
			return archiveSnapshot{}, errors.New("Bạn đang có một thư mục khác được nén. Hãy chờ hoàn tất hoặc huỷ tiến trình hiện tại.")
		}
	}
	m.jobs[id] = job
	m.mu.Unlock()
	go m.run(ctx, job)
	return job.snapshot(), nil
}

func (j *archiveJob) snapshotUnlocked() archiveSnapshot {
	percent := 0
	if j.phase == "ready" {
		percent = 100
	} else if j.phase == "scanning" {
		percent = 3
	} else if j.phase != "queued" {
		percent = 5
		if j.totalBytes > 0 {
			percent += int((j.processedBytes * 90) / j.totalBytes)
		}
		if percent > 95 {
			percent = 95
		}
	}
	result := archiveSnapshot{ID: j.id, SourcePath: j.sourcePath, DownloadName: j.downloadName, Phase: j.phase, Message: j.message, CurrentItem: j.currentItem, TotalBytes: j.totalBytes, ProcessedBytes: j.processedBytes, ArchiveBytes: j.archiveBytes, TotalFiles: j.totalFiles, ProcessedFiles: j.processedFiles, Percent: percent, Ready: j.phase == "ready", Cancellable: !terminalArchivePhase(j.phase)}
	if result.Ready {
		result.DownloadURL = "/api/files/archive/" + j.id + "/download"
	}
	return result
}

func (m *archiveManager) run(ctx context.Context, job *archiveJob) {
	select {
	case m.sem <- struct{}{}:
		defer func() { <-m.sem }()
	case <-ctx.Done():
		job.finish("cancelled", "Đã huỷ quá trình nén thư mục.")
		return
	}
	if err := m.createArchive(ctx, job); err != nil {
		_ = os.Remove(job.archivePath)
		_ = os.Remove(job.archivePath + ".partial")
		if errors.Is(err, context.Canceled) {
			job.finish("cancelled", "Đã huỷ quá trình nén thư mục.")
		} else {
			job.finish("failed", err.Error())
		}
	}
}

func (m *archiveManager) createArchive(ctx context.Context, job *archiveJob) error {
	job.mu.Lock()
	job.phase, job.message = "scanning", "Đang quét nội dung thư mục…"
	job.mu.Unlock()
	totalBytes, totalFiles, err := scanArchiveSource(ctx, job.sourceDirectory)
	if err != nil {
		return err
	}
	job.mu.Lock()
	job.totalBytes, job.totalFiles = totalBytes, totalFiles
	job.phase, job.message = "compressing", "Đã quét xong. Bắt đầu nén ZIP…"
	job.mu.Unlock()

	partial := job.archivePath + ".partial"
	output, err := os.OpenFile(partial, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
	if err != nil {
		return fmt.Errorf("Không thể tạo tệp ZIP tạm: %w", err)
	}
	limited := &archiveLimitWriter{writer: output, maximum: archiveMaximumZIPBytes}
	zipWriter := zip.NewWriter(limited)
	walkErr := filepath.WalkDir(job.sourceDirectory, func(path string, entry os.DirEntry, walkErr error) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		if walkErr != nil {
			return walkErr
		}
		if path == job.sourceDirectory {
			return nil
		}
		if archiveReserved(entry.Name()) {
			if entry.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		info, err := os.Lstat(path)
		if err != nil {
			return err
		}
		if info.Mode()&os.ModeSymlink != 0 {
			if entry.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		relative, err := filepath.Rel(job.sourceDirectory, path)
		if err != nil {
			return err
		}
		name := filepath.ToSlash(filepath.Join(filepath.Base(job.sourceDirectory), relative))
		header, err := zip.FileInfoHeader(info)
		if err != nil {
			return err
		}
		header.Name = name
		if info.IsDir() {
			header.Name += "/"
			_, err = zipWriter.CreateHeader(header)
			return err
		}
		if !info.Mode().IsRegular() {
			return nil
		}
		header.Method = zip.Deflate
		writer, err := zipWriter.CreateHeader(header)
		if err != nil {
			return err
		}
		input, err := os.OpenFile(path, os.O_RDONLY|syscall.O_NOFOLLOW, 0)
		if err != nil {
			return err
		}
		openedInfo, statErr := input.Stat()
		if statErr != nil || !openedInfo.Mode().IsRegular() {
			_ = input.Close()
			if statErr != nil {
				return statErr
			}
			return errors.New("Nội dung thư mục đã thay đổi trong khi nén.")
		}
		written, copyErr := io.Copy(writer, &contextReader{ctx: ctx, reader: input})
		closeErr := input.Close()
		if copyErr != nil || closeErr != nil {
			return errors.Join(copyErr, closeErr)
		}
		job.mu.Lock()
		job.processedBytes += uint64(max(written, 0))
		job.processedFiles++
		job.currentItem = filepath.ToSlash(relative)
		job.message = fmt.Sprintf("Đang nén %d/%d tệp", job.processedFiles, job.totalFiles)
		job.mu.Unlock()
		return nil
	})
	zipErr := zipWriter.Close()
	syncErr := output.Sync()
	closeErr := output.Close()
	if walkErr != nil || zipErr != nil || syncErr != nil || closeErr != nil {
		return errors.Join(walkErr, zipErr, syncErr, closeErr)
	}
	if err := os.Rename(partial, job.archivePath); err != nil {
		return fmt.Errorf("Không thể hoàn tất tệp ZIP: %w", err)
	}
	info, err := os.Stat(job.archivePath)
	if err != nil {
		return err
	}
	job.mu.Lock()
	job.archiveBytes = uint64(max(info.Size(), 0))
	job.processedBytes, job.processedFiles = job.totalBytes, job.totalFiles
	job.phase, job.message, job.finishedAt, job.cancel = "ready", "Đã nén xong. Đang chuyển ZIP tới trình duyệt…", time.Now(), nil
	job.mu.Unlock()
	job.doneOnce.Do(func() { close(job.done) })
	return nil
}

func scanArchiveSource(ctx context.Context, root string) (uint64, uint64, error) {
	var totalBytes, totalFiles uint64
	err := filepath.WalkDir(root, func(path string, entry os.DirEntry, walkErr error) error {
		if err := ctx.Err(); err != nil {
			return err
		}
		if walkErr != nil {
			return walkErr
		}
		if path == root {
			return nil
		}
		if archiveReserved(entry.Name()) {
			if entry.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		info, err := os.Lstat(path)
		if err != nil {
			return err
		}
		if info.Mode()&os.ModeSymlink != 0 {
			if entry.IsDir() {
				return filepath.SkipDir
			}
			return nil
		}
		if !info.Mode().IsRegular() {
			return nil
		}
		totalFiles++
		if totalFiles > archiveMaximumFiles {
			return fmt.Errorf("Thư mục vượt quá giới hạn %d tệp cho một ZIP.", archiveMaximumFiles)
		}
		if info.Size() < 0 || uint64(info.Size()) > archiveMaximumBytes-totalBytes {
			return errors.New("Thư mục vượt quá giới hạn 20 GB cho một ZIP.")
		}
		totalBytes += uint64(info.Size())
		return nil
	})
	return totalBytes, totalFiles, err
}

func archiveReserved(name string) bool {
	return name == reservedDriveStorage || name == reservedChatStorage
}

func safeArchiveName(name string) string {
	name = strings.TrimSpace(name)
	if name == "" || name == "." || name == string(filepath.Separator) {
		return "archive"
	}
	return safeDownloadName(name)
}

type archiveLimitWriter struct {
	writer  io.Writer
	written int64
	maximum int64
}

func (w *archiveLimitWriter) Write(data []byte) (int, error) {
	if int64(len(data)) > w.maximum-w.written {
		return 0, errors.New("Tệp ZIP vượt quá giới hạn dung lượng cho phép.")
	}
	n, err := w.writer.Write(data)
	w.written += int64(n)
	return n, err
}

type contextReader struct {
	ctx    context.Context
	reader io.Reader
}

func (r *contextReader) Read(data []byte) (int, error) {
	if err := r.ctx.Err(); err != nil {
		return 0, err
	}
	return r.reader.Read(data)
}

func (m *archiveManager) find(userID int64, id string) (*archiveJob, bool) {
	m.cleanupExpired()
	m.mu.Lock()
	job, ok := m.jobs[id]
	m.mu.Unlock()
	return job, ok && job.userID == userID
}

func (m *archiveManager) cancel(userID int64, id string) error {
	job, ok := m.find(userID, id)
	if !ok {
		return errors.New("Không tìm thấy tiến trình nén ZIP.")
	}
	job.mu.Lock()
	if terminalArchivePhase(job.phase) {
		job.mu.Unlock()
		return errors.New("Tiến trình nén đã kết thúc.")
	}
	cancel := job.cancel
	job.message = "Đang huỷ quá trình nén…"
	job.mu.Unlock()
	if cancel != nil {
		cancel()
	}
	return nil
}

func (m *archiveManager) archiveFile(userID int64, id string) (string, string, archiveSnapshot, error) {
	job, ok := m.find(userID, id)
	if !ok {
		return "", "", archiveSnapshot{}, errors.New("Không tìm thấy tiến trình nén ZIP.")
	}
	snapshot := job.snapshot()
	if !snapshot.Ready {
		if snapshot.Phase == "failed" {
			return "", "", snapshot, errors.New(snapshot.Message)
		}
		return "", "", snapshot, errors.New("Tệp ZIP chưa sẵn sàng để tải xuống.")
	}
	info, err := os.Lstat(job.archivePath)
	if err != nil || !info.Mode().IsRegular() || info.Mode()&os.ModeSymlink != 0 {
		return "", "", snapshot, errors.New("Tệp ZIP tạm không còn tồn tại.")
	}
	return job.archivePath, snapshot.DownloadName, snapshot, nil
}

func validArchiveJobID(id string) bool {
	if len(id) != 36 {
		return false
	}
	for index, character := range id {
		if index == 8 || index == 13 || index == 18 || index == 23 {
			if character != '-' {
				return false
			}
			continue
		}
		if !((character >= '0' && character <= '9') || (character >= 'a' && character <= 'f') || (character >= 'A' && character <= 'F')) {
			return false
		}
	}
	return true
}

type archiveInput struct {
	Path *string `json:"path"`
}

func (s *Service) startArchive(w http.ResponseWriter, r *http.Request) error {
	var input archiveInput
	if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil || input.Path == nil || *input.Path == "" || len(*input.Path) > maxManagedPathLength {
		return httpx.BadRequest("Hãy chọn một thư mục để tải xuống.")
	}
	volume, err := s.volumes.find(requestedVolumeID(r))
	if err != nil {
		return err
	}
	directory, err := resolveManagedPath(volume, *input.Path, true)
	if err != nil {
		return err
	}
	info, err := os.Lstat(directory.Absolute)
	if err != nil || info.Mode()&os.ModeSymlink != 0 || !info.IsDir() {
		return httpx.BadRequest("Chỉ có thể nén và tải xuống thư mục thông thường.")
	}
	principal, _ := access.PrincipalFrom(r.Context())
	snapshot, err := s.archives.start(context.WithoutCancel(r.Context()), principal.ID, directory.Absolute, directory.Relative, filepath.Base(directory.Absolute))
	if err != nil {
		return httpx.Conflict(err.Error())
	}
	details := map[string]any{"path": directory.Relative, "jobId": snapshot.ID}
	s.writeAudit(r.Context(), principal.ID, "files.archive.start", directory.Relative, details)
	return httpx.JSON(w, http.StatusAccepted, map[string]any{"job": snapshot})
}

func (s *Service) archiveStatus(w http.ResponseWriter, r *http.Request) error {
	id := r.PathValue("id")
	if !validArchiveJobID(id) {
		return httpx.BadRequest("Mã tiến trình nén không hợp lệ.")
	}
	principal, _ := access.PrincipalFrom(r.Context())
	job, ok := s.archives.find(principal.ID, id)
	if !ok {
		return httpx.NotFound("Không tìm thấy tiến trình nén ZIP.")
	}
	return httpx.OK(w, map[string]any{"job": job.snapshot()})
}

func (s *Service) cancelArchive(w http.ResponseWriter, r *http.Request) error {
	id := r.PathValue("id")
	if !validArchiveJobID(id) {
		return httpx.BadRequest("Mã tiến trình nén không hợp lệ.")
	}
	principal, _ := access.PrincipalFrom(r.Context())
	if err := s.archives.cancel(principal.ID, id); err != nil {
		return httpx.Conflict(err.Error())
	}
	s.writeAudit(r.Context(), principal.ID, "files.archive.cancel", id, map[string]any{"jobId": id})
	return httpx.OK(w, map[string]any{"ok": true})
}

func (s *Service) downloadArchive(w http.ResponseWriter, r *http.Request) error {
	id := r.PathValue("id")
	if !validArchiveJobID(id) {
		return httpx.BadRequest("Mã tiến trình nén không hợp lệ.")
	}
	principal, _ := access.PrincipalFrom(r.Context())
	path, name, snapshot, err := s.archives.archiveFile(principal.ID, id)
	if err != nil {
		return httpx.Conflict(err.Error())
	}
	details := map[string]any{"jobId": id, "path": snapshot.SourcePath, "archiveBytes": snapshot.ArchiveBytes}
	s.writeAudit(r.Context(), principal.ID, "files.archive.download", snapshot.SourcePath, details)
	return serveArchiveFile(w, r, path, name)
}

func (s *Service) dragDownload(w http.ResponseWriter, r *http.Request) error {
	volume, err := s.volumes.find(requestedVolumeID(r))
	if err != nil {
		return err
	}
	directory, err := resolveManagedPath(volume, r.URL.Query().Get("path"), true)
	if err != nil {
		return err
	}
	info, err := os.Lstat(directory.Absolute)
	if err != nil || info.Mode()&os.ModeSymlink != 0 || !info.IsDir() {
		return httpx.BadRequest("Kéo ra máy tính chỉ nén thư mục thông thường.")
	}
	principal, _ := access.PrincipalFrom(r.Context())
	snapshot, err := s.archives.start(context.WithoutCancel(r.Context()), principal.ID, directory.Absolute, directory.Relative, filepath.Base(directory.Absolute))
	if err != nil {
		return httpx.Conflict(err.Error())
	}
	s.writeAudit(r.Context(), principal.ID, "files.archive.drag.start", directory.Relative, map[string]any{"path": directory.Relative, "jobId": snapshot.ID, "source": "drag-out"})
	job, ok := s.archives.find(principal.ID, snapshot.ID)
	if !ok {
		return httpx.NotFound("Tiến trình nén thư mục không còn tồn tại.")
	}
	timer := time.NewTimer(archiveMaximumWait)
	defer timer.Stop()
	select {
	case <-r.Context().Done():
		return r.Context().Err()
	case <-timer.C:
		return &httpx.Error{Status: http.StatusGatewayTimeout, Message: "Quá trình nén thư mục vượt quá thời gian chờ 30 phút."}
	case <-job.done:
	}
	path, name, ready, err := s.archives.archiveFile(principal.ID, snapshot.ID)
	if err != nil {
		status := http.StatusInternalServerError
		if ready.Phase == "cancelled" {
			status = http.StatusConflict
		}
		return &httpx.Error{Status: status, Message: err.Error(), Cause: err}
	}
	details := map[string]any{"path": directory.Relative, "jobId": snapshot.ID, "archiveBytes": ready.ArchiveBytes, "source": "drag-out"}
	s.writeAudit(r.Context(), principal.ID, "files.archive.drag.download", directory.Relative, details)
	return serveArchiveFile(w, r, path, name)
}

func serveArchiveFile(w http.ResponseWriter, r *http.Request, path, name string) error {
	file, err := os.Open(path)
	if err != nil {
		return httpx.NotFound("Tệp ZIP tạm không còn tồn tại.")
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil || !info.Mode().IsRegular() {
		return httpx.NotFound("Tệp ZIP tạm không còn tồn tại.")
	}
	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", mime.FormatMediaType("attachment", map[string]string{"filename": safeDownloadName(name)}))
	w.Header().Set("Cache-Control", "private, no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("X-Frame-Options", "DENY")
	http.ServeContent(w, r, name, info.ModTime(), file)
	return nil
}

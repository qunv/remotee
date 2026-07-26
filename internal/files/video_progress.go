package files

import (
	"errors"
	"fmt"
	"math"
	"net/http"
	"os"

	"github.com/jackc/pgx/v5"
	"github.com/qunv/server-manager/remotee/internal/access"
	"github.com/qunv/server-manager/remotee/internal/platform/httpx"
)

const maxVideoProgressSeconds = 31.0 * 24.0 * 60.0 * 60.0

type videoProgress struct {
	PositionSeconds float64 `json:"positionSeconds"`
	DurationSeconds float64 `json:"durationSeconds"`
	Completed       bool    `json:"completed"`
	UpdatedAt       string  `json:"updatedAt"`
}

func (s *Service) getVideoProgress(w http.ResponseWriter, r *http.Request) error {
	target, revision, err := s.resolveVideo(r, r.URL.Query().Get("path"), "đọc")
	if err != nil {
		return err
	}
	principal, _ := access.PrincipalFrom(r.Context())
	var progress videoProgress
	err = s.pool.QueryRow(r.Context(), `
SELECT position_seconds,duration_seconds,completed,updated_at::text
FROM video_watch_progress
WHERE user_id=$1 AND file_revision=$2`, principal.ID, revision).Scan(
		&progress.PositionSeconds, &progress.DurationSeconds, &progress.Completed, &progress.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.OK(w, map[string]any{
			"path": target.Relative, "hasProgress": false,
			"positionSeconds": 0.0, "durationSeconds": 0.0,
			"completed": false, "updatedAt": "",
		})
	}
	if err != nil {
		return httpx.ServiceUnavailable("Không thể đọc tiến độ xem. Hãy kiểm tra migration database.", err)
	}
	return httpx.OK(w, map[string]any{
		"path": target.Relative, "hasProgress": true,
		"positionSeconds": progress.PositionSeconds, "durationSeconds": progress.DurationSeconds,
		"completed": progress.Completed, "updatedAt": progress.UpdatedAt,
	})
}

type videoProgressInput struct {
	Path            string  `json:"path"`
	PositionSeconds float64 `json:"positionSeconds"`
	DurationSeconds float64 `json:"durationSeconds"`
	Reset           bool    `json:"reset"`
}

func (s *Service) putVideoProgress(w http.ResponseWriter, r *http.Request) error {
	var input videoProgressInput
	if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil || input.Path == "" || len(input.Path) > maxManagedPathLength {
		return httpx.BadRequest("Đường dẫn hoặc thời lượng video không hợp lệ.")
	}
	if math.IsNaN(input.PositionSeconds) || math.IsInf(input.PositionSeconds, 0) ||
		math.IsNaN(input.DurationSeconds) || math.IsInf(input.DurationSeconds, 0) ||
		input.PositionSeconds < 0 || input.DurationSeconds < 0 ||
		input.PositionSeconds > maxVideoProgressSeconds || input.DurationSeconds > maxVideoProgressSeconds {
		return httpx.BadRequest("Mốc phát hoặc thời lượng video nằm ngoài phạm vi cho phép.")
	}
	target, revision, err := s.resolveVideo(r, input.Path, "lưu")
	if err != nil {
		return err
	}
	position, duration, completed := normalizedVideoProgress(input.PositionSeconds, input.DurationSeconds)
	principal, _ := access.PrincipalFrom(r.Context())
	tag, err := s.pool.Exec(r.Context(), `
INSERT INTO video_watch_progress
(user_id,file_revision,relative_path,position_seconds,duration_seconds,completed)
SELECT id,$2,$3,$4,$5,$6 FROM app_users WHERE id=$1 AND active=TRUE
ON CONFLICT(user_id,file_revision) DO UPDATE SET
relative_path=EXCLUDED.relative_path,
position_seconds=CASE
  WHEN $7 OR EXCLUDED.position_seconds>=5 OR video_watch_progress.position_seconds<5
  THEN EXCLUDED.position_seconds ELSE video_watch_progress.position_seconds END,
duration_seconds=GREATEST(EXCLUDED.duration_seconds,video_watch_progress.duration_seconds),
completed=CASE
  WHEN $7 OR EXCLUDED.position_seconds>=5 OR video_watch_progress.position_seconds<5
  THEN EXCLUDED.completed ELSE video_watch_progress.completed END`,
		principal.ID, revision, target.Relative, position, duration, completed, input.Reset,
	)
	if err != nil {
		return httpx.ServiceUnavailable("Không thể lưu tiến độ xem. Hãy kiểm tra migration database.", err)
	}
	if tag.RowsAffected() == 0 {
		return httpx.NotFound("Tài khoản không còn khả dụng.")
	}
	return httpx.OK(w, map[string]any{
		"ok": true, "positionSeconds": position,
		"durationSeconds": duration, "completed": completed,
	})
}

func normalizedVideoProgress(requestedPosition, requestedDuration float64) (float64, float64, bool) {
	duration := min(max(requestedDuration, 0), maxVideoProgressSeconds)
	position := min(max(requestedPosition, 0), maxVideoProgressSeconds)
	if duration > 0 {
		position = min(position, duration)
	}
	completionWindow := 0.0
	if duration > 0 {
		completionWindow = max(5.0, min(30.0, duration*0.02))
	}
	completed := duration > 0 && position >= max(0.0, duration-completionWindow)
	return position, duration, completed
}

func (s *Service) resolveVideo(r *http.Request, path, action string) (resolvedPath, string, error) {
	volume, err := s.volumes.find(requestedVolumeID(r))
	if err != nil {
		return resolvedPath{}, "", err
	}
	target, err := resolveManagedPath(volume, path, false)
	if err != nil {
		return resolvedPath{}, "", httpx.NotFound(err.Error())
	}
	info, err := os.Lstat(target.Absolute)
	if err != nil {
		return resolvedPath{}, "", httpx.NotFound("Không tìm thấy tệp hoặc thư mục.")
	}
	if info.Mode()&os.ModeSymlink != 0 || !info.Mode().IsRegular() {
		return resolvedPath{}, "", httpx.BadRequest(fmt.Sprintf("Chỉ có thể %s tiến độ của tệp video thông thường.", action))
	}
	mimeType, ok := mediaMimeType(target.Absolute)
	if !ok || len(mimeType) < 6 || mimeType[:6] != "video/" {
		return resolvedPath{}, "", &httpx.Error{Status: http.StatusUnsupportedMediaType, Message: "Tệp này không phải video được hỗ trợ."}
	}
	revision, err := legacyFileRevision(target.Absolute, info)
	if err != nil {
		return resolvedPath{}, "", &httpx.Error{Status: http.StatusInternalServerError, Message: "Không thể xác định phiên bản của video.", Cause: err}
	}
	return target, revision, nil
}

// libstdc++ file_clock uses 2174-01-01 as its epoch. C++ stores the raw
// file_time_type count, so subtract the exact nanosecond offset to preserve
// compatibility with existing video progress and text revision records.
const libstdcxxFileClockOffsetNanos int64 = 6437664000000000000

func legacyFileRevision(path string, info os.FileInfo) (string, error) {
	identity, err := fileIdentity(path)
	if err != nil {
		return "", err
	}
	fileClockCount := info.ModTime().UnixNano() - libstdcxxFileClockOffsetNanos
	return fmt.Sprintf("%s:%d:%d", identity, info.Size(), fileClockCount), nil
}

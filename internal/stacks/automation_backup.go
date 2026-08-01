package stacks

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

const backupOutputLimit = 256 << 10

type dockerCreateResponse struct {
	ID string `json:"Id"`
}

type dockerWaitResponse struct {
	StatusCode int64 `json:"StatusCode"`
	Error      *struct {
		Message string `json:"Message"`
	} `json:"Error"`
}

func (s *Service) executeBackup(ctx context.Context, schedule BackupSchedule, run BackupRun) (objectKey, localPath string, size int64, checksum, output string, err error) {
	stack, ok, err := s.repository.Find(ctx, schedule.StackID)
	if err != nil || !ok {
		if err == nil {
			err = fmt.Errorf("stack no longer exists")
		}
		return "", "", 0, strings.Repeat("0", 64), "", err
	}
	if _, exists := stack.Secrets[schedule.PasswordSecretName]; !exists {
		return "", "", 0, strings.Repeat("0", 64), "", fmt.Errorf("configured password secret no longer exists")
	}
	projectDirectory, err := s.compose.ProjectDirectory(stack.Key)
	if err != nil {
		return "", "", 0, strings.Repeat("0", 64), "", err
	}
	backupDirectory := filepath.Join(projectDirectory, "backups", strconv.FormatInt(schedule.ID, 10))
	if err := os.MkdirAll(backupDirectory, 0o700); err != nil {
		return "", "", 0, strings.Repeat("0", 64), "", err
	}
	if err := os.Chmod(backupDirectory, 0o700); err != nil {
		return "", "", 0, strings.Repeat("0", 64), "", err
	}
	filename, image, command, err := backupCommand(schedule, run.ID)
	if err != nil {
		return "", "", 0, strings.Repeat("0", 64), "", err
	}
	localPath = filepath.Join(backupDirectory, filename)
	secretPath := filepath.Join(projectDirectory, "secrets", schedule.PasswordSecretName)
	if err := s.pullBackupImage(ctx, image); err != nil {
		return "", "", 0, strings.Repeat("0", 64), "", err
	}
	containerName := fmt.Sprintf("remotee-backup-%d-%d", schedule.ID, run.ID)
	createBody := map[string]any{
		"Image": image, "Cmd": []string{"sh", "-ec", command}, "Tty": true,
		"Env": []string{
			"DB_HOST=" + schedule.DatabaseHost,
			"DB_PORT=" + strconv.Itoa(schedule.DatabasePort),
			"DB_NAME=" + schedule.DatabaseName,
			"DB_USER=" + schedule.DatabaseUser,
		},
		"Labels": map[string]string{
			"io.remotee.kind": "resource-backup", "io.remotee.schedule": strconv.FormatInt(schedule.ID, 10),
			"io.remotee.run": strconv.FormatInt(run.ID, 10), "io.remotee.stack": stack.Key,
		},
		"HostConfig": map[string]any{
			"NetworkMode":    schedule.NetworkName,
			"Binds":          []string{backupDirectory + ":/backup", secretPath + ":/run/remotee/password:ro"},
			"ReadonlyRootfs": true, "AutoRemove": false,
			"CapDrop": []string{"ALL"}, "SecurityOpt": []string{"no-new-privileges"},
			"Memory": int64(512 << 20), "PidsLimit": 128,
			"Tmpfs": map[string]string{"/tmp": "rw,noexec,nosuid,size=64m,mode=1777"},
		},
	}
	var created dockerCreateResponse
	if err := s.engine.Do(ctx, http.MethodPost, "/containers/create", url.Values{"name": []string{containerName}}, createBody, &created); err != nil {
		return "", "", 0, strings.Repeat("0", 64), "", fmt.Errorf("create backup helper: %w", err)
	}
	if created.ID == "" {
		return "", "", 0, strings.Repeat("0", 64), "", fmt.Errorf("Docker did not return a backup helper ID")
	}
	defer func() {
		cleanupCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		_ = s.engine.Do(cleanupCtx, http.MethodDelete, "/containers/"+dockerEscape(created.ID), url.Values{"force": []string{"1"}, "v": []string{"1"}}, nil, nil)
	}()
	if err := s.engine.Do(ctx, http.MethodPost, "/containers/"+dockerEscape(created.ID)+"/start", nil, nil, nil); err != nil {
		return "", "", 0, strings.Repeat("0", 64), "", fmt.Errorf("start backup helper: %w", err)
	}
	var waited dockerWaitResponse
	if err := s.engine.Do(ctx, http.MethodPost, "/containers/"+dockerEscape(created.ID)+"/wait", url.Values{"condition": []string{"not-running"}}, nil, &waited); err != nil {
		return "", "", 0, strings.Repeat("0", 64), "", fmt.Errorf("wait for backup helper: %w", err)
	}
	var logs strings.Builder
	_ = s.engine.Do(ctx, http.MethodGet, "/containers/"+dockerEscape(created.ID)+"/logs", url.Values{
		"stdout": []string{"1"}, "stderr": []string{"1"}, "tail": []string{"500"},
	}, nil, &limitedStringWriter{builder: &logs, remaining: backupOutputLimit})
	output = strings.TrimSpace(logs.String())
	if waited.StatusCode != 0 {
		message := fmt.Sprintf("backup helper exited with status %d", waited.StatusCode)
		if waited.Error != nil && waited.Error.Message != "" {
			message += ": " + waited.Error.Message
		}
		return "", localPath, 0, strings.Repeat("0", 64), output, errors.New(message)
	}
	info, err := os.Stat(localPath)
	if err != nil || !info.Mode().IsRegular() || info.Size() <= 0 {
		if err == nil {
			err = fmt.Errorf("backup helper did not create a regular non-empty artifact")
		}
		return "", localPath, 0, strings.Repeat("0", 64), output, err
	}
	checksum, err = fileSHA256(localPath)
	if err != nil {
		return "", localPath, 0, strings.Repeat("0", 64), output, err
	}
	size = info.Size()
	objectKey = filepath.ToSlash(filepath.Join(strings.Trim(schedule.Name, " /"), filename))
	if schedule.DestinationType == "s3" {
		destination, err := s.profileBackupDestination(ctx, schedule)
		if err != nil {
			return "", localPath, size, checksum, output, err
		}
		objectKey = strings.Trim(strings.TrimSpace(destination.Prefix), "/")
		if objectKey != "" {
			objectKey += "/"
		}
		objectKey += stack.Key + "/" + filename
		if err := s.uploadS3Object(ctx, destination, objectKey, localPath, checksum); err != nil {
			return objectKey, localPath, size, checksum, output, err
		}
	}
	return objectKey, localPath, size, checksum, output, nil
}

func backupCommand(schedule BackupSchedule, runID int64) (filename, image, command string, err error) {
	stamp := time.Now().UTC().Format("20060102T150405Z")
	base := fmt.Sprintf("backup-%s-%d", stamp, runID)
	switch schedule.Engine {
	case "postgres":
		filename = base + ".dump"
		image = "postgres:16-alpine"
		command = `export PGPASSWORD="$(cat /run/remotee/password)"; pg_dump --no-owner --no-privileges --format=custom --file=/backup/` + filename + ` --host="$DB_HOST" --port="$DB_PORT" --username="$DB_USER" "$DB_NAME"`
	case "mysql", "mariadb":
		filename = base + ".sql.gz"
		image = "mariadb:11"
		command = `mariadb-dump --single-transaction --quick --host="$DB_HOST" --port="$DB_PORT" --user="$DB_USER" --password="$(cat /run/remotee/password)" "$DB_NAME" | gzip -c > /backup/` + filename
	case "mongodb":
		filename = base + ".archive.gz"
		image = "mongo:8"
		command = `password="$(cat /run/remotee/password)"; escaped="$(printf '%s' "$password" | sed "s/'/''/g")"; printf "password: '%s'\n" "$escaped" > /tmp/mongodump.yml; mongodump --config=/tmp/mongodump.yml --host="$DB_HOST" --port="$DB_PORT" --username="$DB_USER" --authenticationDatabase=admin --db="$DB_NAME" --archive=/backup/` + filename + ` --gzip`
	default:
		return "", "", "", fmt.Errorf("unsupported backup engine %q", schedule.Engine)
	}
	return filename, image, command, nil
}

func (s *Service) pullBackupImage(ctx context.Context, image string) error {
	pullCtx, cancel := context.WithTimeout(ctx, 10*time.Minute)
	defer cancel()
	if err := s.engine.Do(pullCtx, http.MethodPost, "/images/create", url.Values{"fromImage": []string{image}}, nil, io.Discard); err != nil {
		return fmt.Errorf("pull backup helper image %s: %w", image, err)
	}
	return nil
}

func (s *Service) decryptInlineBackupDestination(schedule BackupSchedule) (BackupDestination, error) {
	var destination BackupDestination
	data, err := s.box.Decrypt(schedule.DestinationCipher)
	if err != nil {
		return destination, fmt.Errorf("decrypt backup destination: %w", err)
	}
	if err := json.Unmarshal(data, &destination); err != nil {
		return destination, fmt.Errorf("decode backup destination: %w", err)
	}
	return destination, nil
}

func (s *Service) decryptBackupDestination(schedule BackupSchedule) (BackupDestination, error) {
	return s.decryptInlineBackupDestination(schedule)
}

func (s *Service) pruneBackupArtifacts(ctx context.Context, schedule BackupSchedule) {
	items, err := s.repository.SuccessfulBackupArtifacts(ctx, schedule.ID)
	if err != nil || len(items) <= schedule.RetentionCount {
		return
	}
	var destination BackupDestination
	if schedule.DestinationType == "s3" {
		destination, err = s.profileBackupDestination(ctx, schedule)
		if err != nil {
			s.logger.Warn("decrypt backup retention destination", "schedule_id", schedule.ID, "error", err)
			return
		}
	}
	for _, item := range items[schedule.RetentionCount:] {
		if item.LocalPath != "" {
			_ = os.Remove(item.LocalPath)
		}
		if schedule.DestinationType == "s3" && item.ObjectKey != "" {
			deleteCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
			err := s.deleteS3Object(deleteCtx, destination, item.ObjectKey)
			cancel()
			if err != nil {
				s.logger.Warn("delete expired S3 backup", "run_id", item.ID, "error", err)
			}
		}
	}
}

func fileSHA256(path string) (string, error) {
	file, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer file.Close()
	hash := sha256.New()
	if _, err := io.Copy(hash, file); err != nil {
		return "", err
	}
	return hex.EncodeToString(hash.Sum(nil)), nil
}

func dockerEscape(value string) string {
	return url.PathEscape(value)
}

type limitedStringWriter struct {
	builder   *strings.Builder
	remaining int
}

func (w *limitedStringWriter) Write(data []byte) (int, error) {
	original := len(data)
	if w.remaining <= 0 {
		return original, nil
	}
	if len(data) > w.remaining {
		data = data[:w.remaining]
	}
	_, _ = w.builder.Write(data)
	w.remaining -= len(data)
	return original, nil
}

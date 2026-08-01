package stacks

import (
	"context"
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

func (s *Service) executeRestore(ctx context.Context, schedule BackupSchedule, source BackupRun, restore RestoreRun) (actualChecksum, output string, err error) {
	stack, ok, err := s.repository.Find(ctx, schedule.StackID)
	if err != nil || !ok {
		if err == nil {
			err = fmt.Errorf("stack no longer exists")
		}
		return strings.Repeat("0", 64), "", err
	}
	if _, exists := stack.Secrets[schedule.PasswordSecretName]; !exists {
		return strings.Repeat("0", 64), "", fmt.Errorf("configured password secret no longer exists")
	}
	projectDirectory, err := s.compose.ProjectDirectory(stack.Key)
	if err != nil {
		return strings.Repeat("0", 64), "", err
	}
	artifactPath, cleanup, err := s.restoreArtifact(ctx, projectDirectory, schedule, source, restore)
	if err != nil {
		return strings.Repeat("0", 64), "", err
	}
	defer cleanup()
	actualChecksum, err = verifyRestoreArtifact(artifactPath, source.SizeBytes, source.ChecksumSHA256)
	if err != nil {
		return actualChecksum, "", err
	}
	image, command, err := restoreCommand(schedule, restore.Mode)
	if err != nil {
		return actualChecksum, "", err
	}
	if err := s.pullBackupImage(ctx, image); err != nil {
		return actualChecksum, "", err
	}
	secretPath := filepath.Join(projectDirectory, "secrets", schedule.PasswordSecretName)
	containerName := fmt.Sprintf("remotee-restore-%d-%d", schedule.ID, restore.ID)
	createBody := map[string]any{
		"Image": image, "Cmd": []string{"sh", "-ec", command}, "Tty": true,
		"Env": []string{
			"DB_HOST=" + schedule.DatabaseHost,
			"DB_PORT=" + strconv.Itoa(schedule.DatabasePort),
			"DB_NAME=" + schedule.DatabaseName,
			"DB_USER=" + schedule.DatabaseUser,
			"TARGET_DB=" + restore.TargetDatabaseName,
		},
		"Labels": map[string]string{
			"io.remotee.kind": "resource-restore", "io.remotee.schedule": strconv.FormatInt(schedule.ID, 10),
			"io.remotee.backup-run": strconv.FormatInt(source.ID, 10), "io.remotee.restore-run": strconv.FormatInt(restore.ID, 10),
			"io.remotee.stack": stack.Key, "io.remotee.mode": restore.Mode,
		},
		"HostConfig": map[string]any{
			"NetworkMode": schedule.NetworkName,
			"Binds": []string{
				artifactPath + ":/restore/artifact:ro",
				secretPath + ":/run/remotee/password:ro",
			},
			"ReadonlyRootfs": true, "AutoRemove": false,
			"CapDrop": []string{"ALL"}, "SecurityOpt": []string{"no-new-privileges"},
			"Memory": int64(512 << 20), "PidsLimit": 128,
			"Tmpfs": map[string]string{"/tmp": "rw,noexec,nosuid,size=64m,mode=1777"},
		},
	}
	var created dockerCreateResponse
	if err := s.engine.Do(ctx, http.MethodPost, "/containers/create", url.Values{"name": []string{containerName}}, createBody, &created); err != nil {
		return actualChecksum, "", fmt.Errorf("create restore helper: %w", err)
	}
	if created.ID == "" {
		return actualChecksum, "", fmt.Errorf("Docker did not return a restore helper ID")
	}
	defer func() {
		cleanupCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		_ = s.engine.Do(cleanupCtx, http.MethodDelete, "/containers/"+dockerEscape(created.ID), url.Values{"force": []string{"1"}, "v": []string{"1"}}, nil, nil)
	}()
	if err := s.engine.Do(ctx, http.MethodPost, "/containers/"+dockerEscape(created.ID)+"/start", nil, nil, nil); err != nil {
		return actualChecksum, "", fmt.Errorf("start restore helper: %w", err)
	}
	var waited dockerWaitResponse
	if err := s.engine.Do(ctx, http.MethodPost, "/containers/"+dockerEscape(created.ID)+"/wait", url.Values{"condition": []string{"not-running"}}, nil, &waited); err != nil {
		return actualChecksum, "", fmt.Errorf("wait for restore helper: %w", err)
	}
	var logs strings.Builder
	_ = s.engine.Do(ctx, http.MethodGet, "/containers/"+dockerEscape(created.ID)+"/logs", url.Values{
		"stdout": []string{"1"}, "stderr": []string{"1"}, "tail": []string{"500"},
	}, nil, &limitedStringWriter{builder: &logs, remaining: backupOutputLimit})
	output = strings.TrimSpace(logs.String())
	if waited.StatusCode != 0 {
		message := fmt.Sprintf("restore helper exited with status %d", waited.StatusCode)
		if waited.Error != nil && waited.Error.Message != "" {
			message += ": " + waited.Error.Message
		}
		return actualChecksum, output, errors.New(message)
	}
	return actualChecksum, output, nil
}

func restoreCommand(schedule BackupSchedule, mode string) (image, command string, err error) {
	if mode != "restore" && mode != "drill" {
		return "", "", fmt.Errorf("unsupported restore mode %q", mode)
	}
	if mode == "drill" {
		return restoreDrillCommand(schedule)
	}
	switch schedule.Engine {
	case "postgres":
		image = "postgres:16-alpine"
		command = `export PGPASSWORD="$(cat /run/remotee/password)"; pg_restore --clean --if-exists --exit-on-error --no-owner --no-privileges --host="$DB_HOST" --port="$DB_PORT" --username="$DB_USER" --dbname="$TARGET_DB" /restore/artifact`
	case "mysql", "mariadb":
		image = "mariadb:11"
		command = `export MYSQL_PWD="$(cat /run/remotee/password)"; gzip -t /restore/artifact; gzip -dc /restore/artifact | mariadb --host="$DB_HOST" --port="$DB_PORT" --user="$DB_USER" --database="$TARGET_DB"`
	case "mongodb":
		image = "mongo:8"
		command = `password="$(cat /run/remotee/password)"; escaped="$(printf '%s' "$password" | sed "s/'/''/g")"; printf "password: '%s'\n" "$escaped" > /tmp/mongorestore.yml; mongorestore --config=/tmp/mongorestore.yml --host="$DB_HOST" --port="$DB_PORT" --username="$DB_USER" --authenticationDatabase=admin --archive=/restore/artifact --gzip --drop --nsInclude="$DB_NAME.*" --nsFrom="$DB_NAME.*" --nsTo="$TARGET_DB.*"`
	default:
		return "", "", fmt.Errorf("unsupported restore engine %q", schedule.Engine)
	}
	return image, command, nil
}

func restoreDrillCommand(schedule BackupSchedule) (image, command string, err error) {
	switch schedule.Engine {
	case "postgres":
		image = "postgres:16-alpine"
		command = `export PGPASSWORD="$(cat /run/remotee/password)"; cleanup() { dropdb --if-exists --host="$DB_HOST" --port="$DB_PORT" --username="$DB_USER" "$TARGET_DB" >/dev/null; }; trap cleanup EXIT INT TERM; cleanup; createdb --host="$DB_HOST" --port="$DB_PORT" --username="$DB_USER" "$TARGET_DB"; pg_restore --exit-on-error --no-owner --no-privileges --host="$DB_HOST" --port="$DB_PORT" --username="$DB_USER" --dbname="$TARGET_DB" /restore/artifact; psql --host="$DB_HOST" --port="$DB_PORT" --username="$DB_USER" --dbname="$TARGET_DB" --tuples-only --command='SELECT 1' >/dev/null; cleanup; trap - EXIT INT TERM`
	case "mysql", "mariadb":
		image = "mariadb:11"
		command = `export MYSQL_PWD="$(cat /run/remotee/password)"; cleanup() { mariadb --host="$DB_HOST" --port="$DB_PORT" --user="$DB_USER" --execute="DROP DATABASE IF EXISTS $TARGET_DB" >/dev/null; }; trap cleanup EXIT INT TERM; cleanup; mariadb --host="$DB_HOST" --port="$DB_PORT" --user="$DB_USER" --execute="CREATE DATABASE $TARGET_DB"; gzip -t /restore/artifact; gzip -dc /restore/artifact | mariadb --host="$DB_HOST" --port="$DB_PORT" --user="$DB_USER" --database="$TARGET_DB"; mariadb --host="$DB_HOST" --port="$DB_PORT" --user="$DB_USER" --database="$TARGET_DB" --execute='SELECT 1' >/dev/null; cleanup; trap - EXIT INT TERM`
	case "mongodb":
		image = "mongo:8"
		command = `password="$(cat /run/remotee/password)"; escaped="$(printf '%s' "$password" | sed "s/'/''/g")"; printf "password: '%s'\n" "$escaped" > /tmp/mongorestore.yml; cleanup() { DB_PASSWORD="$password" mongosh --quiet --host="$DB_HOST" --port="$DB_PORT" --eval='const admin=db.getSiblingDB("admin"); if (!admin.auth(process.env.DB_USER,process.env.DB_PASSWORD)) quit(2); db.getSiblingDB(process.env.TARGET_DB).dropDatabase();' >/dev/null; }; trap cleanup EXIT INT TERM; cleanup; mongorestore --config=/tmp/mongorestore.yml --host="$DB_HOST" --port="$DB_PORT" --username="$DB_USER" --authenticationDatabase=admin --archive=/restore/artifact --gzip --drop --nsInclude="$DB_NAME.*" --nsFrom="$DB_NAME.*" --nsTo="$TARGET_DB.*"; DB_PASSWORD="$password" mongosh --quiet --host="$DB_HOST" --port="$DB_PORT" --eval='const admin=db.getSiblingDB("admin"); if (!admin.auth(process.env.DB_USER,process.env.DB_PASSWORD)) quit(2); const result=db.getSiblingDB(process.env.TARGET_DB).runCommand({ping:1}); if (!result.ok) quit(3);' >/dev/null; cleanup; trap - EXIT INT TERM`
	default:
		return "", "", fmt.Errorf("unsupported restore engine %q", schedule.Engine)
	}
	return image, command, nil
}

func drillTargetDatabaseName(scheduleID int64, now time.Time) string {
	return fmt.Sprintf("remotee_drill_%d_%s", scheduleID, strconv.FormatInt(now.UTC().UnixNano(), 36))
}

func (s *Service) restoreArtifact(ctx context.Context, projectDirectory string, schedule BackupSchedule, source BackupRun, restore RestoreRun) (string, func(), error) {
	restoreRoot := filepath.Join(projectDirectory, "restores")
	restoreDirectory := filepath.Join(restoreRoot, strconv.FormatInt(restore.ID, 10))
	if err := ensurePrivateRestoreDirectory(restoreRoot); err != nil {
		return "", func() {}, err
	}
	if err := ensurePrivateRestoreDirectory(restoreDirectory); err != nil {
		return "", func() {}, err
	}
	cleanup := func() { _ = os.RemoveAll(restoreDirectory) }
	artifactPath := filepath.Join(restoreDirectory, "artifact")
	switch schedule.DestinationType {
	case "local":
		sourcePath, err := safeLocalBackupArtifact(projectDirectory, schedule.ID, source.LocalPath)
		if err != nil {
			cleanup()
			return "", func() {}, err
		}
		if err := copyRestoreArtifact(sourcePath, artifactPath, source.SizeBytes); err != nil {
			cleanup()
			return "", func() {}, err
		}
	case "s3":
		if source.ObjectKey == "" {
			cleanup()
			return "", func() {}, fmt.Errorf("backup artifact is unavailable")
		}
		destination, err := s.profileBackupDestination(ctx, schedule)
		if err != nil {
			cleanup()
			return "", func() {}, err
		}
		if err := s.downloadS3Object(ctx, destination, source.ObjectKey, artifactPath, source.SizeBytes); err != nil {
			cleanup()
			return "", func() {}, err
		}
	default:
		cleanup()
		return "", func() {}, fmt.Errorf("backup artifact is unavailable")
	}
	return artifactPath, cleanup, nil
}

func copyRestoreArtifact(sourcePath, targetPath string, expectedSize int64) error {
	if expectedSize <= 0 {
		return fmt.Errorf("backup artifact has an invalid expected size")
	}
	source, err := os.Open(sourcePath)
	if err != nil {
		return err
	}
	defer source.Close()
	target, err := os.OpenFile(targetPath, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return err
	}
	written, copyErr := io.Copy(target, io.LimitReader(source, expectedSize+1))
	syncErr := target.Sync()
	closeErr := target.Close()
	if copyErr != nil || syncErr != nil || closeErr != nil || written != expectedSize {
		_ = os.Remove(targetPath)
		switch {
		case copyErr != nil:
			return copyErr
		case syncErr != nil:
			return syncErr
		case closeErr != nil:
			return closeErr
		default:
			return fmt.Errorf("local artifact size mismatch: expected %d, got %d", expectedSize, written)
		}
	}
	return nil
}

func ensurePrivateRestoreDirectory(path string) error {
	if err := os.MkdirAll(path, 0o700); err != nil {
		return err
	}
	info, err := os.Lstat(path)
	if err != nil {
		return err
	}
	if info.Mode()&os.ModeSymlink != 0 || !info.IsDir() {
		return fmt.Errorf("unsafe restore directory")
	}
	return os.Chmod(path, 0o700)
}

func safeLocalBackupArtifact(projectDirectory string, scheduleID int64, candidate string) (string, error) {
	if strings.TrimSpace(candidate) == "" {
		return "", fmt.Errorf("local backup artifact is unavailable")
	}
	backupRoot := filepath.Join(projectDirectory, "backups", strconv.FormatInt(scheduleID, 10))
	canonicalRoot, err := filepath.EvalSymlinks(backupRoot)
	if err != nil {
		return "", fmt.Errorf("resolve backup directory: %w", err)
	}
	canonicalCandidate, err := filepath.EvalSymlinks(candidate)
	if err != nil {
		return "", fmt.Errorf("resolve backup artifact: %w", err)
	}
	relative, err := filepath.Rel(canonicalRoot, canonicalCandidate)
	if err != nil || relative == "." || filepath.IsAbs(relative) || relative == ".." || strings.HasPrefix(relative, ".."+string(os.PathSeparator)) {
		return "", fmt.Errorf("backup artifact is outside the managed backup directory")
	}
	info, err := os.Lstat(candidate)
	if err != nil {
		return "", err
	}
	if info.Mode()&os.ModeSymlink != 0 || !info.Mode().IsRegular() {
		return "", fmt.Errorf("backup artifact is not a safe regular file")
	}
	return canonicalCandidate, nil
}

func verifyRestoreArtifact(path string, expectedSize int64, expectedChecksum string) (string, error) {
	if expectedSize <= 0 {
		return strings.Repeat("0", 64), fmt.Errorf("backup artifact has an invalid expected size")
	}
	info, err := os.Stat(path)
	if err != nil {
		return strings.Repeat("0", 64), err
	}
	if !info.Mode().IsRegular() || info.Size() != expectedSize {
		return strings.Repeat("0", 64), fmt.Errorf("backup artifact size mismatch: expected %d, got %d", expectedSize, info.Size())
	}
	actualChecksum, err := fileSHA256(path)
	if err != nil {
		return strings.Repeat("0", 64), err
	}
	expectedChecksum = strings.ToLower(strings.TrimSpace(expectedChecksum))
	if len(expectedChecksum) != 64 || expectedChecksum == strings.Repeat("0", 64) || actualChecksum != expectedChecksum {
		return actualChecksum, fmt.Errorf("backup artifact checksum mismatch")
	}
	return actualChecksum, nil
}

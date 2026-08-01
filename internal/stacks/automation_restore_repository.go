package stacks

import (
	"context"
	"errors"
	"fmt"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

func (r *Repository) BackupArtifact(ctx context.Context, stackID, scheduleID, runID int64) (BackupSchedule, BackupRun, bool, error) {
	var schedule BackupSchedule
	var run BackupRun
	err := r.pool.QueryRow(ctx, `
SELECT schedules.id,schedules.stack_id,COALESCE(schedules.storage_profile_id,0),stacks.stack_key,schedules.name,schedules.engine,schedules.service_name,
       schedules.network_name,schedules.database_name,schedules.database_user,schedules.password_secret_name,
       schedules.database_host,schedules.database_port,schedules.interval_minutes,schedules.retention_count,
       schedules.destination_type,schedules.destination_config_cipher,schedules.enabled,schedules.next_run_at::text,
       COALESCE(schedules.last_run_at::text,''),schedules.created_at::text,schedules.updated_at::text,
       runs.id,runs.schedule_id,runs.stack_id,runs.status,runs.object_key,runs.local_path,runs.size_bytes,
       runs.checksum_sha256,runs.output,runs.error_message,runs.started_at::text,COALESCE(runs.finished_at::text,'')
FROM resource_backup_runs runs
JOIN resource_backup_schedules schedules ON schedules.id=runs.schedule_id
JOIN docker_stacks stacks ON stacks.id=runs.stack_id
WHERE runs.id=$1 AND runs.schedule_id=$2 AND runs.stack_id=$3 AND runs.status='succeeded'`, runID, scheduleID, stackID).Scan(
		&schedule.ID, &schedule.StackID, &schedule.StorageProfileID, &schedule.StackKey, &schedule.Name, &schedule.Engine,
		&schedule.ServiceName, &schedule.NetworkName, &schedule.DatabaseName, &schedule.DatabaseUser,
		&schedule.PasswordSecretName, &schedule.DatabaseHost, &schedule.DatabasePort,
		&schedule.IntervalMinutes, &schedule.RetentionCount, &schedule.DestinationType,
		&schedule.DestinationCipher, &schedule.Enabled, &schedule.NextRunAt, &schedule.LastRunAt,
		&schedule.CreatedAt, &schedule.UpdatedAt,
		&run.ID, &run.ScheduleID, &run.StackID, &run.Status, &run.ObjectKey, &run.LocalPath,
		&run.SizeBytes, &run.ChecksumSHA256, &run.Output, &run.ErrorMessage, &run.StartedAt, &run.FinishedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return BackupSchedule{}, BackupRun{}, false, nil
	}
	return schedule, run, err == nil, err
}

func (r *Repository) RestoreRuns(ctx context.Context, stackID int64, limit int) ([]RestoreRun, error) {
	rows, err := r.pool.Query(ctx, `
SELECT id,backup_run_id,schedule_id,stack_id,mode,target_database_name,status,
       expected_checksum_sha256,actual_checksum_sha256,output,error_message,COALESCE(requested_by,0),
       started_at::text,COALESCE(finished_at::text,'')
FROM resource_restore_runs WHERE stack_id=$1 ORDER BY started_at DESC,id DESC LIMIT $2`, stackID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := make([]RestoreRun, 0)
	for rows.Next() {
		var item RestoreRun
		if err := scanRestoreRun(rows, &item); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func (r *Repository) TriggerRestore(ctx context.Context, stackID, scheduleID, backupRunID int64, mode, targetDatabaseName string, actorID int64) (RestoreRun, error) {
	if (mode != "restore" && mode != "drill") || !resourceNamePattern.MatchString(targetDatabaseName) {
		return RestoreRun{}, fmt.Errorf("invalid restore target")
	}
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return RestoreRun{}, err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	var sourceStatus, expectedChecksum string
	var sourceSize int64
	err = tx.QueryRow(ctx, `
SELECT runs.status,runs.size_bytes,runs.checksum_sha256
FROM resource_backup_runs runs
JOIN resource_backup_schedules schedules ON schedules.id=runs.schedule_id
WHERE runs.id=$1 AND runs.schedule_id=$2 AND runs.stack_id=$3
FOR UPDATE OF runs,schedules`, backupRunID, scheduleID, stackID).Scan(&sourceStatus, &sourceSize, &expectedChecksum)
	if err != nil {
		return RestoreRun{}, err
	}
	expectedChecksum = strings.ToLower(strings.TrimSpace(expectedChecksum))
	if sourceStatus != "succeeded" || sourceSize <= 0 || len(expectedChecksum) != 64 || expectedChecksum == strings.Repeat("0", 64) {
		return RestoreRun{}, pgx.ErrNoRows
	}
	var active bool
	if err := tx.QueryRow(ctx, `
SELECT EXISTS(SELECT 1 FROM resource_restore_runs
WHERE schedule_id=$1 AND status IN ('queued','running'))`, scheduleID).Scan(&active); err != nil {
		return RestoreRun{}, err
	}
	if active {
		return RestoreRun{}, errRestoreAlreadyActive
	}
	var item RestoreRun
	err = tx.QueryRow(ctx, `
INSERT INTO resource_restore_runs(
  backup_run_id,schedule_id,stack_id,mode,target_database_name,expected_checksum_sha256,requested_by)
VALUES($1,$2,$3,$4,$5,$6,NULLIF($7,0))
RETURNING id,backup_run_id,schedule_id,stack_id,mode,target_database_name,status,
          expected_checksum_sha256,actual_checksum_sha256,output,error_message,COALESCE(requested_by,0),
          started_at::text,COALESCE(finished_at::text,'')`,
		backupRunID, scheduleID, stackID, mode, targetDatabaseName, expectedChecksum, actorID,
	).Scan(&item.ID, &item.BackupRunID, &item.ScheduleID, &item.StackID, &item.Mode,
		&item.TargetDatabaseName, &item.Status, &item.ExpectedChecksumSHA256, &item.ActualChecksumSHA256,
		&item.Output, &item.ErrorMessage, &item.RequestedBy, &item.StartedAt, &item.FinishedAt)
	if err != nil {
		var databaseError *pgconn.PgError
		if errors.As(err, &databaseError) && databaseError.Code == "23505" &&
			(databaseError.ConstraintName == "resource_restore_runs_one_active_target_idx" || databaseError.ConstraintName == "resource_restore_runs_one_active_schedule_idx") {
			return RestoreRun{}, errRestoreAlreadyActive
		}
		return RestoreRun{}, err
	}
	if err := appendOutboxEventTx(ctx, tx, "backup."+mode+".queued", "resource_restore_run", strconv.FormatInt(item.ID, 10), map[string]any{
		"stackId": stackID, "scheduleId": scheduleID, "backupRunId": backupRunID,
		"restoreRunId": item.ID, "mode": mode, "targetDatabaseName": targetDatabaseName,
	}); err != nil {
		return RestoreRun{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return RestoreRun{}, err
	}
	return item, nil
}

func (r *Repository) ClaimRestoreRun(ctx context.Context) (BackupSchedule, BackupRun, RestoreRun, bool, error) {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return BackupSchedule{}, BackupRun{}, RestoreRun{}, false, err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	var schedule BackupSchedule
	var source BackupRun
	var restore RestoreRun
	err = tx.QueryRow(ctx, `
WITH selected AS (
  SELECT id FROM resource_restore_runs WHERE status='queued'
  ORDER BY started_at,id FOR UPDATE SKIP LOCKED LIMIT 1
)
UPDATE resource_restore_runs restores SET status='running'
FROM selected,resource_backup_runs runs,resource_backup_schedules schedules,docker_stacks stacks
WHERE restores.id=selected.id AND runs.id=restores.backup_run_id
  AND schedules.id=restores.schedule_id AND stacks.id=restores.stack_id
RETURNING schedules.id,schedules.stack_id,COALESCE(schedules.storage_profile_id,0),stacks.stack_key,schedules.name,schedules.engine,schedules.service_name,
          schedules.network_name,schedules.database_name,schedules.database_user,schedules.password_secret_name,
          schedules.database_host,schedules.database_port,schedules.interval_minutes,schedules.retention_count,
          schedules.destination_type,schedules.destination_config_cipher,schedules.enabled,schedules.next_run_at::text,
          COALESCE(schedules.last_run_at::text,''),schedules.created_at::text,schedules.updated_at::text,
          runs.id,runs.schedule_id,runs.stack_id,runs.status,runs.object_key,runs.local_path,runs.size_bytes,
          runs.checksum_sha256,runs.output,runs.error_message,runs.started_at::text,COALESCE(runs.finished_at::text,''),
          restores.id,restores.backup_run_id,restores.schedule_id,restores.stack_id,restores.mode,
          restores.target_database_name,restores.status,restores.expected_checksum_sha256,
          restores.actual_checksum_sha256,restores.output,restores.error_message,COALESCE(restores.requested_by,0),
          restores.started_at::text,COALESCE(restores.finished_at::text,'')`).Scan(
		&schedule.ID, &schedule.StackID, &schedule.StorageProfileID, &schedule.StackKey, &schedule.Name, &schedule.Engine,
		&schedule.ServiceName, &schedule.NetworkName, &schedule.DatabaseName, &schedule.DatabaseUser,
		&schedule.PasswordSecretName, &schedule.DatabaseHost, &schedule.DatabasePort,
		&schedule.IntervalMinutes, &schedule.RetentionCount, &schedule.DestinationType,
		&schedule.DestinationCipher, &schedule.Enabled, &schedule.NextRunAt, &schedule.LastRunAt,
		&schedule.CreatedAt, &schedule.UpdatedAt,
		&source.ID, &source.ScheduleID, &source.StackID, &source.Status, &source.ObjectKey, &source.LocalPath,
		&source.SizeBytes, &source.ChecksumSHA256, &source.Output, &source.ErrorMessage, &source.StartedAt, &source.FinishedAt,
		&restore.ID, &restore.BackupRunID, &restore.ScheduleID, &restore.StackID, &restore.Mode,
		&restore.TargetDatabaseName, &restore.Status, &restore.ExpectedChecksumSHA256, &restore.ActualChecksumSHA256,
		&restore.Output, &restore.ErrorMessage, &restore.RequestedBy, &restore.StartedAt, &restore.FinishedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return BackupSchedule{}, BackupRun{}, RestoreRun{}, false, nil
	}
	if err != nil {
		return BackupSchedule{}, BackupRun{}, RestoreRun{}, false, err
	}
	if err := appendOutboxEventTx(ctx, tx, "backup."+restore.Mode+".started", "resource_restore_run", strconv.FormatInt(restore.ID, 10), map[string]any{
		"stackId": restore.StackID, "scheduleId": restore.ScheduleID, "backupRunId": restore.BackupRunID,
		"restoreRunId": restore.ID, "mode": restore.Mode, "targetDatabaseName": restore.TargetDatabaseName,
	}); err != nil {
		return BackupSchedule{}, BackupRun{}, RestoreRun{}, false, err
	}
	if err := tx.Commit(ctx); err != nil {
		return BackupSchedule{}, BackupRun{}, RestoreRun{}, false, err
	}
	return schedule, source, restore, true, nil
}

func (r *Repository) FinishRestoreRun(ctx context.Context, restore RestoreRun, status, actualChecksum, output, errorMessage string) error {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if _, err := tx.Exec(ctx, `
UPDATE resource_restore_runs SET status=$2,actual_checksum_sha256=$3,output=$4,error_message=$5,finished_at=NOW()
WHERE id=$1 AND status='running'`, restore.ID, status, actualChecksum, output, errorMessage); err != nil {
		return err
	}
	if err := appendOutboxEventTx(ctx, tx, "backup."+restore.Mode+"."+status, "resource_restore_run", strconv.FormatInt(restore.ID, 10), map[string]any{
		"stackId": restore.StackID, "scheduleId": restore.ScheduleID, "backupRunId": restore.BackupRunID,
		"restoreRunId": restore.ID, "mode": restore.Mode, "status": status,
		"targetDatabaseName": restore.TargetDatabaseName, "checksumSha256": actualChecksum,
	}); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func scanRestoreRun(row rowScanner, item *RestoreRun) error {
	return row.Scan(&item.ID, &item.BackupRunID, &item.ScheduleID, &item.StackID, &item.Mode,
		&item.TargetDatabaseName, &item.Status, &item.ExpectedChecksumSHA256, &item.ActualChecksumSHA256,
		&item.Output, &item.ErrorMessage, &item.RequestedBy, &item.StartedAt, &item.FinishedAt)
}

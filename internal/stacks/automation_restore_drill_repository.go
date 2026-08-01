package stacks

import (
	"context"
	"errors"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

func (r *Repository) RestoreDrillPolicies(ctx context.Context, stackID int64) ([]RestoreDrillPolicy, error) {
	rows, err := r.pool.Query(ctx, `
SELECT id,schedule_id,stack_id,interval_minutes,enabled,next_run_at::text,
       COALESCE(last_run_at::text,''),COALESCE(claimed_at::text,''),COALESCE(created_by,0),created_at::text,updated_at::text
FROM resource_restore_drill_policies WHERE stack_id=$1 ORDER BY id`, stackID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := make([]RestoreDrillPolicy, 0)
	for rows.Next() {
		var item RestoreDrillPolicy
		if err := scanRestoreDrillPolicy(rows, &item); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func (r *Repository) UpsertRestoreDrillPolicy(ctx context.Context, stackID, scheduleID int64, intervalMinutes int, enabled bool, actorID int64) (RestoreDrillPolicy, error) {
	var item RestoreDrillPolicy
	err := r.pool.QueryRow(ctx, `
INSERT INTO resource_restore_drill_policies(schedule_id,stack_id,interval_minutes,enabled,next_run_at,created_by)
SELECT schedules.id,schedules.stack_id,$3,$4,NOW()+($3*INTERVAL '1 minute'),NULLIF($5,0)
FROM resource_backup_schedules schedules WHERE schedules.id=$2 AND schedules.stack_id=$1
ON CONFLICT(schedule_id) DO UPDATE SET
  interval_minutes=EXCLUDED.interval_minutes,enabled=EXCLUDED.enabled,
  next_run_at=CASE
    WHEN resource_restore_drill_policies.enabled=FALSE AND EXCLUDED.enabled=TRUE THEN NOW()
    ELSE LEAST(resource_restore_drill_policies.next_run_at,NOW()+(EXCLUDED.interval_minutes*INTERVAL '1 minute'))
  END,
  claimed_at=NULL,updated_at=NOW()
RETURNING id,schedule_id,stack_id,interval_minutes,enabled,next_run_at::text,
          COALESCE(last_run_at::text,''),COALESCE(claimed_at::text,''),COALESCE(created_by,0),created_at::text,updated_at::text`,
		stackID, scheduleID, intervalMinutes, enabled, actorID).Scan(
		&item.ID, &item.ScheduleID, &item.StackID, &item.IntervalMinutes, &item.Enabled,
		&item.NextRunAt, &item.LastRunAt, &item.ClaimedAt, &item.CreatedBy, &item.CreatedAt, &item.UpdatedAt,
	)
	return item, err
}

// ClaimDueRestoreDrill advances one due policy and, when a usable backup exists,
// queues a drill restore. A skipped policy still counts as processed so the
// worker does not spin on the same due row.
func (r *Repository) ClaimDueRestoreDrill(ctx context.Context) (bool, error) {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return false, err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	var policy RestoreDrillPolicy
	err = tx.QueryRow(ctx, `
SELECT policies.id,policies.schedule_id,policies.stack_id,policies.interval_minutes,policies.enabled,policies.next_run_at::text,
       COALESCE(policies.last_run_at::text,''),COALESCE(policies.claimed_at::text,''),COALESCE(policies.created_by,0),
       policies.created_at::text,policies.updated_at::text
FROM resource_restore_drill_policies policies
JOIN resource_backup_schedules schedules ON schedules.id=policies.schedule_id
WHERE policies.enabled=TRUE AND policies.next_run_at<=NOW()
  AND (policies.claimed_at IS NULL OR policies.claimed_at<NOW()-INTERVAL '30 minutes')
ORDER BY policies.next_run_at,policies.id FOR UPDATE OF policies,schedules SKIP LOCKED LIMIT 1`).Scan(
		&policy.ID, &policy.ScheduleID, &policy.StackID, &policy.IntervalMinutes, &policy.Enabled,
		&policy.NextRunAt, &policy.LastRunAt, &policy.ClaimedAt, &policy.CreatedBy, &policy.CreatedAt, &policy.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	if _, err := tx.Exec(ctx, `
UPDATE resource_restore_drill_policies
SET claimed_at=NOW(),last_run_at=NOW(),next_run_at=NOW()+(interval_minutes*INTERVAL '1 minute'),updated_at=NOW()
WHERE id=$1`, policy.ID); err != nil {
		return false, err
	}
	var backupRunID, sizeBytes int64
	var checksum string
	err = tx.QueryRow(ctx, `
SELECT id,size_bytes,checksum_sha256 FROM resource_backup_runs
WHERE schedule_id=$1 AND stack_id=$2 AND status='succeeded'
ORDER BY started_at DESC,id DESC LIMIT 1`, policy.ScheduleID, policy.StackID).Scan(&backupRunID, &sizeBytes, &checksum)
	if errors.Is(err, pgx.ErrNoRows) {
		return r.finishSkippedRestoreDrill(ctx, tx, policy, "no_successful_backup")
	}
	if err != nil {
		return false, err
	}
	checksum = strings.ToLower(strings.TrimSpace(checksum))
	if sizeBytes <= 0 || len(checksum) != 64 || checksum == strings.Repeat("0", 64) {
		return r.finishSkippedRestoreDrill(ctx, tx, policy, "invalid_backup_artifact")
	}
	var active bool
	if err := tx.QueryRow(ctx, `
SELECT EXISTS(SELECT 1 FROM resource_restore_runs
WHERE schedule_id=$1 AND status IN ('queued','running'))`, policy.ScheduleID).Scan(&active); err != nil {
		return false, err
	}
	if active {
		return r.finishSkippedRestoreDrill(ctx, tx, policy, "restore_already_active")
	}
	targetDatabaseName := drillTargetDatabaseName(policy.ScheduleID, time.Now())
	var restore RestoreRun
	err = tx.QueryRow(ctx, `
INSERT INTO resource_restore_runs(
  backup_run_id,schedule_id,stack_id,mode,target_database_name,expected_checksum_sha256,requested_by)
VALUES($1,$2,$3,'drill',$4,$5,NULLIF($6,0))
RETURNING id,backup_run_id,schedule_id,stack_id,mode,target_database_name,status,
          expected_checksum_sha256,actual_checksum_sha256,output,error_message,COALESCE(requested_by,0),
          started_at::text,COALESCE(finished_at::text,'')`,
		backupRunID, policy.ScheduleID, policy.StackID, targetDatabaseName, checksum, policy.CreatedBy,
	).Scan(&restore.ID, &restore.BackupRunID, &restore.ScheduleID, &restore.StackID, &restore.Mode,
		&restore.TargetDatabaseName, &restore.Status, &restore.ExpectedChecksumSHA256, &restore.ActualChecksumSHA256,
		&restore.Output, &restore.ErrorMessage, &restore.RequestedBy, &restore.StartedAt, &restore.FinishedAt)
	if err != nil {
		return false, err
	}
	if _, err := tx.Exec(ctx, `UPDATE resource_restore_drill_policies SET claimed_at=NULL WHERE id=$1`, policy.ID); err != nil {
		return false, err
	}
	if err := appendOutboxEventTx(ctx, tx, "backup.drill.queued", "resource_restore_run", strconv.FormatInt(restore.ID, 10), map[string]any{
		"stackId": policy.StackID, "scheduleId": policy.ScheduleID, "backupRunId": backupRunID,
		"restoreRunId": restore.ID, "mode": "drill", "targetDatabaseName": targetDatabaseName,
		"scheduled": true, "policyId": policy.ID,
	}); err != nil {
		return false, err
	}
	if err := tx.Commit(ctx); err != nil {
		return false, err
	}
	return true, nil
}

func (r *Repository) finishSkippedRestoreDrill(ctx context.Context, tx pgx.Tx, policy RestoreDrillPolicy, reason string) (bool, error) {
	if _, err := tx.Exec(ctx, `UPDATE resource_restore_drill_policies SET claimed_at=NULL WHERE id=$1`, policy.ID); err != nil {
		return false, err
	}
	if err := appendOutboxEventTx(ctx, tx, "backup.drill.skipped", "resource_restore_drill_policy", strconv.FormatInt(policy.ID, 10), map[string]any{
		"stackId": policy.StackID, "scheduleId": policy.ScheduleID, "policyId": policy.ID, "reason": reason,
	}); err != nil {
		return false, err
	}
	if err := tx.Commit(ctx); err != nil {
		return false, err
	}
	return true, nil
}

func scanRestoreDrillPolicy(row rowScanner, item *RestoreDrillPolicy) error {
	return row.Scan(&item.ID, &item.ScheduleID, &item.StackID, &item.IntervalMinutes, &item.Enabled,
		&item.NextRunAt, &item.LastRunAt, &item.ClaimedAt, &item.CreatedBy, &item.CreatedAt, &item.UpdatedAt)
}

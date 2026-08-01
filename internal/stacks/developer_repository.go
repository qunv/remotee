package stacks

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
)

var errScheduledTaskActive = errors.New("scheduled task already has an active run")

func (r *Repository) CatalogPin(ctx context.Context, stackID int64) (CatalogPin, bool, error) {
	var item CatalogPin
	err := r.pool.QueryRow(ctx, `SELECT catalog_slug,catalog_version FROM docker_stacks WHERE id=$1 AND catalog_slug<>''`, stackID).Scan(&item.Slug, &item.Version)
	if errors.Is(err, pgx.ErrNoRows) {
		return CatalogPin{}, false, nil
	}
	return item, err == nil, err
}

func (r *Repository) SetCatalogPin(ctx context.Context, stackID int64, slug, version string) error {
	result, err := r.pool.Exec(ctx, `UPDATE docker_stacks SET catalog_slug=$2,catalog_version=$3,updated_at=NOW() WHERE id=$1`, stackID, slug, version)
	if err != nil {
		return err
	}
	if result.RowsAffected() != 1 {
		return pgx.ErrNoRows
	}
	return nil
}

func (r *Repository) UpsertScheduledTask(ctx context.Context, item ScheduledTask, actorID int64, next time.Time) (ScheduledTask, error) {
	command, err := json.Marshal(item.Command)
	if err != nil {
		return ScheduledTask{}, err
	}
	if item.ID == 0 {
		err = r.pool.QueryRow(ctx, `
INSERT INTO scheduled_container_tasks(stack_id,name,service_name,command_json,cron_expression,timezone,timeout_seconds,enabled,next_run_at,created_by)
VALUES($1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9,$10)
RETURNING id,stack_id,name,service_name,command_json::text,cron_expression,timezone,timeout_seconds,enabled,next_run_at::text,created_at::text,updated_at::text`,
			item.StackID, item.Name, item.ServiceName, string(command), item.CronExpression, item.Timezone,
			item.TimeoutSeconds, item.Enabled, next, actorID).Scan(&item.ID, &item.StackID, &item.Name,
			&item.ServiceName, newJSONStrings(&item.Command), &item.CronExpression, &item.Timezone,
			&item.TimeoutSeconds, &item.Enabled, &item.NextRunAt, &item.CreatedAt, &item.UpdatedAt)
		return item, err
	}
	err = r.pool.QueryRow(ctx, `
UPDATE scheduled_container_tasks SET name=$3,service_name=$4,command_json=$5::jsonb,cron_expression=$6,
 timezone=$7,timeout_seconds=$8,enabled=$9,next_run_at=$10,claimed_at=NULL,updated_at=NOW()
WHERE id=$1 AND stack_id=$2 AND NOT EXISTS (
 SELECT 1 FROM scheduled_container_task_runs runs WHERE runs.task_id=$1 AND runs.status IN ('queued','running')
)
RETURNING id,stack_id,name,service_name,command_json::text,cron_expression,timezone,timeout_seconds,enabled,next_run_at::text,created_at::text,updated_at::text`,
		item.ID, item.StackID, item.Name, item.ServiceName, string(command), item.CronExpression, item.Timezone,
		item.TimeoutSeconds, item.Enabled, next).Scan(&item.ID, &item.StackID, &item.Name,
		&item.ServiceName, newJSONStrings(&item.Command), &item.CronExpression, &item.Timezone,
		&item.TimeoutSeconds, &item.Enabled, &item.NextRunAt, &item.CreatedAt, &item.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		active, exists, checkErr := r.scheduledTaskState(ctx, item.StackID, item.ID)
		if checkErr != nil {
			return ScheduledTask{}, checkErr
		}
		if active {
			return ScheduledTask{}, errScheduledTaskActive
		}
		if !exists {
			return ScheduledTask{}, pgx.ErrNoRows
		}
	}
	return item, err
}

func (r *Repository) ScheduledTasks(ctx context.Context, stackID int64) ([]ScheduledTask, error) {
	rows, err := r.pool.Query(ctx, `
SELECT tasks.id,tasks.stack_id,stacks.stack_key,tasks.name,tasks.service_name,tasks.command_json::text,
 tasks.cron_expression,tasks.timezone,tasks.timeout_seconds,tasks.enabled,tasks.next_run_at::text,
 tasks.created_at::text,tasks.updated_at::text
FROM scheduled_container_tasks tasks JOIN docker_stacks stacks ON stacks.id=tasks.stack_id
WHERE tasks.stack_id=$1 ORDER BY tasks.created_at DESC,tasks.id DESC`, stackID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := make([]ScheduledTask, 0)
	for rows.Next() {
		var item ScheduledTask
		if err := rows.Scan(&item.ID, &item.StackID, &item.StackKey, &item.Name, &item.ServiceName, newJSONStrings(&item.Command),
			&item.CronExpression, &item.Timezone, &item.TimeoutSeconds, &item.Enabled, &item.NextRunAt, &item.CreatedAt, &item.UpdatedAt); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func (r *Repository) ScheduledTask(ctx context.Context, stackID, id int64) (ScheduledTask, bool, error) {
	var item ScheduledTask
	err := r.pool.QueryRow(ctx, `
SELECT tasks.id,tasks.stack_id,stacks.stack_key,tasks.name,tasks.service_name,tasks.command_json::text,
 tasks.cron_expression,tasks.timezone,tasks.timeout_seconds,tasks.enabled,tasks.next_run_at::text,
 tasks.created_at::text,tasks.updated_at::text
FROM scheduled_container_tasks tasks JOIN docker_stacks stacks ON stacks.id=tasks.stack_id
WHERE tasks.stack_id=$1 AND tasks.id=$2`, stackID, id).Scan(
		&item.ID, &item.StackID, &item.StackKey, &item.Name, &item.ServiceName, newJSONStrings(&item.Command),
		&item.CronExpression, &item.Timezone, &item.TimeoutSeconds, &item.Enabled,
		&item.NextRunAt, &item.CreatedAt, &item.UpdatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return ScheduledTask{}, false, nil
	}
	return item, err == nil, err
}

func (r *Repository) RescheduleScheduledTask(ctx context.Context, taskID int64, next time.Time) error {
	_, err := r.pool.Exec(ctx, `UPDATE scheduled_container_tasks SET claimed_at=NULL,next_run_at=$2,updated_at=NOW() WHERE id=$1`, taskID, next)
	return err
}

func (r *Repository) DeleteScheduledTask(ctx context.Context, stackID, id int64) (bool, error) {
	result, err := r.pool.Exec(ctx, `
DELETE FROM scheduled_container_tasks tasks
WHERE tasks.id=$1 AND tasks.stack_id=$2 AND NOT EXISTS (
 SELECT 1 FROM scheduled_container_task_runs runs WHERE runs.task_id=tasks.id AND runs.status IN ('queued','running')
)`, id, stackID)
	if err != nil || result.RowsAffected() == 1 {
		return result.RowsAffected() == 1, err
	}
	active, _, err := r.scheduledTaskState(ctx, stackID, id)
	if err != nil {
		return false, err
	}
	if active {
		return false, errScheduledTaskActive
	}
	return false, nil
}

func (r *Repository) TriggerScheduledTask(ctx context.Context, stackID, taskID int64) (ScheduledTaskRun, error) {
	var run ScheduledTaskRun
	err := r.pool.QueryRow(ctx, `
INSERT INTO scheduled_container_task_runs(task_id,stack_id,status)
SELECT id,stack_id,'queued' FROM scheduled_container_tasks WHERE id=$1 AND stack_id=$2
ON CONFLICT DO NOTHING
RETURNING id,task_id,stack_id,status,container_id,COALESCE(exit_code,-1),output,error_message,
 started_at::text,COALESCE(claimed_at::text,''),COALESCE(cancel_requested_at::text,''),COALESCE(finished_at::text,'')`, taskID, stackID).Scan(
		&run.ID, &run.TaskID, &run.StackID, &run.Status, &run.ContainerID, &run.ExitCode, &run.Output, &run.ErrorMessage,
		&run.StartedAt, &run.ClaimedAt, &run.CancelRequested, &run.FinishedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		active, exists, checkErr := r.scheduledTaskState(ctx, stackID, taskID)
		if checkErr != nil {
			return ScheduledTaskRun{}, checkErr
		}
		if active {
			return ScheduledTaskRun{}, errScheduledTaskActive
		}
		if !exists {
			return ScheduledTaskRun{}, pgx.ErrNoRows
		}
	}
	return run, err
}

func (r *Repository) scheduledTaskState(ctx context.Context, stackID, taskID int64) (active, exists bool, err error) {
	err = r.pool.QueryRow(ctx, `
SELECT EXISTS(SELECT 1 FROM scheduled_container_tasks WHERE id=$1 AND stack_id=$2),
       EXISTS(SELECT 1 FROM scheduled_container_task_runs WHERE task_id=$1 AND stack_id=$2 AND status IN ('queued','running'))`,
		taskID, stackID).Scan(&exists, &active)
	return active, exists, err
}

func (r *Repository) ScheduleDueTask(ctx context.Context) (bool, error) {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return false, err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	var taskID, stackID int64
	err = tx.QueryRow(ctx, `
WITH selected AS (
 SELECT id FROM scheduled_container_tasks WHERE enabled=TRUE AND next_run_at<=NOW() AND (claimed_at IS NULL OR claimed_at<NOW()-INTERVAL '10 minutes')
 ORDER BY next_run_at,id FOR UPDATE SKIP LOCKED LIMIT 1)
UPDATE scheduled_container_tasks tasks SET claimed_at=NOW()
FROM selected WHERE tasks.id=selected.id RETURNING tasks.id,tasks.stack_id`).Scan(&taskID, &stackID)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	result, err := tx.Exec(ctx, `INSERT INTO scheduled_container_task_runs(task_id,stack_id,status) VALUES($1,$2,'queued') ON CONFLICT DO NOTHING`, taskID, stackID)
	if err != nil {
		return false, err
	}
	if err = tx.Commit(ctx); err != nil {
		return false, err
	}
	return result.RowsAffected() == 1, nil
}

func (r *Repository) ClaimScheduledTaskRun(ctx context.Context) (ScheduledTask, ScheduledTaskRun, bool, error) {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return ScheduledTask{}, ScheduledTaskRun{}, false, err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	var task ScheduledTask
	var run ScheduledTaskRun
	err = tx.QueryRow(ctx, `
WITH selected AS (SELECT id FROM scheduled_container_task_runs WHERE status='queued' ORDER BY started_at,id FOR UPDATE SKIP LOCKED LIMIT 1)
UPDATE scheduled_container_task_runs runs SET status='running',claimed_at=NOW()
FROM selected,scheduled_container_tasks tasks,docker_stacks stacks
WHERE runs.id=selected.id AND tasks.id=runs.task_id AND stacks.id=runs.stack_id
RETURNING tasks.id,tasks.stack_id,stacks.stack_key,tasks.name,tasks.service_name,tasks.command_json::text,tasks.cron_expression,
 tasks.timezone,tasks.timeout_seconds,tasks.enabled,tasks.next_run_at::text,tasks.created_at::text,tasks.updated_at::text,
 runs.id,runs.task_id,runs.stack_id,runs.status,runs.container_id,COALESCE(runs.exit_code,-1),runs.output,runs.error_message,
 runs.started_at::text,COALESCE(runs.claimed_at::text,''),COALESCE(runs.cancel_requested_at::text,''),COALESCE(runs.finished_at::text,'')`).Scan(
		&task.ID, &task.StackID, &task.StackKey, &task.Name, &task.ServiceName, newJSONStrings(&task.Command), &task.CronExpression, &task.Timezone,
		&task.TimeoutSeconds, &task.Enabled, &task.NextRunAt, &task.CreatedAt, &task.UpdatedAt,
		&run.ID, &run.TaskID, &run.StackID, &run.Status, &run.ContainerID, &run.ExitCode, &run.Output, &run.ErrorMessage,
		&run.StartedAt, &run.ClaimedAt, &run.CancelRequested, &run.FinishedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return ScheduledTask{}, ScheduledTaskRun{}, false, nil
	}
	if err != nil {
		return ScheduledTask{}, ScheduledTaskRun{}, false, err
	}
	if err := tx.Commit(ctx); err != nil {
		return ScheduledTask{}, ScheduledTaskRun{}, false, err
	}
	return task, run, true, nil
}

func (r *Repository) FinishScheduledTaskRun(ctx context.Context, task ScheduledTask, run ScheduledTaskRun, status, containerID string, exitCode int, output, errorMessage string, next time.Time) error {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if _, err = tx.Exec(ctx, `UPDATE scheduled_container_task_runs SET status=$2,container_id=$3,exit_code=$4,output=$5,error_message=$6,finished_at=NOW() WHERE id=$1 AND status='running'`, run.ID, status, containerID, exitCode, output, errorMessage); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `UPDATE scheduled_container_tasks SET claimed_at=NULL,next_run_at=$2,updated_at=NOW() WHERE id=$1`, task.ID, next); err != nil {
		return err
	}
	if err = appendOutboxEventTx(ctx, tx, "scheduled_task."+status, "scheduled_container_task_run", strconv.FormatInt(run.ID, 10), map[string]any{"stackId": task.StackID, "taskId": task.ID, "runId": run.ID, "status": status}); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (r *Repository) RequestScheduledTaskCancel(ctx context.Context, stackID, runID int64) (ScheduledTaskRun, string, error) {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return ScheduledTaskRun{}, "", err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	var run ScheduledTaskRun
	err = tx.QueryRow(ctx, `SELECT id,task_id,stack_id,status,container_id,COALESCE(exit_code,-1),output,error_message,started_at::text,COALESCE(claimed_at::text,''),COALESCE(cancel_requested_at::text,''),COALESCE(finished_at::text,'') FROM scheduled_container_task_runs WHERE id=$1 AND stack_id=$2 FOR UPDATE`, runID, stackID).Scan(&run.ID, &run.TaskID, &run.StackID, &run.Status, &run.ContainerID, &run.ExitCode, &run.Output, &run.ErrorMessage, &run.StartedAt, &run.ClaimedAt, &run.CancelRequested, &run.FinishedAt)
	if err != nil {
		return ScheduledTaskRun{}, "", err
	}
	mode := "terminal"
	switch run.Status {
	case "queued":
		err = tx.QueryRow(ctx, `UPDATE scheduled_container_task_runs SET status='cancelled',cancel_requested_at=NOW(),finished_at=NOW(),error_message='Task cancelled before execution.' WHERE id=$1 RETURNING id,task_id,stack_id,status,container_id,COALESCE(exit_code,-1),output,error_message,started_at::text,COALESCE(claimed_at::text,''),COALESCE(cancel_requested_at::text,''),COALESCE(finished_at::text,'')`, runID).Scan(&run.ID, &run.TaskID, &run.StackID, &run.Status, &run.ContainerID, &run.ExitCode, &run.Output, &run.ErrorMessage, &run.StartedAt, &run.ClaimedAt, &run.CancelRequested, &run.FinishedAt)
		if err != nil {
			return ScheduledTaskRun{}, "", err
		}
		if err = appendOutboxEventTx(ctx, tx, "scheduled_task.cancelled", "scheduled_container_task_run", strconv.FormatInt(run.ID, 10), map[string]any{
			"stackId": run.StackID, "taskId": run.TaskID, "runId": run.ID, "status": "cancelled",
		}); err != nil {
			return ScheduledTaskRun{}, "", err
		}
		mode = "cancelled"
	case "running":
		err = tx.QueryRow(ctx, `UPDATE scheduled_container_task_runs SET cancel_requested_at=COALESCE(cancel_requested_at,NOW()) WHERE id=$1 RETURNING id,task_id,stack_id,status,container_id,COALESCE(exit_code,-1),output,error_message,started_at::text,COALESCE(claimed_at::text,''),COALESCE(cancel_requested_at::text,''),COALESCE(finished_at::text,'')`, runID).Scan(&run.ID, &run.TaskID, &run.StackID, &run.Status, &run.ContainerID, &run.ExitCode, &run.Output, &run.ErrorMessage, &run.StartedAt, &run.ClaimedAt, &run.CancelRequested, &run.FinishedAt)
		if err != nil {
			return ScheduledTaskRun{}, "", err
		}
		mode = "requested"
	}
	if err = tx.Commit(ctx); err != nil {
		return ScheduledTaskRun{}, "", err
	}
	return run, mode, nil
}

func (r *Repository) ScheduledTaskCancelRequested(ctx context.Context, runID int64) (bool, error) {
	var requested bool
	err := r.pool.QueryRow(ctx, `SELECT cancel_requested_at IS NOT NULL FROM scheduled_container_task_runs WHERE id=$1`, runID).Scan(&requested)
	return requested, err
}

func (r *Repository) ScheduledTaskRuns(ctx context.Context, stackID int64, limit int) ([]ScheduledTaskRun, error) {
	rows, err := r.pool.Query(ctx, `SELECT id,task_id,stack_id,status,container_id,COALESCE(exit_code,-1),output,error_message,started_at::text,COALESCE(claimed_at::text,''),COALESCE(cancel_requested_at::text,''),COALESCE(finished_at::text,'') FROM scheduled_container_task_runs WHERE stack_id=$1 ORDER BY started_at DESC,id DESC LIMIT $2`, stackID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := make([]ScheduledTaskRun, 0)
	for rows.Next() {
		var item ScheduledTaskRun
		if err := rows.Scan(&item.ID, &item.TaskID, &item.StackID, &item.Status, &item.ContainerID, &item.ExitCode, &item.Output, &item.ErrorMessage, &item.StartedAt, &item.ClaimedAt, &item.CancelRequested, &item.FinishedAt); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func (r *Repository) ReconcileDeveloperJobs(ctx context.Context) error {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if _, err = tx.Exec(ctx, `UPDATE scheduled_container_task_runs SET status='failed',finished_at=NOW(),error_message='Remotee restarted before the task completed.' WHERE status='running'`); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `
UPDATE scheduled_container_tasks tasks SET claimed_at=NULL,next_run_at=LEAST(next_run_at,NOW())
WHERE claimed_at IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM scheduled_container_task_runs runs
  WHERE runs.task_id=tasks.id AND runs.status IN ('queued','running')
)`); err != nil {
		return err
	}
	if _, err = tx.Exec(ctx, `UPDATE source_build_runs SET status='failed',finished_at=NOW(),error_message='Remotee restarted before the build completed.' WHERE status='running'`); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (r *Repository) EnqueueSourceBuild(ctx context.Context, stackID, actorID int64, revision, idempotencyKey string) (SourceBuildRun, bool, error) {
	item, err := scanSourceBuild(r.pool.QueryRow(ctx, `
INSERT INTO source_build_runs(stack_id,source_revision,idempotency_key,status,actor_id)
VALUES($1,$2,$3,'queued',$4)
ON CONFLICT(stack_id,idempotency_key) WHERE idempotency_key<>'' DO NOTHING
RETURNING id,stack_id,source_revision,status,image_reference,image_digest,COALESCE(actor_id,0),output,error_message,
 started_at::text,COALESCE(claimed_at::text,''),COALESCE(finished_at::text,'')`, stackID, revision, idempotencyKey, actorID))
	if errors.Is(err, pgx.ErrNoRows) && idempotencyKey != "" {
		item, err = scanSourceBuild(r.pool.QueryRow(ctx, `
SELECT id,stack_id,source_revision,status,image_reference,image_digest,COALESCE(actor_id,0),output,error_message,
 started_at::text,COALESCE(claimed_at::text,''),COALESCE(finished_at::text,'')
FROM source_build_runs WHERE stack_id=$1 AND idempotency_key=$2`, stackID, idempotencyKey))
		return item, false, err
	}
	return item, err == nil, err
}

func (r *Repository) EnqueueGitSourceBuild(ctx context.Context, source GitSource, provenance DeploymentProvenance) (SourceBuildRun, bool, error) {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return SourceBuildRun{}, false, err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	idempotencyKey := "git:" + provenance.Revision
	item, created, err := enqueueSourceBuildWith(ctx, tx, source.StackID, source.CreatedBy, provenance.Revision, idempotencyKey)
	if err != nil {
		return SourceBuildRun{}, false, err
	}
	if _, err = tx.Exec(ctx, `
UPDATE docker_stack_sources SET last_revision=$2,last_author=$3,last_message=$4,last_received_at=NOW(),updated_at=NOW()
WHERE stack_id=$1`, source.StackID, provenance.Revision, provenance.Author, provenance.Message); err != nil {
		return SourceBuildRun{}, false, err
	}
	if created {
		if err = appendOutboxEventTx(ctx, tx, "source_build.queued", "source_build_run", strconv.FormatInt(item.ID, 10), map[string]any{
			"stackId": source.StackID, "buildRunId": item.ID, "revision": provenance.Revision,
			"author": provenance.Author, "message": provenance.Message,
		}); err != nil {
			return SourceBuildRun{}, false, err
		}
	}
	if err = tx.Commit(ctx); err != nil {
		return SourceBuildRun{}, false, err
	}
	return item, created, nil
}

func enqueueSourceBuildWith(ctx context.Context, query interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}, stackID, actorID int64, revision, idempotencyKey string) (SourceBuildRun, bool, error) {
	item, err := scanSourceBuild(query.QueryRow(ctx, `
INSERT INTO source_build_runs(stack_id,source_revision,idempotency_key,status,actor_id)
VALUES($1,$2,$3,'queued',$4)
ON CONFLICT(stack_id,idempotency_key) WHERE idempotency_key<>'' DO NOTHING
RETURNING id,stack_id,source_revision,status,image_reference,image_digest,COALESCE(actor_id,0),output,error_message,
 started_at::text,COALESCE(claimed_at::text,''),COALESCE(finished_at::text,'')`, stackID, revision, idempotencyKey, actorID))
	if errors.Is(err, pgx.ErrNoRows) && idempotencyKey != "" {
		item, err = scanSourceBuild(query.QueryRow(ctx, `
SELECT id,stack_id,source_revision,status,image_reference,image_digest,COALESCE(actor_id,0),output,error_message,
 started_at::text,COALESCE(claimed_at::text,''),COALESCE(finished_at::text,'')
FROM source_build_runs WHERE stack_id=$1 AND idempotency_key=$2`, stackID, idempotencyKey))
		return item, false, err
	}
	return item, err == nil, err
}

func scanSourceBuild(row pgx.Row) (SourceBuildRun, error) {
	var item SourceBuildRun
	err := row.Scan(&item.ID, &item.StackID, &item.Revision, &item.Status, &item.ImageReference, &item.ImageDigest,
		&item.ActorID, &item.Output, &item.ErrorMessage, &item.StartedAt, &item.ClaimedAt, &item.FinishedAt)
	return item, err
}

func (r *Repository) ClaimSourceBuild(ctx context.Context) (GitSource, SourceBuildRun, bool, error) {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return GitSource{}, SourceBuildRun{}, false, err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	var source GitSource
	var run SourceBuildRun
	err = tx.QueryRow(ctx, `
WITH selected AS(SELECT id FROM source_build_runs WHERE status='queued' ORDER BY started_at,id FOR UPDATE SKIP LOCKED LIMIT 1)
UPDATE source_build_runs runs SET status='running',claimed_at=NOW()
FROM selected,docker_stack_sources sources WHERE runs.id=selected.id AND sources.stack_id=runs.stack_id
RETURNING sources.stack_id,COALESCE(sources.git_profile_id,0),COALESCE(sources.registry_profile_id,0),
 sources.repository_url,sources.branch,sources.compose_path,sources.enabled,COALESCE(sources.created_by,0),sources.webhook_secret_cipher,
 sources.last_revision,sources.last_author,sources.last_message,COALESCE(sources.last_received_at::text,''),sources.created_at::text,sources.updated_at::text,
 sources.build_enabled,sources.dockerfile_path,sources.build_context,sources.build_service,sources.image_repository,
 sources.registry_username,sources.registry_password_cipher,
 runs.id,runs.stack_id,runs.source_revision,runs.status,runs.image_reference,runs.image_digest,COALESCE(runs.actor_id,0),runs.output,runs.error_message,runs.started_at::text,COALESCE(runs.claimed_at::text,''),COALESCE(runs.finished_at::text,'')`).Scan(
		&source.StackID, &source.GitProfileID, &source.RegistryProfileID, &source.RepositoryURL, &source.Branch,
		&source.ComposePath, &source.Enabled, &source.CreatedBy, &source.WebhookSecretCipher, &source.LastRevision,
		&source.LastAuthor, &source.LastMessage, &source.LastReceivedAt, &source.CreatedAt, &source.UpdatedAt,
		&source.BuildEnabled, &source.DockerfilePath, &source.BuildContext, &source.BuildService, &source.ImageRepository,
		&source.RegistryUsername, &source.RegistryPasswordCipher,
		&run.ID, &run.StackID, &run.Revision, &run.Status, &run.ImageReference, &run.ImageDigest, &run.ActorID, &run.Output, &run.ErrorMessage, &run.StartedAt, &run.ClaimedAt, &run.FinishedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return GitSource{}, SourceBuildRun{}, false, nil
	}
	if err != nil {
		return GitSource{}, SourceBuildRun{}, false, err
	}
	if err = tx.Commit(ctx); err != nil {
		return GitSource{}, SourceBuildRun{}, false, err
	}
	return source, run, true, nil
}

func (r *Repository) FinishSourceBuild(ctx context.Context, run SourceBuildRun, status, imageRef, digest, output, errorMessage string) error {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if _, err = tx.Exec(ctx, `UPDATE source_build_runs SET status=$2,image_reference=$3,image_digest=$4,output=$5,error_message=$6,finished_at=NOW() WHERE id=$1 AND status='running'`, run.ID, status, imageRef, digest, output, errorMessage); err != nil {
		return err
	}
	if err = appendOutboxEventTx(ctx, tx, "source_build."+status, "source_build_run", strconv.FormatInt(run.ID, 10), map[string]any{
		"stackId": run.StackID, "buildRunId": run.ID, "status": status,
		"revision": run.Revision, "imageReference": imageRef, "imageDigest": digest,
	}); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (r *Repository) SourceBuildRuns(ctx context.Context, stackID int64, limit int) ([]SourceBuildRun, error) {
	rows, err := r.pool.Query(ctx, `SELECT id,stack_id,source_revision,status,image_reference,image_digest,COALESCE(actor_id,0),output,error_message,started_at::text,COALESCE(claimed_at::text,''),COALESCE(finished_at::text,'') FROM source_build_runs WHERE stack_id=$1 ORDER BY started_at DESC,id DESC LIMIT $2`, stackID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := make([]SourceBuildRun, 0)
	for rows.Next() {
		var item SourceBuildRun
		if err := rows.Scan(&item.ID, &item.StackID, &item.Revision, &item.Status, &item.ImageReference, &item.ImageDigest, &item.ActorID, &item.Output, &item.ErrorMessage, &item.StartedAt, &item.ClaimedAt, &item.FinishedAt); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func (r *Repository) UpsertStackRoute(ctx context.Context, item StackRoute, actorID int64) (StackRoute, error) {
	if item.ID == 0 {
		err := r.pool.QueryRow(ctx, `
INSERT INTO stack_routes(stack_id,domain,service_name,target_port,tls_mode,enabled,created_by)
VALUES($1,$2,$3,$4,$5,$6,$7)
RETURNING id,stack_id,domain,service_name,target_port,tls_mode,enabled,status,certificate_status,last_error,created_at::text,updated_at::text`,
			item.StackID, item.Domain, item.ServiceName, item.TargetPort, item.TLSMode, item.Enabled, actorID).Scan(
			&item.ID, &item.StackID, &item.Domain, &item.ServiceName, &item.TargetPort, &item.TLSMode,
			&item.Enabled, &item.Status, &item.CertificateStatus, &item.LastError, &item.CreatedAt, &item.UpdatedAt)
		return item, err
	}
	err := r.pool.QueryRow(ctx, `
UPDATE stack_routes SET domain=$3,service_name=$4,target_port=$5,tls_mode=$6,enabled=$7,status='draft',updated_at=NOW()
WHERE id=$1 AND stack_id=$2
RETURNING id,stack_id,domain,service_name,target_port,tls_mode,enabled,status,certificate_status,last_error,created_at::text,updated_at::text`,
		item.ID, item.StackID, item.Domain, item.ServiceName, item.TargetPort, item.TLSMode, item.Enabled).Scan(
		&item.ID, &item.StackID, &item.Domain, &item.ServiceName, &item.TargetPort, &item.TLSMode,
		&item.Enabled, &item.Status, &item.CertificateStatus, &item.LastError, &item.CreatedAt, &item.UpdatedAt)
	return item, err
}

func (r *Repository) StackRoutes(ctx context.Context, stackID int64) ([]StackRoute, error) {
	rows, err := r.pool.Query(ctx, `
SELECT routes.id,routes.stack_id,stacks.stack_key,routes.domain,routes.service_name,routes.target_port,
 routes.tls_mode,routes.enabled,routes.status,routes.certificate_status,routes.last_error,
 routes.created_at::text,routes.updated_at::text
FROM stack_routes routes JOIN docker_stacks stacks ON stacks.id=routes.stack_id
WHERE ($1=0 OR routes.stack_id=$1) ORDER BY routes.domain`, stackID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := make([]StackRoute, 0)
	for rows.Next() {
		var item StackRoute
		if err := rows.Scan(&item.ID, &item.StackID, &item.StackKey, &item.Domain, &item.ServiceName,
			&item.TargetPort, &item.TLSMode, &item.Enabled, &item.Status, &item.CertificateStatus,
			&item.LastError, &item.CreatedAt, &item.UpdatedAt); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}
func (r *Repository) DeleteStackRoute(ctx context.Context, stackID, id int64) (bool, error) {
	result, err := r.pool.Exec(ctx, `DELETE FROM stack_routes WHERE id=$1 AND stack_id=$2`, id, stackID)
	return result.RowsAffected() == 1, err
}
func (r *Repository) EdgeProxyState(ctx context.Context) (EdgeProxyState, error) {
	var item EdgeProxyState
	err := r.pool.QueryRow(ctx, `SELECT http_port,https_port,config_revision,applied_revision,status,last_error,updated_at::text FROM stack_edge_proxy_state WHERE singleton=TRUE`).Scan(&item.HTTPPort, &item.HTTPSPort, &item.ConfigRevision, &item.AppliedRevision, &item.Status, &item.LastError, &item.UpdatedAt)
	return item, err
}
func (r *Repository) SaveEdgeProxyState(ctx context.Context, httpPort, httpsPort int, revision, status, lastError string) error {
	_, err := r.pool.Exec(ctx, `UPDATE stack_edge_proxy_state SET http_port=$1,https_port=$2,config_revision=$3,applied_revision=CASE WHEN $4='applied' THEN $3 ELSE applied_revision END,status=$4,last_error=$5,updated_at=NOW() WHERE singleton=TRUE`, httpPort, httpsPort, revision, status, lastError)
	return err
}
func (r *Repository) MarkRoutesApplied(ctx context.Context, success bool, errorMessage string) error {
	status := "applied"
	cert := "configured"
	if !success {
		status = "failed"
		cert = "error"
	}
	_, err := r.pool.Exec(ctx, `UPDATE stack_routes SET status=$1,certificate_status=CASE WHEN tls_mode='off' THEN 'not_requested' ELSE $2 END,last_error=$3,updated_at=NOW() WHERE enabled=TRUE`, status, cert, errorMessage)
	return err
}

type jsonStringsScanner struct{ destination *[]string }

func newJSONStrings(destination *[]string) *jsonStringsScanner {
	return &jsonStringsScanner{destination: destination}
}
func (s *jsonStringsScanner) Scan(source any) error {
	var data []byte
	switch value := source.(type) {
	case string:
		data = []byte(value)
	case []byte:
		data = value
	default:
		return fmt.Errorf("unsupported JSON string array source %T", source)
	}
	return json.Unmarshal(data, s.destination)
}

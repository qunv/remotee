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

type Deployment struct {
	ID              int64
	StackID         int64
	VersionID       int64
	VersionNumber   int
	ParentID        int64
	Attempt         int
	Action          string
	Status          string
	Output          string
	ErrorMessage    string
	IdempotencyKey  string
	RequestID       string
	SourceType      string
	SourceRevision  string
	SourceAuthor    string
	SourceMessage   string
	ActorName       string
	StartedAt       string
	ClaimedAt       string
	FinishedAt      string
	CancelRequested string
	DurationMS      int64
}

type OutboxEvent struct {
	ID            int64
	EventType     string
	AggregateType string
	AggregateID   string
	SchemaVersion int16
	Payload       map[string]any
	Attempts      int
	CreatedAt     string
}

func (r *Repository) EnqueueDeployment(ctx context.Context, stackID, versionID int64, action string, actorID int64, idempotencyKey, requestID string) (Deployment, bool, error) {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return Deployment{}, false, err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()

	item, created, err := enqueueDeploymentTx(ctx, tx, stackID, versionID, action, actorID, idempotencyKey, requestID, 0, 1)
	if err != nil {
		return Deployment{}, false, err
	}
	if created {
		if err := appendDeploymentEvent(ctx, tx, item, "deployment.queued", nil); err != nil {
			return Deployment{}, false, err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return Deployment{}, false, err
	}
	return item, created, nil
}

func enqueueDeploymentTx(ctx context.Context, tx pgx.Tx, stackID, versionID int64, action string, actorID int64, idempotencyKey, requestID string, parentID int64, attempt int) (Deployment, bool, error) {
	query := `
INSERT INTO docker_stack_deployments(
  stack_id,version_id,action,status,actor_id,idempotency_key,request_id,parent_deployment_id,attempt)
VALUES($1,NULLIF($2,0),$3,'queued',$4,$5,$6,NULLIF($7,0),$8)
ON CONFLICT (stack_id,actor_id,idempotency_key) WHERE idempotency_key<>'' DO NOTHING
RETURNING id,stack_id,COALESCE(version_id,0),COALESCE(parent_deployment_id,0),attempt,
          action,status,output,error_message,idempotency_key,request_id,
          started_at::text,COALESCE(claimed_at::text,''),COALESCE(finished_at::text,''),
          COALESCE(cancel_requested_at::text,'')`
	var item Deployment
	err := scanDeploymentState(tx.QueryRow(ctx, query, stackID, versionID, action, actorID, idempotencyKey, requestID, parentID, attempt), &item)
	if err == nil {
		return item, true, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) || idempotencyKey == "" {
		return Deployment{}, false, err
	}
	err = scanDeploymentState(tx.QueryRow(ctx, `
SELECT id,stack_id,COALESCE(version_id,0),COALESCE(parent_deployment_id,0),attempt,
       action,status,output,error_message,idempotency_key,request_id,
       started_at::text,COALESCE(claimed_at::text,''),COALESCE(finished_at::text,''),
       COALESCE(cancel_requested_at::text,'')
FROM docker_stack_deployments
WHERE stack_id=$1 AND actor_id=$2 AND idempotency_key=$3`, stackID, actorID, idempotencyKey), &item)
	return item, false, err
}

func (r *Repository) ClaimDeployment(ctx context.Context) (Deployment, bool, error) {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return Deployment{}, false, err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	var item Deployment
	err = scanDeploymentState(tx.QueryRow(ctx, `
WITH selected AS (
  SELECT id FROM docker_stack_deployments
  WHERE status='queued' AND available_at<=NOW()
  ORDER BY available_at,started_at,id
  FOR UPDATE SKIP LOCKED LIMIT 1
)
UPDATE docker_stack_deployments deployments
SET status='running',claimed_at=NOW()
FROM selected WHERE deployments.id=selected.id
RETURNING deployments.id,deployments.stack_id,COALESCE(deployments.version_id,0),
          COALESCE(deployments.parent_deployment_id,0),deployments.attempt,
          deployments.action,deployments.status,deployments.output,deployments.error_message,
          deployments.idempotency_key,deployments.request_id,deployments.started_at::text,
          COALESCE(deployments.claimed_at::text,''),COALESCE(deployments.finished_at::text,''),
          COALESCE(deployments.cancel_requested_at::text,'')`), &item)
	if errors.Is(err, pgx.ErrNoRows) {
		return Deployment{}, false, nil
	}
	if err != nil {
		return Deployment{}, false, err
	}
	if err := appendDeploymentEvent(ctx, tx, item, "deployment.started", nil); err != nil {
		return Deployment{}, false, err
	}
	if err := tx.Commit(ctx); err != nil {
		return Deployment{}, false, err
	}
	return item, true, nil
}

func (r *Repository) FinishDeployment(ctx context.Context, id int64, status, output, errorMessage string) error {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	var item Deployment
	err = scanDeploymentState(tx.QueryRow(ctx, `
UPDATE docker_stack_deployments
SET status=$2,output=$3,error_message=$4,finished_at=NOW()
WHERE id=$1 AND status='running'
RETURNING id,stack_id,COALESCE(version_id,0),COALESCE(parent_deployment_id,0),attempt,
          action,status,output,error_message,idempotency_key,request_id,
          started_at::text,COALESCE(claimed_at::text,''),COALESCE(finished_at::text,''),
          COALESCE(cancel_requested_at::text,'')`, id, status, output, errorMessage), &item)
	if errors.Is(err, pgx.ErrNoRows) {
		return fmt.Errorf("deployment %d is no longer running", id)
	}
	if err != nil {
		return err
	}
	if err := appendDeploymentEvent(ctx, tx, item, "deployment."+status, nil); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (r *Repository) DeploymentCancelRequested(ctx context.Context, id int64) (bool, error) {
	var requested bool
	err := r.pool.QueryRow(ctx, `SELECT cancel_requested_at IS NOT NULL FROM docker_stack_deployments WHERE id=$1`, id).Scan(&requested)
	return requested, err
}

func (r *Repository) RequestDeploymentCancel(ctx context.Context, stackID, deploymentID int64) (Deployment, string, error) {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return Deployment{}, "", err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	var item Deployment
	if err := scanDeploymentState(tx.QueryRow(ctx, `
SELECT id,stack_id,COALESCE(version_id,0),COALESCE(parent_deployment_id,0),attempt,
       action,status,output,error_message,idempotency_key,request_id,
       started_at::text,COALESCE(claimed_at::text,''),COALESCE(finished_at::text,''),
       COALESCE(cancel_requested_at::text,'')
FROM docker_stack_deployments WHERE id=$1 AND stack_id=$2 FOR UPDATE`, deploymentID, stackID), &item); err != nil {
		return Deployment{}, "", err
	}
	mode := "terminal"
	switch item.Status {
	case "queued":
		if err := scanDeploymentState(tx.QueryRow(ctx, `
UPDATE docker_stack_deployments
SET status='cancelled',cancel_requested_at=NOW(),finished_at=NOW(),error_message='Deployment cancelled before execution.'
WHERE id=$1
RETURNING id,stack_id,COALESCE(version_id,0),COALESCE(parent_deployment_id,0),attempt,
          action,status,output,error_message,idempotency_key,request_id,
          started_at::text,COALESCE(claimed_at::text,''),COALESCE(finished_at::text,''),
          COALESCE(cancel_requested_at::text,'')`, deploymentID), &item); err != nil {
			return Deployment{}, "", err
		}
		if err := appendDeploymentEvent(ctx, tx, item, "deployment.cancelled", map[string]any{"beforeExecution": true}); err != nil {
			return Deployment{}, "", err
		}
		mode = "cancelled"
	case "running":
		if err := scanDeploymentState(tx.QueryRow(ctx, `
UPDATE docker_stack_deployments SET cancel_requested_at=COALESCE(cancel_requested_at,NOW()) WHERE id=$1
RETURNING id,stack_id,COALESCE(version_id,0),COALESCE(parent_deployment_id,0),attempt,
          action,status,output,error_message,idempotency_key,request_id,
          started_at::text,COALESCE(claimed_at::text,''),COALESCE(finished_at::text,''),
          COALESCE(cancel_requested_at::text,'')`, deploymentID), &item); err != nil {
			return Deployment{}, "", err
		}
		if err := appendDeploymentEvent(ctx, tx, item, "deployment.cancel_requested", nil); err != nil {
			return Deployment{}, "", err
		}
		mode = "requested"
	}
	if err := tx.Commit(ctx); err != nil {
		return Deployment{}, "", err
	}
	return item, mode, nil
}

func (r *Repository) RetryDeployment(ctx context.Context, stackID, deploymentID, actorID int64, idempotencyKey, requestID string) (Deployment, bool, error) {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return Deployment{}, false, err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	var previous Deployment
	if err := scanDeploymentState(tx.QueryRow(ctx, `
SELECT id,stack_id,COALESCE(version_id,0),COALESCE(parent_deployment_id,0),attempt,
       action,status,output,error_message,idempotency_key,request_id,
       started_at::text,COALESCE(claimed_at::text,''),COALESCE(finished_at::text,''),
       COALESCE(cancel_requested_at::text,'')
FROM docker_stack_deployments WHERE id=$1 AND stack_id=$2 FOR UPDATE`, deploymentID, stackID), &previous); err != nil {
		return Deployment{}, false, err
	}
	if previous.Status != "failed" && previous.Status != "cancelled" {
		return Deployment{}, false, fmt.Errorf("only failed or cancelled deployments can be retried")
	}
	item, created, err := enqueueDeploymentTx(ctx, tx, previous.StackID, previous.VersionID, previous.Action, actorID, idempotencyKey, requestID, previous.ID, previous.Attempt+1)
	if err != nil {
		return Deployment{}, false, err
	}
	if created {
		if err := appendDeploymentEvent(ctx, tx, item, "deployment.queued", map[string]any{"retryOf": previous.ID}); err != nil {
			return Deployment{}, false, err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return Deployment{}, false, err
	}
	return item, created, nil
}

func (r *Repository) HasActiveDeployment(ctx context.Context, stackID int64) (bool, error) {
	var active bool
	err := r.pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM docker_stack_deployments WHERE stack_id=$1 AND status IN ('queued','running'))`, stackID).Scan(&active)
	return active, err
}

func (r *Repository) ReconcileDeployments(ctx context.Context) (int64, error) {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return 0, err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	rows, err := tx.Query(ctx, `
UPDATE docker_stack_deployments
SET status='failed',finished_at=NOW(),error_message='Remotee restarted before the deployment completed.'
WHERE status='running'
RETURNING id,stack_id,COALESCE(version_id,0),COALESCE(parent_deployment_id,0),attempt,
          action,status,output,error_message,idempotency_key,request_id,
          started_at::text,COALESCE(claimed_at::text,''),COALESCE(finished_at::text,''),
          COALESCE(cancel_requested_at::text,'')`)
	if err != nil {
		return 0, err
	}
	items := make([]Deployment, 0)
	for rows.Next() {
		var item Deployment
		if err := scanDeploymentState(rows, &item); err != nil {
			rows.Close()
			return 0, err
		}
		items = append(items, item)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return 0, err
	}
	for _, item := range items {
		if err := appendDeploymentEvent(ctx, tx, item, "deployment.failed", map[string]any{"reason": "service_restart"}); err != nil {
			return 0, err
		}
	}
	if _, err := tx.Exec(ctx, `UPDATE event_outbox SET status='pending',claimed_at=NULL,available_at=NOW() WHERE status='publishing'`); err != nil {
		return 0, err
	}
	if err := tx.Commit(ctx); err != nil {
		return 0, err
	}
	return int64(len(items)), nil
}

func (r *Repository) Deployments(ctx context.Context, stackID int64, limit int) ([]Deployment, error) {
	rows, err := r.pool.Query(ctx, `
SELECT deployments.id,deployments.stack_id,COALESCE(deployments.version_id,0),
       COALESCE(versions.version_number,0),COALESCE(deployments.parent_deployment_id,0),
       deployments.attempt,deployments.action,deployments.status,
       deployments.output,deployments.error_message,deployments.idempotency_key,deployments.request_id,
       deployments.source_type,deployments.source_revision,deployments.source_author,deployments.source_message,
       COALESCE(NULLIF(users.display_name,''),users.username,''),
       deployments.started_at::text,COALESCE(deployments.claimed_at::text,''),
       COALESCE(deployments.finished_at::text,''),COALESCE(deployments.cancel_requested_at::text,''),
       GREATEST(0,FLOOR(EXTRACT(EPOCH FROM (
         COALESCE(deployments.finished_at,NOW())-COALESCE(deployments.claimed_at,deployments.started_at)
       ))*1000))::bigint
FROM docker_stack_deployments deployments
LEFT JOIN docker_stack_versions versions ON versions.id=deployments.version_id
LEFT JOIN app_users users ON users.id=deployments.actor_id
WHERE deployments.stack_id=$1
ORDER BY deployments.started_at DESC,deployments.id DESC
LIMIT $2`, stackID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := make([]Deployment, 0)
	for rows.Next() {
		var item Deployment
		if err := rows.Scan(
			&item.ID, &item.StackID, &item.VersionID, &item.VersionNumber, &item.ParentID,
			&item.Attempt, &item.Action, &item.Status, &item.Output, &item.ErrorMessage,
			&item.IdempotencyKey, &item.RequestID, &item.SourceType, &item.SourceRevision,
			&item.SourceAuthor, &item.SourceMessage, &item.ActorName, &item.StartedAt,
			&item.ClaimedAt, &item.FinishedAt, &item.CancelRequested, &item.DurationMS,
		); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func (r *Repository) FindVersionStack(ctx context.Context, stackID, versionID int64) (Stack, bool, error) {
	row := r.pool.QueryRow(ctx, `
SELECT stacks.id,stacks.project_id,stacks.environment_id,stacks.server_id,COALESCE(stacks.parent_stack_id,0),stacks.preview_key,
       stacks.stack_key,stacks.display_name,stacks.description,
       versions.id,COALESCE(stacks.deployed_version_id,0),versions.version_number,
       versions.compose_yaml,pgp_sym_decrypt(versions.environment_cipher,$3),
       pgp_sym_decrypt(versions.secrets_cipher,$3),versions.config_json::text,versions.note,
       COALESCE(NULLIF(users.display_name,''),users.username,'Người dùng đã xoá'),
       stacks.created_at::text,stacks.updated_at::text
FROM docker_stacks stacks
JOIN docker_stack_versions versions ON versions.id=$2 AND versions.stack_id=stacks.id
LEFT JOIN app_users users ON users.id=stacks.created_by
WHERE stacks.id=$1`, stackID, versionID, r.key)
	item, err := scanStack(row)
	if errors.Is(err, pgx.ErrNoRows) {
		return Stack{}, false, nil
	}
	return item, err == nil, err
}

func appendDeploymentEvent(ctx context.Context, tx pgx.Tx, item Deployment, eventType string, extra map[string]any) error {
	payload := map[string]any{
		"deploymentId": item.ID,
		"stackId":      item.StackID,
		"versionId":    item.VersionID,
		"action":       item.Action,
		"status":       item.Status,
		"attempt":      item.Attempt,
		"requestId":    item.RequestID,
		"sourceType":   item.SourceType,
		"revision":     item.SourceRevision,
	}
	for key, value := range extra {
		payload[key] = value
	}
	data, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `
INSERT INTO event_outbox(event_type,aggregate_type,aggregate_id,payload)
VALUES($1,'docker_stack_deployment',$2,$3::jsonb)`, eventType, strconv.FormatInt(item.ID, 10), string(data))
	return err
}

func (r *Repository) ClaimOutboxEvent(ctx context.Context) (OutboxEvent, bool, error) {
	var item OutboxEvent
	var payloadJSON string
	err := r.pool.QueryRow(ctx, `
WITH selected AS (
  SELECT id FROM event_outbox
  WHERE status='pending' AND available_at<=NOW()
  ORDER BY available_at,created_at,id
  FOR UPDATE SKIP LOCKED LIMIT 1
)
UPDATE event_outbox events
SET status='publishing',claimed_at=NOW(),attempts=attempts+1
FROM selected WHERE events.id=selected.id
RETURNING events.id,events.event_type,events.aggregate_type,events.aggregate_id,
          events.schema_version,events.payload::text,events.attempts,events.created_at::text`).Scan(
		&item.ID, &item.EventType, &item.AggregateType, &item.AggregateID,
		&item.SchemaVersion, &payloadJSON, &item.Attempts, &item.CreatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return OutboxEvent{}, false, nil
	}
	if err != nil {
		return OutboxEvent{}, false, err
	}
	item.Payload = map[string]any{}
	if err := json.Unmarshal([]byte(payloadJSON), &item.Payload); err != nil {
		return OutboxEvent{}, false, err
	}
	return item, true, nil
}

func (r *Repository) CompleteOutboxEvent(ctx context.Context, id int64) error {
	command, err := r.pool.Exec(ctx, `
UPDATE event_outbox SET status='published',published_at=NOW(),claimed_at=NULL,last_error=''
WHERE id=$1 AND status='publishing'`, id)
	if err != nil {
		return err
	}
	if command.RowsAffected() != 1 {
		return fmt.Errorf("outbox event %d is no longer publishing", id)
	}
	return nil
}

func (r *Repository) FailOutboxEvent(ctx context.Context, id int64, cause error, delay time.Duration) error {
	if delay < time.Second {
		delay = time.Second
	}
	message := "unknown delivery error"
	if cause != nil {
		message = cause.Error()
	}
	_, err := r.pool.Exec(ctx, `
UPDATE event_outbox
SET status=CASE WHEN attempts>=8 THEN 'dead' ELSE 'pending' END,
    available_at=CASE WHEN attempts>=8 THEN available_at ELSE NOW()+($2::bigint*INTERVAL '1 millisecond') END,
    claimed_at=NULL,last_error=LEFT($3,8192)
WHERE id=$1 AND status='publishing'`, id, delay.Milliseconds(), message)
	return err
}

func scanDeploymentState(row rowScanner, item *Deployment) error {
	return row.Scan(
		&item.ID, &item.StackID, &item.VersionID, &item.ParentID, &item.Attempt,
		&item.Action, &item.Status, &item.Output, &item.ErrorMessage,
		&item.IdempotencyKey, &item.RequestID, &item.StartedAt, &item.ClaimedAt,
		&item.FinishedAt, &item.CancelRequested,
	)
}

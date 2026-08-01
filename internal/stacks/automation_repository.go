package stacks

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

var errRestoreAlreadyActive = errors.New("a restore or drill is already queued or running for this backup schedule")

func (r *Repository) ReconcileAutomation(ctx context.Context) error {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if _, err := tx.Exec(ctx, `
UPDATE webhook_deliveries SET status='failed',claimed_at=NULL,available_at=NOW(),last_error='Remotee restarted during delivery.'
WHERE status='sending'`); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `
UPDATE notification_deliveries SET status='failed',claimed_at=NULL,available_at=NOW(),last_error='Remotee restarted during delivery.'
WHERE status='sending'`); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `UPDATE stack_health_policies SET claimed_at=NULL,next_check_at=LEAST(next_check_at,NOW()) WHERE claimed_at IS NOT NULL`); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `UPDATE resource_backup_schedules SET claimed_at=NULL,next_run_at=LEAST(next_run_at,NOW()) WHERE claimed_at IS NOT NULL`); err != nil {
		return err
	}
	rows, err := tx.Query(ctx, `
UPDATE resource_backup_runs SET status='failed',finished_at=NOW(),error_message='Remotee restarted before the backup completed.'
WHERE status='running'
RETURNING id,schedule_id,stack_id`)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var runID, scheduleID, stackID int64
		if err := rows.Scan(&runID, &scheduleID, &stackID); err != nil {
			return err
		}
		if err := appendOutboxEventTx(ctx, tx, "backup.failed", "resource_backup_run", strconv.FormatInt(runID, 10), map[string]any{
			"stackId": stackID, "scheduleId": scheduleID, "runId": runID, "reason": "service_restart",
		}); err != nil {
			return err
		}
	}
	if err := rows.Err(); err != nil {
		return err
	}
	restoreRows, err := tx.Query(ctx, `
UPDATE resource_restore_runs SET status='failed',finished_at=NOW(),error_message='Remotee restarted before the restore completed.'
WHERE status='running'
RETURNING id,mode,backup_run_id,schedule_id,stack_id,target_database_name`)
	if err != nil {
		return err
	}
	defer restoreRows.Close()
	for restoreRows.Next() {
		var runID, backupRunID, scheduleID, stackID int64
		var mode, targetDatabaseName string
		if err := restoreRows.Scan(&runID, &mode, &backupRunID, &scheduleID, &stackID, &targetDatabaseName); err != nil {
			return err
		}
		if err := appendOutboxEventTx(ctx, tx, "backup."+mode+".failed", "resource_restore_run", strconv.FormatInt(runID, 10), map[string]any{
			"stackId": stackID, "scheduleId": scheduleID, "backupRunId": backupRunID,
			"restoreRunId": runID, "mode": mode, "targetDatabaseName": targetDatabaseName, "reason": "service_restart",
		}); err != nil {
			return err
		}
	}
	if err := restoreRows.Err(); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (r *Repository) UpsertGitSource(ctx context.Context, source GitSource, hookTokenHash string, secretCipher []byte) (GitSource, error) {
	err := r.pool.QueryRow(ctx, `
INSERT INTO docker_stack_sources(
  stack_id,git_profile_id,registry_profile_id,repository_url,branch,compose_path,hook_token_hash,webhook_secret_cipher,enabled,created_by,
  build_enabled,dockerfile_path,build_context,build_service,image_repository,registry_username,registry_password_cipher)
VALUES($1,NULLIF($2,0),NULLIF($3,0),$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
ON CONFLICT(stack_id) DO UPDATE SET
  git_profile_id=EXCLUDED.git_profile_id,registry_profile_id=EXCLUDED.registry_profile_id,
  repository_url=EXCLUDED.repository_url,branch=EXCLUDED.branch,compose_path=EXCLUDED.compose_path,
  hook_token_hash=EXCLUDED.hook_token_hash,webhook_secret_cipher=EXCLUDED.webhook_secret_cipher,
  enabled=EXCLUDED.enabled,created_by=EXCLUDED.created_by,
  build_enabled=EXCLUDED.build_enabled,dockerfile_path=EXCLUDED.dockerfile_path,
  build_context=EXCLUDED.build_context,build_service=EXCLUDED.build_service,
  image_repository=EXCLUDED.image_repository,registry_username=EXCLUDED.registry_username,
  registry_password_cipher=EXCLUDED.registry_password_cipher,updated_at=NOW()
RETURNING stack_id,COALESCE(git_profile_id,0),COALESCE(registry_profile_id,0),repository_url,branch,compose_path,
          enabled,COALESCE(created_by,0),webhook_secret_cipher,build_enabled,dockerfile_path,build_context,
          build_service,image_repository,registry_username,registry_password_cipher,last_revision,last_author,last_message,
          COALESCE(last_received_at::text,''),created_at::text,updated_at::text`,
		source.StackID, source.GitProfileID, source.RegistryProfileID, source.RepositoryURL, source.Branch, source.ComposePath,
		hookTokenHash, secretCipher, source.Enabled, source.CreatedBy, source.BuildEnabled, source.DockerfilePath,
		source.BuildContext, source.BuildService, source.ImageRepository, source.RegistryUsername, source.RegistryPasswordCipher,
	).Scan(
		&source.StackID, &source.GitProfileID, &source.RegistryProfileID, &source.RepositoryURL, &source.Branch,
		&source.ComposePath, &source.Enabled, &source.CreatedBy, &source.WebhookSecretCipher,
		&source.BuildEnabled, &source.DockerfilePath, &source.BuildContext, &source.BuildService, &source.ImageRepository,
		&source.RegistryUsername, &source.RegistryPasswordCipher, &source.LastRevision, &source.LastAuthor, &source.LastMessage,
		&source.LastReceivedAt, &source.CreatedAt, &source.UpdatedAt,
	)
	return source, err
}

func (r *Repository) GitSource(ctx context.Context, stackID int64) (GitSource, bool, error) {
	var item GitSource
	err := r.pool.QueryRow(ctx, `
SELECT stack_id,COALESCE(git_profile_id,0),COALESCE(registry_profile_id,0),repository_url,branch,compose_path,
       enabled,COALESCE(created_by,0),webhook_secret_cipher,build_enabled,dockerfile_path,build_context,
       build_service,image_repository,registry_username,registry_password_cipher,last_revision,last_author,last_message,
       COALESCE(last_received_at::text,''),created_at::text,updated_at::text
FROM docker_stack_sources WHERE stack_id=$1`, stackID).Scan(
		&item.StackID, &item.GitProfileID, &item.RegistryProfileID, &item.RepositoryURL, &item.Branch, &item.ComposePath,
		&item.Enabled, &item.CreatedBy, &item.WebhookSecretCipher, &item.BuildEnabled, &item.DockerfilePath,
		&item.BuildContext, &item.BuildService, &item.ImageRepository, &item.RegistryUsername,
		&item.RegistryPasswordCipher, &item.LastRevision, &item.LastAuthor, &item.LastMessage,
		&item.LastReceivedAt, &item.CreatedAt, &item.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return GitSource{}, false, nil
	}
	return item, err == nil, err
}

func (r *Repository) FindGitSourceByToken(ctx context.Context, tokenHash string) (GitSource, bool, error) {
	var item GitSource
	err := r.pool.QueryRow(ctx, `
SELECT stack_id,COALESCE(git_profile_id,0),COALESCE(registry_profile_id,0),repository_url,branch,compose_path,
       enabled,COALESCE(created_by,0),webhook_secret_cipher,build_enabled,dockerfile_path,build_context,
       build_service,image_repository,registry_username,registry_password_cipher,last_revision,last_author,last_message,
       COALESCE(last_received_at::text,''),created_at::text,updated_at::text
FROM docker_stack_sources WHERE hook_token_hash=$1`, tokenHash).Scan(
		&item.StackID, &item.GitProfileID, &item.RegistryProfileID, &item.RepositoryURL, &item.Branch, &item.ComposePath,
		&item.Enabled, &item.CreatedBy, &item.WebhookSecretCipher, &item.BuildEnabled, &item.DockerfilePath,
		&item.BuildContext, &item.BuildService, &item.ImageRepository, &item.RegistryUsername,
		&item.RegistryPasswordCipher, &item.LastRevision, &item.LastAuthor, &item.LastMessage,
		&item.LastReceivedAt, &item.CreatedAt, &item.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return GitSource{}, false, nil
	}
	return item, err == nil, err
}

func (r *Repository) DeleteGitSource(ctx context.Context, stackID int64) (bool, error) {
	result, err := r.pool.Exec(ctx, `DELETE FROM docker_stack_sources WHERE stack_id=$1`, stackID)
	return result.RowsAffected() == 1, err
}

func (r *Repository) EnqueueGitDeployment(ctx context.Context, source GitSource, provenance DeploymentProvenance, requestID string) (Deployment, bool, error) {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return Deployment{}, false, err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	var versionID int64
	if err := tx.QueryRow(ctx, `SELECT current_version_id FROM docker_stacks WHERE id=$1 FOR UPDATE`, source.StackID).Scan(&versionID); err != nil {
		return Deployment{}, false, err
	}
	idempotencyKey := "git:" + provenance.Revision
	item, created, err := enqueueDeploymentTx(ctx, tx, source.StackID, versionID, "redeploy", source.CreatedBy, idempotencyKey, requestID, 0, 1)
	if err != nil {
		return Deployment{}, false, err
	}
	if created {
		_, err = tx.Exec(ctx, `
UPDATE docker_stack_deployments SET source_type=$2,source_revision=$3,source_author=$4,source_message=$5 WHERE id=$1`,
			item.ID, provenance.SourceType, provenance.Revision, provenance.Author, provenance.Message)
		if err != nil {
			return Deployment{}, false, err
		}
		item.SourceType, item.SourceRevision = provenance.SourceType, provenance.Revision
		item.SourceAuthor, item.SourceMessage = provenance.Author, provenance.Message
		if err := appendDeploymentEvent(ctx, tx, item, "deployment.queued", map[string]any{
			"sourceType": provenance.SourceType, "revision": provenance.Revision,
			"author": provenance.Author, "message": provenance.Message,
		}); err != nil {
			return Deployment{}, false, err
		}
	}
	if _, err := tx.Exec(ctx, `
UPDATE docker_stack_sources SET last_revision=$2,last_author=$3,last_message=$4,last_received_at=NOW(),updated_at=NOW()
WHERE stack_id=$1`, source.StackID, provenance.Revision, provenance.Author, provenance.Message); err != nil {
		return Deployment{}, false, err
	}
	if err := tx.Commit(ctx); err != nil {
		return Deployment{}, false, err
	}
	return item, created, nil
}

func (r *Repository) UpsertWebhookSubscription(ctx context.Context, item WebhookSubscription) (WebhookSubscription, error) {
	if item.APIVersion == "" {
		item.APIVersion = "v1"
	}
	if item.ID == 0 {
		err := r.pool.QueryRow(ctx, `
INSERT INTO webhook_subscriptions(project_id,stack_id,api_version,name,target_url,secret_cipher,event_patterns,enabled,created_by)
VALUES(NULLIF($1,0),NULLIF($2,0),$3,$4,$5,$6,$7,$8,$9)
RETURNING id,COALESCE(project_id,0),COALESCE(stack_id,0),api_version,name,target_url,secret_cipher,event_patterns,enabled,COALESCE(created_by,0),created_at::text,updated_at::text`,
			item.ProjectID, item.StackID, item.APIVersion, item.Name, item.TargetURL, item.SecretCipher,
			item.EventPatterns, item.Enabled, item.CreatedBy,
		).Scan(&item.ID, &item.ProjectID, &item.StackID, &item.APIVersion, &item.Name, &item.TargetURL,
			&item.SecretCipher, &item.EventPatterns, &item.Enabled, &item.CreatedBy, &item.CreatedAt, &item.UpdatedAt)
		return item, err
	}
	err := r.pool.QueryRow(ctx, `
UPDATE webhook_subscriptions SET api_version=$4,name=$5,target_url=$6,secret_cipher=$7,event_patterns=$8,enabled=$9,updated_at=NOW()
WHERE id=$1 AND ($2=0 OR project_id=$2) AND ($3=0 OR stack_id=$3)
RETURNING id,COALESCE(project_id,0),COALESCE(stack_id,0),api_version,name,target_url,secret_cipher,event_patterns,enabled,COALESCE(created_by,0),created_at::text,updated_at::text`,
		item.ID, item.ProjectID, item.StackID, item.APIVersion, item.Name, item.TargetURL,
		item.SecretCipher, item.EventPatterns, item.Enabled,
	).Scan(&item.ID, &item.ProjectID, &item.StackID, &item.APIVersion, &item.Name, &item.TargetURL,
		&item.SecretCipher, &item.EventPatterns, &item.Enabled, &item.CreatedBy, &item.CreatedAt, &item.UpdatedAt)
	return item, err
}

func (r *Repository) WebhookSubscriptions(ctx context.Context, stackID int64) ([]WebhookSubscription, error) {
	rows, err := r.pool.Query(ctx, `
SELECT id,COALESCE(project_id,0),COALESCE(stack_id,0),api_version,name,target_url,secret_cipher,event_patterns,enabled,COALESCE(created_by,0),created_at::text,updated_at::text
FROM webhook_subscriptions WHERE ($1=0 OR stack_id=$1) ORDER BY created_at DESC,id DESC`, stackID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := make([]WebhookSubscription, 0)
	for rows.Next() {
		var item WebhookSubscription
		if err := rows.Scan(&item.ID, &item.ProjectID, &item.StackID, &item.APIVersion, &item.Name, &item.TargetURL,
			&item.SecretCipher, &item.EventPatterns, &item.Enabled, &item.CreatedBy, &item.CreatedAt, &item.UpdatedAt); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func (r *Repository) DeleteWebhookSubscription(ctx context.Context, stackID, id int64) (bool, error) {
	result, err := r.pool.Exec(ctx, `DELETE FROM webhook_subscriptions WHERE id=$1 AND ($2=0 OR stack_id=$2)`, id, stackID)
	return result.RowsAffected() == 1, err
}

func (r *Repository) ProjectWebhookSubscriptions(ctx context.Context, projectID int64) ([]WebhookSubscription, error) {
	rows, err := r.pool.Query(ctx, `
SELECT id,COALESCE(project_id,0),COALESCE(stack_id,0),api_version,name,target_url,secret_cipher,event_patterns,enabled,
 COALESCE(created_by,0),created_at::text,updated_at::text
FROM webhook_subscriptions WHERE project_id=$1 ORDER BY created_at DESC,id DESC`, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := make([]WebhookSubscription, 0)
	for rows.Next() {
		var item WebhookSubscription
		if err := rows.Scan(&item.ID, &item.ProjectID, &item.StackID, &item.APIVersion, &item.Name,
			&item.TargetURL, &item.SecretCipher, &item.EventPatterns, &item.Enabled, &item.CreatedBy,
			&item.CreatedAt, &item.UpdatedAt); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func (r *Repository) DeleteProjectWebhookSubscription(ctx context.Context, projectID, id int64) (bool, error) {
	result, err := r.pool.Exec(ctx, `DELETE FROM webhook_subscriptions WHERE id=$1 AND project_id=$2`, id, projectID)
	return result.RowsAffected() == 1, err
}

func (r *Repository) PrepareWebhookDeliveries(ctx context.Context, event OutboxEvent) (int64, error) {
	rows, err := r.pool.Query(ctx, `
SELECT id,COALESCE(project_id,0),COALESCE(stack_id,0),event_patterns
FROM webhook_subscriptions WHERE enabled=TRUE`)
	if err != nil {
		return 0, err
	}
	defer rows.Close()
	stackID := payloadInt64(event.Payload, "stackId")
	projectID := payloadInt64(event.Payload, "projectId")
	if projectID == 0 && stackID > 0 {
		_ = r.pool.QueryRow(ctx, `SELECT project_id FROM docker_stacks WHERE id=$1`, stackID).Scan(&projectID)
	}
	var created int64
	for rows.Next() {
		var id, scopeProjectID, scopeStackID int64
		var patterns []string
		if err := rows.Scan(&id, &scopeProjectID, &scopeStackID, &patterns); err != nil {
			return created, err
		}
		if scopeStackID != 0 && scopeStackID != stackID {
			continue
		}
		if scopeStackID == 0 && scopeProjectID != 0 && scopeProjectID != projectID {
			continue
		}
		if !eventMatches(patterns, event.EventType) {
			continue
		}
		result, err := r.pool.Exec(ctx, `
INSERT INTO webhook_deliveries(subscription_id,outbox_event_id)
VALUES($1,$2) ON CONFLICT(subscription_id,outbox_event_id) DO NOTHING`, id, event.ID)
		if err != nil {
			return created, err
		}
		created += result.RowsAffected()
	}
	return created, rows.Err()
}

func (r *Repository) ClaimWebhookDelivery(ctx context.Context) (WebhookDelivery, bool, error) {
	var item WebhookDelivery
	var payloadJSON string
	err := r.pool.QueryRow(ctx, `
WITH selected AS (
  SELECT id FROM webhook_deliveries
  WHERE status IN ('pending','failed') AND available_at<=NOW()
  ORDER BY available_at,created_at,id FOR UPDATE SKIP LOCKED LIMIT 1
), delivery_context AS (
  SELECT deliveries.id,subscriptions.id subscription_id,events.id outbox_event_id,
         subscriptions.api_version,subscriptions.name,subscriptions.target_url,subscriptions.secret_cipher,
         events.event_type,events.aggregate_type,events.aggregate_id,events.schema_version,events.payload::text,
         COALESCE(projects.id,0) project_id,COALESCE(projects.project_key,'') project_key,COALESCE(projects.display_name,'') project_name,
         COALESCE(environments.id,0) environment_id,COALESCE(environments.environment_key,'') environment_key,COALESCE(environments.display_name,'') environment_name,
         COALESCE(stacks.id,0) stack_id,COALESCE(stacks.stack_key,'') stack_key,COALESCE(stacks.display_name,'') stack_name,
         COALESCE(servers.id,0) server_id,COALESCE(servers.server_key,'') server_key,COALESCE(servers.display_name,'') server_name,
         events.created_at::text occurred_at
  FROM selected
  JOIN webhook_deliveries deliveries ON deliveries.id=selected.id
  JOIN webhook_subscriptions subscriptions ON subscriptions.id=deliveries.subscription_id
  JOIN event_outbox events ON events.id=deliveries.outbox_event_id
  LEFT JOIN docker_stacks stacks ON stacks.id=COALESCE(
    subscriptions.stack_id,
    CASE WHEN events.payload->>'stackId' ~ '^[0-9]+$' THEN (events.payload->>'stackId')::bigint END
  )
  LEFT JOIN managed_projects projects ON projects.id=COALESCE(subscriptions.project_id,stacks.project_id)
  LEFT JOIN managed_environments environments ON environments.id=stacks.environment_id
  LEFT JOIN managed_servers servers ON servers.id=stacks.server_id
)
UPDATE webhook_deliveries deliveries
SET status='sending',claimed_at=NOW(),attempts=deliveries.attempts+1
FROM delivery_context context
WHERE deliveries.id=context.id
RETURNING deliveries.id,context.subscription_id,context.outbox_event_id,
          context.api_version,context.name,context.target_url,context.secret_cipher,
          context.event_type,context.aggregate_type,context.aggregate_id,context.schema_version,context.payload,
          context.project_id,context.project_key,context.project_name,
          context.environment_id,context.environment_key,context.environment_name,
          context.stack_id,context.stack_key,context.stack_name,
          context.server_id,context.server_key,context.server_name,
          deliveries.status,deliveries.attempts,deliveries.response_status,deliveries.response_body,
          deliveries.last_error,context.occurred_at,deliveries.created_at::text,COALESCE(deliveries.delivered_at::text,'')`).Scan(
		&item.ID, &item.SubscriptionID, &item.OutboxEventID, &item.APIVersion, &item.Subscription,
		&item.TargetURL, &item.SecretCipher, &item.EventType, &item.AggregateType,
		&item.AggregateID, &item.SchemaVersion, &payloadJSON,
		&item.ProjectID, &item.ProjectKey, &item.ProjectName,
		&item.EnvironmentID, &item.EnvironmentKey, &item.EnvironmentName,
		&item.StackID, &item.StackKey, &item.StackName,
		&item.ServerID, &item.ServerKey, &item.ServerName,
		&item.Status, &item.Attempts, &item.ResponseStatus, &item.ResponseBody,
		&item.LastError, &item.OccurredAt, &item.CreatedAt, &item.DeliveredAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return WebhookDelivery{}, false, nil
	}
	if err != nil {
		return WebhookDelivery{}, false, err
	}
	item.Payload = map[string]any{}
	if err := json.Unmarshal([]byte(payloadJSON), &item.Payload); err != nil {
		return WebhookDelivery{}, false, err
	}
	return item, true, nil
}

func (r *Repository) CompleteWebhookDelivery(ctx context.Context, id int64, status int, body string) error {
	_, err := r.pool.Exec(ctx, `
UPDATE webhook_deliveries SET status='succeeded',delivered_at=NOW(),claimed_at=NULL,response_status=$2,response_body=$3,last_error=''
WHERE id=$1 AND status='sending'`, id, status, body)
	return err
}

func (r *Repository) FailWebhookDelivery(ctx context.Context, id int64, status int, body string, cause error, delay time.Duration) error {
	message := "webhook delivery failed"
	if cause != nil {
		message = cause.Error()
	}
	_, err := r.pool.Exec(ctx, `
UPDATE webhook_deliveries
SET status=CASE WHEN attempts>=8 THEN 'dead' ELSE 'failed' END,
    available_at=CASE WHEN attempts>=8 THEN available_at ELSE NOW()+($2::bigint*INTERVAL '1 millisecond') END,
    claimed_at=NULL,response_status=$3,response_body=$4,last_error=LEFT($5,8192)
WHERE id=$1 AND status='sending'`, id, delay.Milliseconds(), status, body, message)
	return err
}

func (r *Repository) WebhookDeliveries(ctx context.Context, stackID int64, limit int) ([]WebhookDelivery, error) {
	rows, err := r.pool.Query(ctx, `
SELECT deliveries.id,deliveries.subscription_id,deliveries.outbox_event_id,subscriptions.api_version,subscriptions.name,subscriptions.target_url,
       events.event_type,events.aggregate_type,events.aggregate_id,events.schema_version,events.payload::text,
       deliveries.status,deliveries.attempts,deliveries.response_status,deliveries.response_body,
       deliveries.last_error,deliveries.created_at::text,COALESCE(deliveries.delivered_at::text,'')
FROM webhook_deliveries deliveries
JOIN webhook_subscriptions subscriptions ON subscriptions.id=deliveries.subscription_id
JOIN event_outbox events ON events.id=deliveries.outbox_event_id
WHERE ($1=0 OR subscriptions.stack_id=$1)
ORDER BY deliveries.created_at DESC,deliveries.id DESC LIMIT $2`, stackID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := make([]WebhookDelivery, 0)
	for rows.Next() {
		var item WebhookDelivery
		var payloadJSON string
		if err := rows.Scan(&item.ID, &item.SubscriptionID, &item.OutboxEventID, &item.APIVersion, &item.Subscription,
			&item.TargetURL, &item.EventType, &item.AggregateType, &item.AggregateID,
			&item.SchemaVersion, &payloadJSON, &item.Status, &item.Attempts, &item.ResponseStatus,
			&item.ResponseBody, &item.LastError, &item.CreatedAt, &item.DeliveredAt); err != nil {
			return nil, err
		}
		item.Payload = map[string]any{}
		_ = json.Unmarshal([]byte(payloadJSON), &item.Payload)
		items = append(items, item)
	}
	return items, rows.Err()
}

func (r *Repository) UpsertHealthPolicy(ctx context.Context, policy HealthPolicy, actorID int64) (HealthPolicy, error) {
	err := r.pool.QueryRow(ctx, `
INSERT INTO stack_health_policies(
  stack_id,mode,service_name,endpoint_url,interval_seconds,timeout_seconds,
  failure_threshold,recovery_threshold,enabled,created_by,next_check_at)
VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,NOW())
ON CONFLICT(stack_id) DO UPDATE SET
  mode=EXCLUDED.mode,service_name=EXCLUDED.service_name,endpoint_url=EXCLUDED.endpoint_url,
  interval_seconds=EXCLUDED.interval_seconds,timeout_seconds=EXCLUDED.timeout_seconds,
  failure_threshold=EXCLUDED.failure_threshold,recovery_threshold=EXCLUDED.recovery_threshold,
  enabled=EXCLUDED.enabled,next_check_at=NOW(),claimed_at=NULL,updated_at=NOW()
RETURNING stack_id,mode,service_name,endpoint_url,interval_seconds,timeout_seconds,
          failure_threshold,recovery_threshold,enabled,consecutive_failures,consecutive_successes,
          last_status,last_error,COALESCE(last_checked_at::text,''),next_check_at::text,created_at::text,updated_at::text`,
		policy.StackID, policy.Mode, policy.ServiceName, policy.EndpointURL, policy.IntervalSeconds,
		policy.TimeoutSeconds, policy.FailureThreshold, policy.RecoveryThreshold, policy.Enabled, actorID,
	).Scan(&policy.StackID, &policy.Mode, &policy.ServiceName, &policy.EndpointURL,
		&policy.IntervalSeconds, &policy.TimeoutSeconds, &policy.FailureThreshold,
		&policy.RecoveryThreshold, &policy.Enabled, &policy.ConsecutiveFailures,
		&policy.ConsecutiveSuccesses, &policy.LastStatus, &policy.LastError,
		&policy.LastCheckedAt, &policy.NextCheckAt, &policy.CreatedAt, &policy.UpdatedAt)
	return policy, err
}

func (r *Repository) HealthPolicy(ctx context.Context, stackID int64) (HealthPolicy, bool, error) {
	var item HealthPolicy
	err := r.pool.QueryRow(ctx, `
SELECT policies.stack_id,stacks.stack_key,policies.mode,policies.service_name,policies.endpoint_url,
       policies.interval_seconds,policies.timeout_seconds,policies.failure_threshold,policies.recovery_threshold,
       policies.enabled,policies.consecutive_failures,policies.consecutive_successes,policies.last_status,
       policies.last_error,COALESCE(policies.last_checked_at::text,''),policies.next_check_at::text,
       policies.created_at::text,policies.updated_at::text
FROM stack_health_policies policies JOIN docker_stacks stacks ON stacks.id=policies.stack_id
WHERE policies.stack_id=$1`, stackID).Scan(
		&item.StackID, &item.StackKey, &item.Mode, &item.ServiceName, &item.EndpointURL,
		&item.IntervalSeconds, &item.TimeoutSeconds, &item.FailureThreshold, &item.RecoveryThreshold,
		&item.Enabled, &item.ConsecutiveFailures, &item.ConsecutiveSuccesses, &item.LastStatus,
		&item.LastError, &item.LastCheckedAt, &item.NextCheckAt, &item.CreatedAt, &item.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return HealthPolicy{}, false, nil
	}
	return item, err == nil, err
}

func (r *Repository) HealthIncidents(ctx context.Context, stackID int64, limit int) ([]HealthIncident, error) {
	rows, err := r.pool.Query(ctx, `
SELECT id,stack_id,status,cause,opened_at::text,COALESCE(resolved_at::text,''),last_observed_at::text
FROM stack_health_incidents WHERE stack_id=$1 ORDER BY opened_at DESC,id DESC LIMIT $2`, stackID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := make([]HealthIncident, 0)
	for rows.Next() {
		var item HealthIncident
		if err := rows.Scan(&item.ID, &item.StackID, &item.Status, &item.Cause,
			&item.OpenedAt, &item.ResolvedAt, &item.LastObservedAt); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func (r *Repository) ClaimHealthPolicy(ctx context.Context) (HealthPolicy, bool, error) {
	var item HealthPolicy
	err := r.pool.QueryRow(ctx, `
WITH selected AS (
  SELECT stack_id FROM stack_health_policies
  WHERE enabled=TRUE AND next_check_at<=NOW() AND (claimed_at IS NULL OR claimed_at<NOW()-INTERVAL '2 minutes')
  ORDER BY next_check_at,stack_id FOR UPDATE SKIP LOCKED LIMIT 1
)
UPDATE stack_health_policies policies
SET claimed_at=NOW(),next_check_at=NOW()+(policies.interval_seconds*INTERVAL '1 second')
FROM selected,docker_stacks stacks
WHERE policies.stack_id=selected.stack_id AND stacks.id=policies.stack_id
RETURNING policies.stack_id,stacks.stack_key,policies.mode,policies.service_name,policies.endpoint_url,
          policies.interval_seconds,policies.timeout_seconds,policies.failure_threshold,policies.recovery_threshold,
          policies.enabled,policies.consecutive_failures,policies.consecutive_successes,policies.last_status,
          policies.last_error,COALESCE(policies.last_checked_at::text,''),policies.next_check_at::text,
          policies.created_at::text,policies.updated_at::text`).Scan(
		&item.StackID, &item.StackKey, &item.Mode, &item.ServiceName, &item.EndpointURL,
		&item.IntervalSeconds, &item.TimeoutSeconds, &item.FailureThreshold, &item.RecoveryThreshold,
		&item.Enabled, &item.ConsecutiveFailures, &item.ConsecutiveSuccesses, &item.LastStatus,
		&item.LastError, &item.LastCheckedAt, &item.NextCheckAt, &item.CreatedAt, &item.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return HealthPolicy{}, false, nil
	}
	return item, err == nil, err
}

func (r *Repository) CompleteHealthObservation(ctx context.Context, policy HealthPolicy, observation healthObservation) error {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	var failures, successes int
	var lastStatus string
	if observation.Healthy {
		failures = 0
		successes = policy.ConsecutiveSuccesses + 1
		lastStatus = "healthy"
	} else {
		failures = policy.ConsecutiveFailures + 1
		successes = 0
		lastStatus = "unhealthy"
	}
	if _, err := tx.Exec(ctx, `
UPDATE stack_health_policies SET consecutive_failures=$2,consecutive_successes=$3,last_status=$4,
  last_error=$5,last_checked_at=$6,claimed_at=NULL,updated_at=NOW() WHERE stack_id=$1`,
		policy.StackID, failures, successes, lastStatus, observation.Message, observation.At); err != nil {
		return err
	}
	var incidentID int64
	var incidentCause string
	err = tx.QueryRow(ctx, `SELECT id,cause FROM stack_health_incidents WHERE stack_id=$1 AND status='open' FOR UPDATE`, policy.StackID).Scan(&incidentID, &incidentCause)
	hasIncident := err == nil
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	if !observation.Healthy && failures >= policy.FailureThreshold {
		if hasIncident {
			_, err = tx.Exec(ctx, `UPDATE stack_health_incidents SET cause=$2,last_observed_at=$3 WHERE id=$1`, incidentID, observation.Message, observation.At)
		} else {
			err = tx.QueryRow(ctx, `
INSERT INTO stack_health_incidents(stack_id,policy_stack_id,cause,opened_at,last_observed_at)
VALUES($1,$1,$2,$3,$3) RETURNING id`, policy.StackID, observation.Message, observation.At).Scan(&incidentID)
			if err == nil {
				err = appendOutboxEventTx(ctx, tx, "stack.health.incident.opened", "docker_stack", strconv.FormatInt(policy.StackID, 10), map[string]any{
					"stackId": policy.StackID, "incidentId": incidentID, "status": "open", "cause": observation.Message,
				})
			}
		}
		if err != nil {
			return err
		}
	}
	if observation.Healthy && hasIncident && successes >= policy.RecoveryThreshold {
		if _, err := tx.Exec(ctx, `UPDATE stack_health_incidents SET status='resolved',resolved_at=$2,last_observed_at=$2 WHERE id=$1`, incidentID, observation.At); err != nil {
			return err
		}
		if err := appendOutboxEventTx(ctx, tx, "stack.health.incident.resolved", "docker_stack", strconv.FormatInt(policy.StackID, 10), map[string]any{
			"stackId": policy.StackID, "incidentId": incidentID, "status": "resolved", "previousCause": incidentCause,
		}); err != nil {
			return err
		}
	}
	return tx.Commit(ctx)
}

func (r *Repository) UpsertBackupSchedule(ctx context.Context, schedule BackupSchedule, actorID int64) (BackupSchedule, error) {
	if schedule.ID == 0 {
		err := r.pool.QueryRow(ctx, `
INSERT INTO resource_backup_schedules(
  stack_id,storage_profile_id,name,engine,service_name,network_name,database_name,database_user,password_secret_name,
  database_host,database_port,interval_minutes,retention_count,destination_type,destination_config_cipher,enabled,created_by,next_run_at)
VALUES($1,NULLIF($2,0),$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,NOW())
RETURNING id,stack_id,COALESCE(storage_profile_id,0),name,engine,service_name,network_name,database_name,database_user,password_secret_name,
          database_host,database_port,interval_minutes,retention_count,destination_type,destination_config_cipher,
          enabled,next_run_at::text,COALESCE(last_run_at::text,''),created_at::text,updated_at::text`,
			schedule.StackID, schedule.StorageProfileID, schedule.Name, schedule.Engine, schedule.ServiceName, schedule.NetworkName,
			schedule.DatabaseName, schedule.DatabaseUser, schedule.PasswordSecretName, schedule.DatabaseHost,
			schedule.DatabasePort, schedule.IntervalMinutes, schedule.RetentionCount, schedule.DestinationType,
			schedule.DestinationCipher, schedule.Enabled, actorID,
		).Scan(&schedule.ID, &schedule.StackID, &schedule.StorageProfileID, &schedule.Name, &schedule.Engine,
			&schedule.ServiceName, &schedule.NetworkName, &schedule.DatabaseName, &schedule.DatabaseUser,
			&schedule.PasswordSecretName, &schedule.DatabaseHost, &schedule.DatabasePort, &schedule.IntervalMinutes,
			&schedule.RetentionCount, &schedule.DestinationType, &schedule.DestinationCipher, &schedule.Enabled,
			&schedule.NextRunAt, &schedule.LastRunAt, &schedule.CreatedAt, &schedule.UpdatedAt)
		return schedule, err
	}
	err := r.pool.QueryRow(ctx, `
UPDATE resource_backup_schedules SET
  storage_profile_id=NULLIF($3,0),name=$4,engine=$5,service_name=$6,network_name=$7,database_name=$8,database_user=$9,
  password_secret_name=$10,database_host=$11,database_port=$12,interval_minutes=$13,
  retention_count=$14,destination_type=$15,destination_config_cipher=$16,enabled=$17,
  next_run_at=CASE WHEN $17 THEN LEAST(next_run_at,NOW()) ELSE next_run_at END,claimed_at=NULL,updated_at=NOW()
WHERE id=$1 AND stack_id=$2
RETURNING id,stack_id,COALESCE(storage_profile_id,0),name,engine,service_name,network_name,database_name,database_user,password_secret_name,
          database_host,database_port,interval_minutes,retention_count,destination_type,destination_config_cipher,
          enabled,next_run_at::text,COALESCE(last_run_at::text,''),created_at::text,updated_at::text`,
		schedule.ID, schedule.StackID, schedule.StorageProfileID, schedule.Name, schedule.Engine, schedule.ServiceName,
		schedule.NetworkName, schedule.DatabaseName, schedule.DatabaseUser, schedule.PasswordSecretName,
		schedule.DatabaseHost, schedule.DatabasePort, schedule.IntervalMinutes, schedule.RetentionCount,
		schedule.DestinationType, schedule.DestinationCipher, schedule.Enabled,
	).Scan(&schedule.ID, &schedule.StackID, &schedule.StorageProfileID, &schedule.Name, &schedule.Engine,
		&schedule.ServiceName, &schedule.NetworkName, &schedule.DatabaseName, &schedule.DatabaseUser,
		&schedule.PasswordSecretName, &schedule.DatabaseHost, &schedule.DatabasePort, &schedule.IntervalMinutes,
		&schedule.RetentionCount, &schedule.DestinationType, &schedule.DestinationCipher, &schedule.Enabled,
		&schedule.NextRunAt, &schedule.LastRunAt, &schedule.CreatedAt, &schedule.UpdatedAt)
	return schedule, err
}

func (r *Repository) BackupSchedules(ctx context.Context, stackID int64) ([]BackupSchedule, error) {
	rows, err := r.pool.Query(ctx, `
SELECT schedules.id,schedules.stack_id,COALESCE(schedules.storage_profile_id,0),stacks.stack_key,schedules.name,schedules.engine,schedules.service_name,
       schedules.network_name,schedules.database_name,schedules.database_user,schedules.password_secret_name,
       schedules.database_host,schedules.database_port,schedules.interval_minutes,schedules.retention_count,
       schedules.destination_type,schedules.destination_config_cipher,schedules.enabled,schedules.next_run_at::text,
       COALESCE(schedules.last_run_at::text,''),schedules.created_at::text,schedules.updated_at::text
FROM resource_backup_schedules schedules JOIN docker_stacks stacks ON stacks.id=schedules.stack_id
WHERE schedules.stack_id=$1 ORDER BY schedules.created_at DESC,schedules.id DESC`, stackID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := make([]BackupSchedule, 0)
	for rows.Next() {
		var item BackupSchedule
		if err := scanBackupSchedule(rows, &item); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func (r *Repository) BackupRuns(ctx context.Context, stackID int64, limit int) ([]BackupRun, error) {
	rows, err := r.pool.Query(ctx, `
SELECT id,schedule_id,stack_id,status,object_key,local_path,size_bytes,checksum_sha256,
       output,error_message,started_at::text,COALESCE(finished_at::text,'')
FROM resource_backup_runs WHERE stack_id=$1 ORDER BY started_at DESC,id DESC LIMIT $2`, stackID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := make([]BackupRun, 0)
	for rows.Next() {
		var item BackupRun
		if err := rows.Scan(&item.ID, &item.ScheduleID, &item.StackID, &item.Status, &item.ObjectKey,
			&item.LocalPath, &item.SizeBytes, &item.ChecksumSHA256, &item.Output, &item.ErrorMessage,
			&item.StartedAt, &item.FinishedAt); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func (r *Repository) DeleteBackupSchedule(ctx context.Context, stackID, id int64) (bool, error) {
	result, err := r.pool.Exec(ctx, `DELETE FROM resource_backup_schedules WHERE id=$1 AND stack_id=$2`, id, stackID)
	return result.RowsAffected() == 1, err
}

func (r *Repository) ClaimBackupSchedule(ctx context.Context) (BackupSchedule, BackupRun, bool, error) {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return BackupSchedule{}, BackupRun{}, false, err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	var schedule BackupSchedule
	err = tx.QueryRow(ctx, `
WITH selected AS (
  SELECT id FROM resource_backup_schedules
  WHERE enabled=TRUE AND next_run_at<=NOW() AND (claimed_at IS NULL OR claimed_at<NOW()-INTERVAL '30 minutes')
  ORDER BY next_run_at,id FOR UPDATE SKIP LOCKED LIMIT 1
)
UPDATE resource_backup_schedules schedules
SET claimed_at=NOW(),last_run_at=NOW(),next_run_at=NOW()+(schedules.interval_minutes*INTERVAL '1 minute')
FROM selected,docker_stacks stacks
WHERE schedules.id=selected.id AND stacks.id=schedules.stack_id
RETURNING schedules.id,schedules.stack_id,COALESCE(schedules.storage_profile_id,0),stacks.stack_key,schedules.name,schedules.engine,schedules.service_name,
          schedules.network_name,schedules.database_name,schedules.database_user,schedules.password_secret_name,
          schedules.database_host,schedules.database_port,schedules.interval_minutes,schedules.retention_count,
          schedules.destination_type,schedules.destination_config_cipher,schedules.enabled,schedules.next_run_at::text,
          COALESCE(schedules.last_run_at::text,''),schedules.created_at::text,schedules.updated_at::text`).Scan(
		&schedule.ID, &schedule.StackID, &schedule.StorageProfileID, &schedule.StackKey, &schedule.Name, &schedule.Engine,
		&schedule.ServiceName, &schedule.NetworkName, &schedule.DatabaseName, &schedule.DatabaseUser,
		&schedule.PasswordSecretName, &schedule.DatabaseHost, &schedule.DatabasePort,
		&schedule.IntervalMinutes, &schedule.RetentionCount, &schedule.DestinationType,
		&schedule.DestinationCipher, &schedule.Enabled, &schedule.NextRunAt, &schedule.LastRunAt,
		&schedule.CreatedAt, &schedule.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return BackupSchedule{}, BackupRun{}, false, nil
	}
	if err != nil {
		return BackupSchedule{}, BackupRun{}, false, err
	}
	var run BackupRun
	err = tx.QueryRow(ctx, `
INSERT INTO resource_backup_runs(schedule_id,stack_id,status) VALUES($1,$2,'queued')
RETURNING id,schedule_id,stack_id,status,object_key,local_path,size_bytes,checksum_sha256,
          output,error_message,started_at::text,COALESCE(finished_at::text,'')`, schedule.ID, schedule.StackID).Scan(
		&run.ID, &run.ScheduleID, &run.StackID, &run.Status, &run.ObjectKey, &run.LocalPath,
		&run.SizeBytes, &run.ChecksumSHA256, &run.Output, &run.ErrorMessage, &run.StartedAt, &run.FinishedAt,
	)
	if err != nil {
		return BackupSchedule{}, BackupRun{}, false, err
	}
	if err := appendOutboxEventTx(ctx, tx, "backup.queued", "resource_backup_run", strconv.FormatInt(run.ID, 10), map[string]any{
		"stackId": schedule.StackID, "scheduleId": schedule.ID, "runId": run.ID, "engine": schedule.Engine,
	}); err != nil {
		return BackupSchedule{}, BackupRun{}, false, err
	}
	if err := tx.Commit(ctx); err != nil {
		return BackupSchedule{}, BackupRun{}, false, err
	}
	return schedule, run, true, nil
}

func (r *Repository) TriggerBackup(ctx context.Context, stackID, scheduleID int64) (BackupSchedule, BackupRun, error) {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return BackupSchedule{}, BackupRun{}, err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	var schedule BackupSchedule
	err = tx.QueryRow(ctx, `
SELECT schedules.id,schedules.stack_id,COALESCE(schedules.storage_profile_id,0),stacks.stack_key,schedules.name,schedules.engine,schedules.service_name,
       schedules.network_name,schedules.database_name,schedules.database_user,schedules.password_secret_name,
       schedules.database_host,schedules.database_port,schedules.interval_minutes,schedules.retention_count,
       schedules.destination_type,schedules.destination_config_cipher,schedules.enabled,schedules.next_run_at::text,
       COALESCE(schedules.last_run_at::text,''),schedules.created_at::text,schedules.updated_at::text
FROM resource_backup_schedules schedules JOIN docker_stacks stacks ON stacks.id=schedules.stack_id
WHERE schedules.id=$1 AND schedules.stack_id=$2 FOR UPDATE`, scheduleID, stackID).Scan(
		&schedule.ID, &schedule.StackID, &schedule.StorageProfileID, &schedule.StackKey, &schedule.Name, &schedule.Engine,
		&schedule.ServiceName, &schedule.NetworkName, &schedule.DatabaseName, &schedule.DatabaseUser,
		&schedule.PasswordSecretName, &schedule.DatabaseHost, &schedule.DatabasePort,
		&schedule.IntervalMinutes, &schedule.RetentionCount, &schedule.DestinationType,
		&schedule.DestinationCipher, &schedule.Enabled, &schedule.NextRunAt, &schedule.LastRunAt,
		&schedule.CreatedAt, &schedule.UpdatedAt,
	)
	if err != nil {
		return BackupSchedule{}, BackupRun{}, err
	}
	var run BackupRun
	err = tx.QueryRow(ctx, `
INSERT INTO resource_backup_runs(schedule_id,stack_id,status) VALUES($1,$2,'queued')
RETURNING id,schedule_id,stack_id,status,object_key,local_path,size_bytes,checksum_sha256,
          output,error_message,started_at::text,COALESCE(finished_at::text,'')`, schedule.ID, schedule.StackID).Scan(
		&run.ID, &run.ScheduleID, &run.StackID, &run.Status, &run.ObjectKey, &run.LocalPath,
		&run.SizeBytes, &run.ChecksumSHA256, &run.Output, &run.ErrorMessage, &run.StartedAt, &run.FinishedAt,
	)
	if err != nil {
		return BackupSchedule{}, BackupRun{}, err
	}
	if err := appendOutboxEventTx(ctx, tx, "backup.queued", "resource_backup_run", strconv.FormatInt(run.ID, 10), map[string]any{
		"stackId": schedule.StackID, "scheduleId": schedule.ID, "runId": run.ID, "engine": schedule.Engine, "manual": true,
	}); err != nil {
		return BackupSchedule{}, BackupRun{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return BackupSchedule{}, BackupRun{}, err
	}
	return schedule, run, nil
}

func (r *Repository) ClaimBackupRun(ctx context.Context) (BackupSchedule, BackupRun, bool, error) {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return BackupSchedule{}, BackupRun{}, false, err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	var schedule BackupSchedule
	var run BackupRun
	err = tx.QueryRow(ctx, `
WITH selected AS (
  SELECT id FROM resource_backup_runs WHERE status='queued'
  ORDER BY started_at,id FOR UPDATE SKIP LOCKED LIMIT 1
)
UPDATE resource_backup_runs runs SET status='running'
FROM selected,resource_backup_schedules schedules,docker_stacks stacks
WHERE runs.id=selected.id AND schedules.id=runs.schedule_id AND stacks.id=runs.stack_id
RETURNING schedules.id,schedules.stack_id,COALESCE(schedules.storage_profile_id,0),stacks.stack_key,schedules.name,schedules.engine,schedules.service_name,
          schedules.network_name,schedules.database_name,schedules.database_user,schedules.password_secret_name,
          schedules.database_host,schedules.database_port,schedules.interval_minutes,schedules.retention_count,
          schedules.destination_type,schedules.destination_config_cipher,schedules.enabled,schedules.next_run_at::text,
          COALESCE(schedules.last_run_at::text,''),schedules.created_at::text,schedules.updated_at::text,
          runs.id,runs.schedule_id,runs.stack_id,runs.status,runs.object_key,runs.local_path,runs.size_bytes,
          runs.checksum_sha256,runs.output,runs.error_message,runs.started_at::text,COALESCE(runs.finished_at::text,'')`).Scan(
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
	if err != nil {
		return BackupSchedule{}, BackupRun{}, false, err
	}
	if err := appendOutboxEventTx(ctx, tx, "backup.started", "resource_backup_run", strconv.FormatInt(run.ID, 10), map[string]any{
		"stackId": schedule.StackID, "scheduleId": schedule.ID, "runId": run.ID, "engine": schedule.Engine,
	}); err != nil {
		return BackupSchedule{}, BackupRun{}, false, err
	}
	if err := tx.Commit(ctx); err != nil {
		return BackupSchedule{}, BackupRun{}, false, err
	}
	return schedule, run, true, nil
}

func (r *Repository) FinishBackupRun(ctx context.Context, schedule BackupSchedule, run BackupRun, status, objectKey, localPath string, size int64, checksum, output, errorMessage string) error {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if _, err := tx.Exec(ctx, `
UPDATE resource_backup_runs SET status=$2,object_key=$3,local_path=$4,size_bytes=$5,checksum_sha256=$6,
  output=$7,error_message=$8,finished_at=NOW() WHERE id=$1 AND status='running'`,
		run.ID, status, objectKey, localPath, size, checksum, output, errorMessage); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `UPDATE resource_backup_schedules SET claimed_at=NULL,updated_at=NOW() WHERE id=$1`, schedule.ID); err != nil {
		return err
	}
	eventType := "backup." + status
	if err := appendOutboxEventTx(ctx, tx, eventType, "resource_backup_run", strconv.FormatInt(run.ID, 10), map[string]any{
		"stackId": schedule.StackID, "scheduleId": schedule.ID, "runId": run.ID,
		"engine": schedule.Engine, "status": status, "objectKey": objectKey, "sizeBytes": size,
	}); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (r *Repository) SuccessfulBackupArtifacts(ctx context.Context, scheduleID int64) ([]BackupRun, error) {
	rows, err := r.pool.Query(ctx, `
SELECT id,schedule_id,stack_id,status,object_key,local_path,size_bytes,checksum_sha256,
       output,error_message,started_at::text,COALESCE(finished_at::text,'')
FROM resource_backup_runs WHERE schedule_id=$1 AND status='succeeded' ORDER BY started_at DESC,id DESC`, scheduleID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := make([]BackupRun, 0)
	for rows.Next() {
		var item BackupRun
		if err := rows.Scan(&item.ID, &item.ScheduleID, &item.StackID, &item.Status, &item.ObjectKey,
			&item.LocalPath, &item.SizeBytes, &item.ChecksumSHA256, &item.Output, &item.ErrorMessage,
			&item.StartedAt, &item.FinishedAt); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func appendOutboxEventTx(ctx context.Context, tx pgx.Tx, eventType, aggregateType, aggregateID string, payload map[string]any) error {
	data, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `
INSERT INTO event_outbox(event_type,aggregate_type,aggregate_id,payload)
VALUES($1,$2,$3,$4::jsonb)`, eventType, aggregateType, aggregateID, string(data))
	return err
}

func scanBackupSchedule(row rowScanner, item *BackupSchedule) error {
	return row.Scan(&item.ID, &item.StackID, &item.StorageProfileID, &item.StackKey, &item.Name, &item.Engine,
		&item.ServiceName, &item.NetworkName, &item.DatabaseName, &item.DatabaseUser,
		&item.PasswordSecretName, &item.DatabaseHost, &item.DatabasePort,
		&item.IntervalMinutes, &item.RetentionCount, &item.DestinationType,
		&item.DestinationCipher, &item.Enabled, &item.NextRunAt, &item.LastRunAt,
		&item.CreatedAt, &item.UpdatedAt)
}

func eventMatches(patterns []string, eventType string) bool {
	for _, pattern := range patterns {
		pattern = strings.TrimSpace(pattern)
		if pattern == "*" || pattern == eventType {
			return true
		}
		if strings.HasSuffix(pattern, ".*") && strings.HasPrefix(eventType, strings.TrimSuffix(pattern, "*")) {
			return true
		}
	}
	return false
}

func payloadInt64(payload map[string]any, key string) int64 {
	value := payload[key]
	switch current := value.(type) {
	case float64:
		return int64(current)
	case int64:
		return current
	case int:
		return int64(current)
	case json.Number:
		result, _ := current.Int64()
		return result
	case string:
		result, _ := strconv.ParseInt(current, 10, 64)
		return result
	default:
		return 0
	}
}

var _ = fmt.Sprintf

package stacks

import (
	"context"
	"errors"
	"fmt"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
)

func (r *Repository) UpsertPreviewPolicy(ctx context.Context, item PreviewPolicy) (PreviewPolicy, error) {
	err := r.pool.QueryRow(ctx, `
INSERT INTO stack_preview_policies(
 stack_id,enabled,provider,hook_token_hash,webhook_secret_cipher,domain_suffix,service_name,target_port,
 published_port_env,ttl_minutes,max_previews,allow_forks,secret_policy,callback_url,callback_secret_cipher,created_by)
VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,NULLIF($15,''::bytea),$16)
ON CONFLICT(stack_id) DO UPDATE SET
 enabled=EXCLUDED.enabled,provider=EXCLUDED.provider,hook_token_hash=EXCLUDED.hook_token_hash,
 webhook_secret_cipher=EXCLUDED.webhook_secret_cipher,domain_suffix=EXCLUDED.domain_suffix,
 service_name=EXCLUDED.service_name,target_port=EXCLUDED.target_port,published_port_env=EXCLUDED.published_port_env,
 ttl_minutes=EXCLUDED.ttl_minutes,max_previews=EXCLUDED.max_previews,allow_forks=EXCLUDED.allow_forks,
 secret_policy=EXCLUDED.secret_policy,callback_url=EXCLUDED.callback_url,
 callback_secret_cipher=EXCLUDED.callback_secret_cipher,updated_at=NOW()
RETURNING stack_id,enabled,provider,hook_token_hash,webhook_secret_cipher,domain_suffix,service_name,target_port,
 published_port_env,ttl_minutes,max_previews,allow_forks,secret_policy,callback_url,
 COALESCE(callback_secret_cipher,''::bytea),COALESCE(created_by,0),created_at::text,updated_at::text`,
		item.StackID, item.Enabled, item.Provider, item.HookTokenHash, item.WebhookSecretCipher,
		item.DomainSuffix, item.ServiceName, item.TargetPort, item.PublishedPortEnv, item.TTLMinutes,
		item.MaxPreviews, item.AllowForks, item.SecretPolicy, item.CallbackURL, item.CallbackSecretCipher,
		item.CreatedBy).Scan(&item.StackID, &item.Enabled, &item.Provider, &item.HookTokenHash,
		&item.WebhookSecretCipher, &item.DomainSuffix, &item.ServiceName, &item.TargetPort,
		&item.PublishedPortEnv, &item.TTLMinutes, &item.MaxPreviews, &item.AllowForks,
		&item.SecretPolicy, &item.CallbackURL, &item.CallbackSecretCipher, &item.CreatedBy,
		&item.CreatedAt, &item.UpdatedAt)
	return item, err
}

func (r *Repository) PreviewPolicy(ctx context.Context, stackID int64) (PreviewPolicy, bool, error) {
	item, err := scanPreviewPolicy(r.pool.QueryRow(ctx, `
SELECT stack_id,enabled,provider,hook_token_hash,webhook_secret_cipher,domain_suffix,service_name,target_port,
 published_port_env,ttl_minutes,max_previews,allow_forks,secret_policy,callback_url,
 COALESCE(callback_secret_cipher,''::bytea),COALESCE(created_by,0),created_at::text,updated_at::text
FROM stack_preview_policies WHERE stack_id=$1`, stackID))
	if errors.Is(err, pgx.ErrNoRows) {
		return PreviewPolicy{}, false, nil
	}
	return item, err == nil, err
}

func (r *Repository) FindPreviewPolicyByToken(ctx context.Context, tokenHash string) (PreviewPolicy, bool, error) {
	item, err := scanPreviewPolicy(r.pool.QueryRow(ctx, `
SELECT stack_id,enabled,provider,hook_token_hash,webhook_secret_cipher,domain_suffix,service_name,target_port,
 published_port_env,ttl_minutes,max_previews,allow_forks,secret_policy,callback_url,
 COALESCE(callback_secret_cipher,''::bytea),COALESCE(created_by,0),created_at::text,updated_at::text
FROM stack_preview_policies WHERE hook_token_hash=$1`, tokenHash))
	if errors.Is(err, pgx.ErrNoRows) {
		return PreviewPolicy{}, false, nil
	}
	return item, err == nil, err
}

func scanPreviewPolicy(row rowScanner) (PreviewPolicy, error) {
	var item PreviewPolicy
	err := row.Scan(&item.StackID, &item.Enabled, &item.Provider, &item.HookTokenHash,
		&item.WebhookSecretCipher, &item.DomainSuffix, &item.ServiceName, &item.TargetPort,
		&item.PublishedPortEnv, &item.TTLMinutes, &item.MaxPreviews, &item.AllowForks,
		&item.SecretPolicy, &item.CallbackURL, &item.CallbackSecretCipher, &item.CreatedBy,
		&item.CreatedAt, &item.UpdatedAt)
	return item, err
}

func (r *Repository) PreviewEnvironments(ctx context.Context, stackID int64, limit int) ([]PreviewEnvironment, error) {
	limit = min(max(limit, 1), 200)
	rows, err := r.pool.Query(ctx, `
SELECT id,policy_stack_id,COALESCE(preview_stack_id,0),COALESCE(managed_environment_id,0),external_id,
 environment_key,source_revision,source_namespace,forked,domain,published_port,status,last_error,callback_status,
 expires_at::text,COALESCE(closed_at::text,''),created_at::text,updated_at::text
FROM stack_preview_environments WHERE policy_stack_id=$1 ORDER BY updated_at DESC,id DESC LIMIT $2`, stackID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := make([]PreviewEnvironment, 0)
	for rows.Next() {
		item, err := scanPreviewEnvironment(rows)
		if err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func (r *Repository) EnqueuePreview(ctx context.Context, policy PreviewPolicy, externalID, environmentKey, revision, namespace string, forked, closing bool) (PreviewEnvironment, bool, error) {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return PreviewEnvironment{}, false, err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	var projectMax int
	if err = tx.QueryRow(ctx, `
SELECT stacks.project_id,projects.max_previews
FROM docker_stacks stacks JOIN managed_projects projects ON projects.id=stacks.project_id
WHERE stacks.id=$1 FOR UPDATE OF projects`, policy.StackID).Scan(new(int64), &projectMax); err != nil {
		return PreviewEnvironment{}, false, err
	}
	var existingID int64
	err = tx.QueryRow(ctx, `SELECT id FROM stack_preview_environments WHERE policy_stack_id=$1 AND external_id=$2 FOR UPDATE`, policy.StackID, externalID).Scan(&existingID)
	if err == nil {
		status := "queued"
		if closing {
			status = "closing"
		}
		item, err := scanPreviewEnvironment(tx.QueryRow(ctx, `
UPDATE stack_preview_environments SET source_revision=$3,source_namespace=$4,forked=$5,status=$6,
 last_error='',callback_status='pending',expires_at=NOW()+make_interval(mins=>$7),next_check_at=NOW(),claimed_at=NULL,updated_at=NOW()
WHERE policy_stack_id=$1 AND external_id=$2
RETURNING id,policy_stack_id,COALESCE(preview_stack_id,0),COALESCE(managed_environment_id,0),external_id,
 environment_key,source_revision,source_namespace,forked,domain,published_port,status,last_error,callback_status,
 expires_at::text,COALESCE(closed_at::text,''),created_at::text,updated_at::text`,
			policy.StackID, externalID, revision, namespace, forked, status, policy.TTLMinutes))
		if err != nil {
			return PreviewEnvironment{}, false, err
		}
		if err = appendOutboxEventTx(ctx, tx, "preview."+status, "stack_preview_environment", strconv.FormatInt(item.ID, 10), map[string]any{
			"baseStackId": policy.StackID, "previewId": item.ID, "externalId": externalID, "revision": revision,
		}); err != nil {
			return PreviewEnvironment{}, false, err
		}
		if err = tx.Commit(ctx); err != nil {
			return PreviewEnvironment{}, false, err
		}
		return item, true, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return PreviewEnvironment{}, false, err
	}
	if closing {
		return PreviewEnvironment{}, false, pgx.ErrNoRows
	}
	if forked && !policy.AllowForks {
		return PreviewEnvironment{}, false, fmt.Errorf("fork preview is not allowed")
	}
	var active int
	if err = tx.QueryRow(ctx, `
SELECT COUNT(*) FROM stack_preview_environments WHERE policy_stack_id=$1 AND status NOT IN ('closed','expired')`, policy.StackID).Scan(&active); err != nil {
		return PreviewEnvironment{}, false, err
	}
	maximum := min(policy.MaxPreviews, projectMax)
	if active >= maximum {
		return PreviewEnvironment{}, false, fmt.Errorf("preview quota exceeded")
	}
	if _, err = tx.Exec(ctx, `SELECT pg_advisory_xact_lock(734615921)`); err != nil {
		return PreviewEnvironment{}, false, err
	}
	var port int
	if err = tx.QueryRow(ctx, `
SELECT candidate FROM generate_series(30000,49999) candidate
WHERE NOT EXISTS(SELECT 1 FROM stack_preview_environments WHERE published_port=candidate)
ORDER BY candidate LIMIT 1`).Scan(&port); err != nil {
		return PreviewEnvironment{}, false, fmt.Errorf("allocate preview port: %w", err)
	}
	domain := ""
	if policy.DomainSuffix != "" {
		domain = environmentKey + "." + policy.DomainSuffix
	}
	item, err := scanPreviewEnvironment(tx.QueryRow(ctx, `
INSERT INTO stack_preview_environments(
 policy_stack_id,external_id,environment_key,source_revision,source_namespace,forked,domain,published_port,
 status,expires_at,next_check_at)
VALUES($1,$2,$3,$4,$5,$6,$7,$8,'queued',NOW()+make_interval(mins=>$9),NOW())
RETURNING id,policy_stack_id,COALESCE(preview_stack_id,0),COALESCE(managed_environment_id,0),external_id,
 environment_key,source_revision,source_namespace,forked,domain,published_port,status,last_error,callback_status,
 expires_at::text,COALESCE(closed_at::text,''),created_at::text,updated_at::text`,
		policy.StackID, externalID, environmentKey, revision, namespace, forked, domain, port, policy.TTLMinutes))
	if err != nil {
		return PreviewEnvironment{}, false, err
	}
	if err = appendOutboxEventTx(ctx, tx, "preview.queued", "stack_preview_environment", strconv.FormatInt(item.ID, 10), map[string]any{
		"baseStackId": policy.StackID, "previewId": item.ID, "externalId": externalID,
		"revision": revision, "domain": domain, "publishedPort": port,
	}); err != nil {
		return PreviewEnvironment{}, false, err
	}
	if err = tx.Commit(ctx); err != nil {
		return PreviewEnvironment{}, false, err
	}
	return item, true, nil
}

func (r *Repository) ClaimPreviewWork(ctx context.Context) (PreviewPolicy, PreviewEnvironment, bool, error) {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return PreviewPolicy{}, PreviewEnvironment{}, false, err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	item, err := scanPreviewEnvironment(tx.QueryRow(ctx, `
WITH candidate AS (
 SELECT id FROM stack_preview_environments
 WHERE claimed_at IS NULL AND (
   (status IN ('queued','building','deploying','closing') AND next_check_at<=NOW()) OR
   (status IN ('ready','failed') AND expires_at<=NOW())
 ) ORDER BY next_check_at,id FOR UPDATE SKIP LOCKED LIMIT 1
)
UPDATE stack_preview_environments previews SET
 claimed_at=NOW(),attempts=attempts+1,
 status=CASE WHEN previews.status IN ('ready','failed') AND previews.expires_at<=NOW() THEN 'closing' ELSE previews.status END,
 updated_at=NOW()
FROM candidate WHERE previews.id=candidate.id
RETURNING previews.id,previews.policy_stack_id,COALESCE(previews.preview_stack_id,0),COALESCE(previews.managed_environment_id,0),
 previews.external_id,previews.environment_key,previews.source_revision,previews.source_namespace,previews.forked,
 previews.domain,previews.published_port,previews.status,previews.last_error,previews.callback_status,
 previews.expires_at::text,COALESCE(previews.closed_at::text,''),previews.created_at::text,previews.updated_at::text`))
	if errors.Is(err, pgx.ErrNoRows) {
		return PreviewPolicy{}, PreviewEnvironment{}, false, nil
	}
	if err != nil {
		return PreviewPolicy{}, PreviewEnvironment{}, false, err
	}
	policy, err := scanPreviewPolicy(tx.QueryRow(ctx, `
SELECT stack_id,enabled,provider,hook_token_hash,webhook_secret_cipher,domain_suffix,service_name,target_port,
 published_port_env,ttl_minutes,max_previews,allow_forks,secret_policy,callback_url,
 COALESCE(callback_secret_cipher,''::bytea),COALESCE(created_by,0),created_at::text,updated_at::text
FROM stack_preview_policies WHERE stack_id=$1`, item.PolicyStackID))
	if err != nil {
		return PreviewPolicy{}, PreviewEnvironment{}, false, err
	}
	if err = tx.Commit(ctx); err != nil {
		return PreviewPolicy{}, PreviewEnvironment{}, false, err
	}
	return policy, item, true, nil
}

func scanPreviewEnvironment(row rowScanner) (PreviewEnvironment, error) {
	var item PreviewEnvironment
	err := row.Scan(&item.ID, &item.PolicyStackID, &item.PreviewStackID, &item.ManagedEnvironmentID,
		&item.ExternalID, &item.EnvironmentKey, &item.SourceRevision, &item.SourceNamespace,
		&item.Forked, &item.Domain, &item.PublishedPort, &item.Status, &item.LastError,
		&item.CallbackStatus, &item.ExpiresAt, &item.ClosedAt, &item.CreatedAt, &item.UpdatedAt)
	return item, err
}

func (r *Repository) SetPreviewResources(ctx context.Context, previewID, environmentID, stackID int64, status string, delay time.Duration) error {
	_, err := r.pool.Exec(ctx, `
UPDATE stack_preview_environments SET managed_environment_id=NULLIF($2,0),preview_stack_id=NULLIF($3,0),status=$4,
 next_check_at=NOW()+$5::interval,claimed_at=NULL,last_error='',updated_at=NOW() WHERE id=$1`,
		previewID, environmentID, stackID, status, pgInterval(delay))
	return err
}

func (r *Repository) ReleasePreview(ctx context.Context, previewID int64, status, message string, delay time.Duration) error {
	_, err := r.pool.Exec(ctx, `
UPDATE stack_preview_environments SET status=$2,last_error=$3,next_check_at=NOW()+$4::interval,
 claimed_at=NULL,updated_at=NOW() WHERE id=$1`, previewID, status, truncateRunes(message, 4000), pgInterval(delay))
	return err
}

func (r *Repository) FinishPreview(ctx context.Context, previewID int64, status, callbackStatus, message string) error {
	_, err := r.pool.Exec(ctx, `
UPDATE stack_preview_environments SET status=$2::varchar,callback_status=$3,last_error=$4,claimed_at=NULL,
 next_check_at=NOW(),closed_at=CASE WHEN $2::varchar IN ('closed','expired') THEN NOW() ELSE closed_at END,updated_at=NOW()
WHERE id=$1`, previewID, status, callbackStatus, truncateRunes(message, 4000))
	return err
}

func (r *Repository) UpdatePreviewCallback(ctx context.Context, previewID int64, status string) error {
	_, err := r.pool.Exec(ctx, `UPDATE stack_preview_environments SET callback_status=$2,updated_at=NOW() WHERE id=$1`, previewID, status)
	return err
}

func (r *Repository) EnsurePreviewEnvironment(ctx context.Context, projectID, actorID int64, key, name string) (Environment, error) {
	var item Environment
	err := r.pool.QueryRow(ctx, `
INSERT INTO managed_environments(project_id,environment_key,display_name,kind,naming_prefix,max_resources,ephemeral,created_by)
VALUES($1,$2,$3,'preview','',10,TRUE,$4)
ON CONFLICT(project_id,environment_key) DO UPDATE SET display_name=EXCLUDED.display_name,updated_at=NOW()
RETURNING id,project_id,(SELECT project_key FROM managed_projects WHERE id=$1),environment_key,display_name,kind,
 naming_prefix,max_resources,ephemeral,(SELECT COUNT(*) FROM docker_stacks WHERE environment_id=managed_environments.id),
 created_at::text,updated_at::text`, projectID, key, name, actorID).Scan(
		&item.ID, &item.ProjectID, &item.ProjectKey, &item.Key, &item.Name, &item.Kind,
		&item.NamingPrefix, &item.MaxResources, &item.Ephemeral, &item.ResourceCount,
		&item.CreatedAt, &item.UpdatedAt)
	return item, err
}

func (r *Repository) FindPreviewStack(ctx context.Context, parentID int64, previewKey string) (Stack, bool, error) {
	var id int64
	err := r.pool.QueryRow(ctx, `SELECT id FROM docker_stacks WHERE parent_stack_id=$1 AND preview_key=$2`, parentID, previewKey).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return Stack{}, false, nil
	}
	if err != nil {
		return Stack{}, false, err
	}
	return r.Find(ctx, id)
}

func (r *Repository) DeleteManagedEnvironment(ctx context.Context, id int64) error {
	result, err := r.pool.Exec(ctx, `
DELETE FROM managed_environments environments WHERE environments.id=$1 AND environments.ephemeral=TRUE
 AND NOT EXISTS(SELECT 1 FROM docker_stacks stacks WHERE stacks.environment_id=environments.id)`, id)
	if err != nil {
		return err
	}
	if result.RowsAffected() == 0 {
		return fmt.Errorf("preview environment is still in use")
	}
	return nil
}

func pgInterval(value time.Duration) string {
	if value < 0 {
		value = 0
	}
	return fmt.Sprintf("%f seconds", value.Seconds())
}

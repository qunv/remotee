package stacks

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/qunv/remotee/internal/access"
)

func (r *Repository) ProjectByKey(ctx context.Context, key string, userID int64, globalAdmin bool) (Project, bool, error) {
	var item Project
	var role string
	err := r.pool.QueryRow(ctx, `
SELECT projects.id,projects.project_key,projects.display_name,projects.description,
 projects.max_environments,projects.max_resources,projects.max_previews,
 CASE WHEN $3 THEN 'admin' ELSE members.role END,
 projects.created_at::text,projects.updated_at::text
FROM managed_projects projects
LEFT JOIN project_members members ON members.project_id=projects.id AND members.user_id=$2
WHERE projects.project_key=$1 AND ($3 OR members.user_id IS NOT NULL)`, key, userID, globalAdmin).Scan(
		&item.ID, &item.Key, &item.Name, &item.Description, &item.MaxEnvironments,
		&item.MaxResources, &item.MaxPreviews, &role, &item.CreatedAt, &item.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return Project{}, false, nil
	}
	if err != nil {
		return Project{}, false, err
	}
	item.Role, _ = access.ParseRole(role)
	return item, true, nil
}

func (r *Repository) ProjectStacks(ctx context.Context, projectID int64) ([]Stack, error) {
	rows, err := r.pool.Query(ctx, `
SELECT stacks.id,stacks.project_id,stacks.environment_id,stacks.server_id,COALESCE(stacks.parent_stack_id,0),stacks.preview_key,
 stacks.stack_key,stacks.display_name,stacks.description,
 COALESCE(stacks.current_version_id,0),COALESCE(stacks.deployed_version_id,0),
 COALESCE(version.version_number,0),''::text,'{}'::text,'{}'::text,
 COALESCE(version.config_json::text,'{}'),COALESCE(version.note,''),
 COALESCE(users.display_name,'Người dùng đã xoá'),stacks.created_at::text,stacks.updated_at::text
FROM docker_stacks stacks
LEFT JOIN docker_stack_versions version ON version.id=stacks.current_version_id
LEFT JOIN app_users users ON users.id=stacks.created_by
WHERE stacks.project_id=$1 ORDER BY lower(stacks.display_name),stacks.id`, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := make([]Stack, 0)
	for rows.Next() {
		item, err := scanStack(rows)
		if err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func (r *Repository) ProjectStackByKey(ctx context.Context, projectID int64, key string) (Stack, bool, error) {
	var id int64
	err := r.pool.QueryRow(ctx, `SELECT id FROM docker_stacks WHERE project_id=$1 AND stack_key=$2`, projectID, key).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return Stack{}, false, nil
	}
	if err != nil {
		return Stack{}, false, err
	}
	return r.Find(ctx, id)
}

func (r *Repository) EnqueueExternalDeployment(ctx context.Context, stackID, versionID int64, action string, actorID int64, namespace, idempotencyKey, requestID string) (Deployment, bool, error) {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return Deployment{}, false, err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	item, created, err := enqueueExternalDeploymentTx(ctx, tx, stackID, versionID, action, actorID, namespace, idempotencyKey, requestID, 0, 1)
	if err != nil {
		return Deployment{}, false, err
	}
	if created {
		if err := appendDeploymentEvent(ctx, tx, item, "deployment.queued", map[string]any{"apiVersion": "v1"}); err != nil {
			return Deployment{}, false, err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return Deployment{}, false, err
	}
	return item, created, nil
}

func enqueueExternalDeploymentTx(ctx context.Context, tx pgx.Tx, stackID, versionID int64, action string, actorID int64, namespace, idempotencyKey, requestID string, parentID int64, attempt int) (Deployment, bool, error) {
	var item Deployment
	err := scanDeploymentState(tx.QueryRow(ctx, `
INSERT INTO docker_stack_deployments(
 stack_id,version_id,action,status,actor_id,idempotency_namespace,idempotency_key,request_id,parent_deployment_id,attempt)
VALUES($1,NULLIF($2,0),$3,'queued',$4,$5,$6,$7,NULLIF($8,0),$9)
ON CONFLICT (stack_id,idempotency_namespace,idempotency_key)
 WHERE idempotency_namespace<>'' AND idempotency_key<>'' DO NOTHING
RETURNING id,stack_id,COALESCE(version_id,0),COALESCE(parent_deployment_id,0),attempt,
 action,status,output,error_message,idempotency_key,request_id,
 started_at::text,COALESCE(claimed_at::text,''),COALESCE(finished_at::text,''),COALESCE(cancel_requested_at::text,'')`,
		stackID, versionID, action, actorID, namespace, idempotencyKey, requestID, parentID, attempt), &item)
	if err == nil {
		return item, true, nil
	}
	if !errors.Is(err, pgx.ErrNoRows) {
		return Deployment{}, false, err
	}
	err = scanDeploymentState(tx.QueryRow(ctx, `
SELECT id,stack_id,COALESCE(version_id,0),COALESCE(parent_deployment_id,0),attempt,
 action,status,output,error_message,idempotency_key,request_id,
 started_at::text,COALESCE(claimed_at::text,''),COALESCE(finished_at::text,''),COALESCE(cancel_requested_at::text,'')
FROM docker_stack_deployments
WHERE stack_id=$1 AND idempotency_namespace=$2 AND idempotency_key=$3`, stackID, namespace, idempotencyKey), &item)
	return item, false, err
}

func (r *Repository) RetryExternalDeployment(ctx context.Context, projectID, deploymentID, actorID int64, namespace, idempotencyKey, requestID string) (Deployment, bool, error) {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return Deployment{}, false, err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	var previous Deployment
	if err := scanDeploymentState(tx.QueryRow(ctx, `
SELECT deployments.id,deployments.stack_id,COALESCE(deployments.version_id,0),COALESCE(deployments.parent_deployment_id,0),deployments.attempt,
 deployments.action,deployments.status,deployments.output,deployments.error_message,deployments.idempotency_key,deployments.request_id,
 deployments.started_at::text,COALESCE(deployments.claimed_at::text,''),COALESCE(deployments.finished_at::text,''),COALESCE(deployments.cancel_requested_at::text,'')
FROM docker_stack_deployments deployments
JOIN docker_stacks stacks ON stacks.id=deployments.stack_id
WHERE deployments.id=$1 AND stacks.project_id=$2 FOR UPDATE`, deploymentID, projectID), &previous); err != nil {
		return Deployment{}, false, err
	}
	if previous.Status != "failed" && previous.Status != "cancelled" {
		return Deployment{}, false, fmt.Errorf("only failed or cancelled deployments can be retried")
	}
	item, created, err := enqueueExternalDeploymentTx(ctx, tx, previous.StackID, previous.VersionID, previous.Action,
		actorID, namespace, idempotencyKey, requestID, previous.ID, previous.Attempt+1)
	if err != nil {
		return Deployment{}, false, err
	}
	if created {
		if err := appendDeploymentEvent(ctx, tx, item, "deployment.queued", map[string]any{"retryOf": previous.ID, "apiVersion": "v1"}); err != nil {
			return Deployment{}, false, err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return Deployment{}, false, err
	}
	return item, created, nil
}

func (r *Repository) ProjectDeployment(ctx context.Context, projectID, deploymentID int64) (Deployment, bool, error) {
	var item Deployment
	err := r.pool.QueryRow(ctx, `
SELECT deployments.id,deployments.stack_id,COALESCE(deployments.version_id,0),COALESCE(versions.version_number,0),
 COALESCE(deployments.parent_deployment_id,0),deployments.attempt,deployments.action,deployments.status,
 deployments.output,deployments.error_message,deployments.idempotency_key,deployments.request_id,
 deployments.source_type,deployments.source_revision,deployments.source_author,deployments.source_message,
 COALESCE(NULLIF(users.display_name,''),users.username,''),deployments.started_at::text,
 COALESCE(deployments.claimed_at::text,''),COALESCE(deployments.finished_at::text,''),
 COALESCE(deployments.cancel_requested_at::text,''),GREATEST(0,FLOOR(EXTRACT(EPOCH FROM (
 COALESCE(deployments.finished_at,NOW())-COALESCE(deployments.claimed_at,deployments.started_at)))*1000))::bigint
FROM docker_stack_deployments deployments
JOIN docker_stacks stacks ON stacks.id=deployments.stack_id AND stacks.project_id=$1
LEFT JOIN docker_stack_versions versions ON versions.id=deployments.version_id
LEFT JOIN app_users users ON users.id=deployments.actor_id
WHERE deployments.id=$2`, projectID, deploymentID).Scan(
		&item.ID, &item.StackID, &item.VersionID, &item.VersionNumber, &item.ParentID, &item.Attempt,
		&item.Action, &item.Status, &item.Output, &item.ErrorMessage, &item.IdempotencyKey, &item.RequestID,
		&item.SourceType, &item.SourceRevision, &item.SourceAuthor, &item.SourceMessage, &item.ActorName,
		&item.StartedAt, &item.ClaimedAt, &item.FinishedAt, &item.CancelRequested, &item.DurationMS,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return Deployment{}, false, nil
	}
	return item, err == nil, err
}

func (r *Repository) RecordExternalRequest(ctx context.Context, tokenID, actorID, projectID, stackID int64, requestID, idempotencyKey, operation, method, path string, responseStatus int, resourceType, resourceID string) error {
	_, err := r.pool.Exec(ctx, `
INSERT INTO external_api_requests(token_id,actor_id,project_id,stack_id,request_id,idempotency_key,
 operation,method,path,response_status,resource_type,resource_id)
VALUES(NULLIF($1,0),NULLIF($2,0),NULLIF($3,0),NULLIF($4,0),$5,$6,$7,$8,$9,$10,$11,$12)`,
		tokenID, actorID, projectID, stackID, requestID, idempotencyKey, operation, method, path,
		responseStatus, resourceType, resourceID)
	return err
}

func (r *Repository) FindStackByKey(ctx context.Context, key string) (Stack, bool, error) {
	var id int64
	err := r.pool.QueryRow(ctx, `SELECT id FROM docker_stacks WHERE stack_key=$1`, key).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return Stack{}, false, nil
	}
	if err != nil {
		return Stack{}, false, err
	}
	return r.Find(ctx, id)
}

func (r *Repository) DeploymentByID(ctx context.Context, id int64) (ExternalDeployment, bool, error) {
	var item ExternalDeployment
	err := r.pool.QueryRow(ctx, `
SELECT deployments.id,deployments.stack_id,COALESCE(deployments.version_id,0),
 COALESCE(versions.version_number,0),COALESCE(deployments.parent_deployment_id,0),deployments.attempt,
 deployments.action,deployments.status,deployments.output,deployments.error_message,deployments.idempotency_key,
 deployments.request_id,deployments.source_type,deployments.source_revision,deployments.source_author,
 deployments.source_message,COALESCE(NULLIF(users.display_name,''),users.username,''),
 deployments.started_at::text,COALESCE(deployments.claimed_at::text,''),COALESCE(deployments.finished_at::text,''),
 COALESCE(deployments.cancel_requested_at::text,''),GREATEST(0,FLOOR(EXTRACT(EPOCH FROM (
 COALESCE(deployments.finished_at,NOW())-COALESCE(deployments.claimed_at,deployments.started_at)))*1000))::bigint,
 stacks.stack_key,stacks.display_name,projects.id,projects.project_key,projects.display_name,
 environments.id,environments.environment_key,environments.display_name,
 servers.id,servers.server_key,servers.display_name
FROM docker_stack_deployments deployments
JOIN docker_stacks stacks ON stacks.id=deployments.stack_id
JOIN managed_projects projects ON projects.id=stacks.project_id
JOIN managed_environments environments ON environments.id=stacks.environment_id
JOIN managed_servers servers ON servers.id=stacks.server_id
LEFT JOIN docker_stack_versions versions ON versions.id=deployments.version_id
LEFT JOIN app_users users ON users.id=deployments.actor_id
WHERE deployments.id=$1`, id).Scan(
		&item.ID, &item.StackID, &item.VersionID, &item.VersionNumber, &item.ParentID, &item.Attempt,
		&item.Action, &item.Status, &item.Output, &item.ErrorMessage, &item.IdempotencyKey, &item.RequestID,
		&item.SourceType, &item.SourceRevision, &item.SourceAuthor, &item.SourceMessage, &item.ActorName,
		&item.StartedAt, &item.ClaimedAt, &item.FinishedAt, &item.CancelRequested, &item.DurationMS,
		&item.StackKey, &item.StackName, &item.ProjectID, &item.ProjectKey, &item.ProjectName,
		&item.EnvironmentID, &item.EnvironmentKey, &item.EnvironmentName,
		&item.ServerID, &item.ServerKey, &item.ServerName,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return ExternalDeployment{}, false, nil
	}
	return item, err == nil, err
}

func scanIntegrationProfile(row rowScanner) (IntegrationProfile, error) {
	var item IntegrationProfile
	var configJSON string
	err := row.Scan(&item.ID, &item.ProjectID, &item.ProjectKey, &item.ProjectName, &item.Key, &item.Name,
		&item.Kind, &configJSON, &item.CredentialsCipher, &item.Enabled, &item.ConnectionStatus,
		&item.LastError, &item.CreatedBy, &item.CreatedAt, &item.UpdatedAt)
	if err != nil {
		return IntegrationProfile{}, err
	}
	item.Config = map[string]any{}
	if err := json.Unmarshal([]byte(configJSON), &item.Config); err != nil {
		return IntegrationProfile{}, err
	}
	return item, nil
}

func (r *Repository) IntegrationProfiles(ctx context.Context, projectID int64) ([]IntegrationProfile, error) {
	rows, err := r.pool.Query(ctx, `
SELECT profiles.id,profiles.project_id,projects.project_key,projects.display_name,
 profiles.profile_key,profiles.display_name,profiles.provider_kind,profiles.config_json::text,
 profiles.credentials_cipher,profiles.enabled,profiles.connection_status,profiles.last_error,
 COALESCE(profiles.created_by,0),profiles.created_at::text,profiles.updated_at::text
FROM integration_profiles profiles JOIN managed_projects projects ON projects.id=profiles.project_id
WHERE profiles.project_id=$1 ORDER BY profiles.provider_kind,lower(profiles.display_name),profiles.id`, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := make([]IntegrationProfile, 0)
	for rows.Next() {
		item, err := scanIntegrationProfile(rows)
		if err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func (r *Repository) IntegrationProfile(ctx context.Context, id int64) (IntegrationProfile, bool, error) {
	item, err := scanIntegrationProfile(r.pool.QueryRow(ctx, `
SELECT profiles.id,profiles.project_id,projects.project_key,projects.display_name,
 profiles.profile_key,profiles.display_name,profiles.provider_kind,profiles.config_json::text,
 profiles.credentials_cipher,profiles.enabled,profiles.connection_status,profiles.last_error,
 COALESCE(profiles.created_by,0),profiles.created_at::text,profiles.updated_at::text
FROM integration_profiles profiles JOIN managed_projects projects ON projects.id=profiles.project_id
WHERE profiles.id=$1`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return IntegrationProfile{}, false, nil
	}
	return item, err == nil, err
}

func (r *Repository) UpsertIntegrationProfile(ctx context.Context, item IntegrationProfile) (IntegrationProfile, error) {
	configJSON, err := json.Marshal(item.Config)
	if err != nil {
		return IntegrationProfile{}, err
	}
	if item.ID == 0 {
		return scanIntegrationProfile(r.pool.QueryRow(ctx, `
INSERT INTO integration_profiles(project_id,profile_key,display_name,provider_kind,config_json,credentials_cipher,enabled,connection_status,created_by)
VALUES($1,$2,$3,$4,$5::jsonb,$6,$7,CASE WHEN $7 THEN 'configured' ELSE 'disabled' END,$8)
RETURNING id,project_id,(SELECT project_key FROM managed_projects WHERE id=$1),(SELECT display_name FROM managed_projects WHERE id=$1),
 profile_key,display_name,provider_kind,config_json::text,credentials_cipher,enabled,connection_status,last_error,
 COALESCE(created_by,0),created_at::text,updated_at::text`, item.ProjectID, item.Key, item.Name, item.Kind,
			string(configJSON), item.CredentialsCipher, item.Enabled, item.CreatedBy))
	}
	return scanIntegrationProfile(r.pool.QueryRow(ctx, `
UPDATE integration_profiles SET profile_key=$3,display_name=$4,provider_kind=$5,config_json=$6::jsonb,
 credentials_cipher=$7,enabled=$8,connection_status=CASE WHEN $8 THEN CASE WHEN connection_status='disabled' THEN 'configured' ELSE connection_status END ELSE 'disabled' END,
 last_error='',updated_at=NOW()
WHERE id=$1 AND project_id=$2
RETURNING id,project_id,(SELECT project_key FROM managed_projects WHERE id=$2),(SELECT display_name FROM managed_projects WHERE id=$2),
 profile_key,display_name,provider_kind,config_json::text,credentials_cipher,enabled,connection_status,last_error,
 COALESCE(created_by,0),created_at::text,updated_at::text`, item.ID, item.ProjectID, item.Key, item.Name,
		item.Kind, string(configJSON), item.CredentialsCipher, item.Enabled))
}

func (r *Repository) DeleteIntegrationProfile(ctx context.Context, projectID, id int64) (bool, error) {
	result, err := r.pool.Exec(ctx, `DELETE FROM integration_profiles WHERE id=$1 AND project_id=$2`, id, projectID)
	return result.RowsAffected() == 1, err
}

func (r *Repository) CreateIntegrationConnectionState(ctx context.Context, profileID, userID int64, stateHash string) error {
	_, err := r.pool.Exec(ctx, `INSERT INTO integration_connection_states(profile_id,user_id,state_hash,expires_at) VALUES($1,$2,$3,NOW()+INTERVAL '10 minutes')`, profileID, userID, stateHash)
	return err
}

func (r *Repository) ConsumeIntegrationConnectionState(ctx context.Context, stateHash string) (IntegrationProfile, bool, error) {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return IntegrationProfile{}, false, err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	var profileID int64
	err = tx.QueryRow(ctx, `UPDATE integration_connection_states SET used_at=NOW() WHERE state_hash=$1 AND used_at IS NULL AND expires_at>NOW() RETURNING profile_id`, stateHash).Scan(&profileID)
	if errors.Is(err, pgx.ErrNoRows) {
		return IntegrationProfile{}, false, nil
	}
	if err != nil {
		return IntegrationProfile{}, false, err
	}
	item, err := scanIntegrationProfile(tx.QueryRow(ctx, `
SELECT profiles.id,profiles.project_id,projects.project_key,projects.display_name,
 profiles.profile_key,profiles.display_name,profiles.provider_kind,profiles.config_json::text,
 profiles.credentials_cipher,profiles.enabled,profiles.connection_status,profiles.last_error,
 COALESCE(profiles.created_by,0),profiles.created_at::text,profiles.updated_at::text
FROM integration_profiles profiles JOIN managed_projects projects ON projects.id=profiles.project_id WHERE profiles.id=$1`, profileID))
	if err != nil {
		return IntegrationProfile{}, false, err
	}
	if err := tx.Commit(ctx); err != nil {
		return IntegrationProfile{}, false, err
	}
	return item, true, nil
}

func (r *Repository) CompleteIntegrationConnection(ctx context.Context, id int64, config map[string]any, credentialsCipher []byte, status, lastError string) error {
	configJSON, err := json.Marshal(config)
	if err != nil {
		return err
	}
	_, err = r.pool.Exec(ctx, `UPDATE integration_profiles SET config_json=$2::jsonb,credentials_cipher=$3,connection_status=$4,last_error=$5,updated_at=NOW() WHERE id=$1`,
		id, string(configJSON), credentialsCipher, status, lastError)
	return err
}

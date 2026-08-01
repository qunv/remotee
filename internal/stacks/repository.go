package stacks

import (
	"context"
	"errors"
	"fmt"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Repository struct {
	pool *pgxpool.Pool
	key  string
}

func NewRepository(pool *pgxpool.Pool, encryptionKey string) *Repository {
	return &Repository{pool: pool, key: encryptionKey}
}

func (r *Repository) List(ctx context.Context) ([]Stack, error) {
	return r.ListScoped(ctx, 0, true)
}

func (r *Repository) ListScoped(ctx context.Context, userID int64, globalAdmin bool) ([]Stack, error) {
	rows, err := r.pool.Query(ctx, `
SELECT stacks.id,stacks.project_id,stacks.environment_id,stacks.server_id,COALESCE(stacks.parent_stack_id,0),stacks.preview_key,
       stacks.stack_key,stacks.display_name,stacks.description,
       COALESCE(stacks.current_version_id,0),COALESCE(stacks.deployed_version_id,0),
       COALESCE(version.version_number,0),''::text,'{}'::text,'{}'::text,
       COALESCE(version.config_json::text,'{}'),COALESCE(version.note,''),
       COALESCE(users.display_name,'Người dùng đã xoá'),
       stacks.created_at::text,stacks.updated_at::text
FROM docker_stacks stacks
LEFT JOIN docker_stack_versions version ON version.id=stacks.current_version_id
LEFT JOIN app_users users ON users.id=stacks.created_by
LEFT JOIN project_members members ON members.project_id=stacks.project_id AND members.user_id=$1
WHERE $2 OR members.user_id IS NOT NULL
ORDER BY lower(stacks.display_name),stacks.id`, userID, globalAdmin)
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

func (r *Repository) Find(ctx context.Context, id int64) (Stack, bool, error) {
	row := r.pool.QueryRow(ctx, `
SELECT stacks.id,stacks.project_id,stacks.environment_id,stacks.server_id,COALESCE(stacks.parent_stack_id,0),stacks.preview_key,
       stacks.stack_key,stacks.display_name,stacks.description,
       COALESCE(stacks.current_version_id,0),COALESCE(stacks.deployed_version_id,0),
       COALESCE(version.version_number,0),COALESCE(version.compose_yaml,''),
       COALESCE(pgp_sym_decrypt(version.environment_cipher,$2),'{}'),
       COALESCE(pgp_sym_decrypt(version.secrets_cipher,$2),'{}'),
       COALESCE(version.config_json::text,'{}'),COALESCE(version.note,''),
       COALESCE(users.display_name,'Người dùng đã xoá'),
       stacks.created_at::text,stacks.updated_at::text
FROM docker_stacks stacks
LEFT JOIN docker_stack_versions version ON version.id=stacks.current_version_id
LEFT JOIN app_users users ON users.id=stacks.created_by
WHERE stacks.id=$1`, id, r.key)
	item, err := scanStack(row)
	if errors.Is(err, pgx.ErrNoRows) {
		return Stack{}, false, nil
	}
	return item, err == nil, err
}

func (r *Repository) Create(ctx context.Context, payload StackPayload, config map[string]any, actorID int64) (Stack, bool, error) {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return Stack{}, false, err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if payload.ProjectID <= 0 || payload.EnvironmentID <= 0 || payload.ServerID <= 0 {
		return Stack{}, false, fmt.Errorf("stack scope is required")
	}
	var projectMaximum, projectCount, environmentMaximum, environmentCount int
	if err = tx.QueryRow(ctx, `
SELECT projects.max_resources,(SELECT COUNT(*) FROM docker_stacks WHERE project_id=projects.id),
 environments.max_resources,(SELECT COUNT(*) FROM docker_stacks WHERE environment_id=environments.id)
FROM managed_projects projects
JOIN managed_environments environments ON environments.project_id=projects.id AND environments.id=$2
JOIN managed_servers servers ON servers.id=$3 AND servers.enabled=TRUE
WHERE projects.id=$1 FOR UPDATE OF projects,environments,servers`,
		payload.ProjectID, payload.EnvironmentID, payload.ServerID).Scan(
		&projectMaximum, &projectCount, &environmentMaximum, &environmentCount); err != nil {
		return Stack{}, false, err
	}
	if projectCount >= projectMaximum || environmentCount >= environmentMaximum {
		return Stack{}, false, fmt.Errorf("resource quota exceeded")
	}
	var stackID int64
	err = tx.QueryRow(ctx, `
INSERT INTO docker_stacks(project_id,environment_id,server_id,parent_stack_id,preview_key,stack_key,display_name,description,created_by)
VALUES($1,$2,$3,NULLIF($4,0),$5,$6,$7,$8,$9) ON CONFLICT(stack_key) DO NOTHING RETURNING id`,
		payload.ProjectID, payload.EnvironmentID, payload.ServerID, payload.ParentStackID, payload.PreviewKey,
		payload.Key, payload.Name, payload.Description, actorID).Scan(&stackID)
	if errors.Is(err, pgx.ErrNoRows) {
		return Stack{}, false, nil
	}
	if err != nil {
		return Stack{}, false, err
	}
	var versionID int64
	err = tx.QueryRow(ctx, `
INSERT INTO docker_stack_versions(
 stack_id,version_number,compose_yaml,environment_cipher,secrets_cipher,config_json,note,created_by)
VALUES($1,1,$2,
 pgp_sym_encrypt($3,$8,'cipher-algo=aes256,compress-algo=1'),
 pgp_sym_encrypt($4,$8,'cipher-algo=aes256,compress-algo=1'),$5::jsonb,$6,$7)
RETURNING id`, stackID, payload.ComposeYAML, objectJSON(payload.Environment), objectJSON(payload.Secrets),
		objectJSON(config), payload.Note, actorID, r.key).Scan(&versionID)
	if err != nil {
		return Stack{}, false, err
	}
	row := tx.QueryRow(ctx, `
WITH updated AS (
 UPDATE docker_stacks SET current_version_id=$2 WHERE id=$1 RETURNING *
)
SELECT updated.id,updated.project_id,updated.environment_id,updated.server_id,COALESCE(updated.parent_stack_id,0),updated.preview_key,
       updated.stack_key,updated.display_name,updated.description,
       updated.current_version_id,COALESCE(updated.deployed_version_id,0),
       version.version_number,version.compose_yaml,$3::text,$4::text,
       version.config_json::text,version.note,
       COALESCE(users.display_name,'Người dùng đã xoá'),
       updated.created_at::text,updated.updated_at::text
FROM updated JOIN docker_stack_versions version ON version.id=$2
LEFT JOIN app_users users ON users.id=updated.created_by`,
		stackID, versionID, objectJSON(payload.Environment), objectJSON(payload.Secrets))
	item, err := scanStack(row)
	if err != nil {
		return Stack{}, false, err
	}
	if err := tx.Commit(ctx); err != nil {
		return Stack{}, false, err
	}
	return item, true, nil
}

func (r *Repository) CreateVersion(ctx context.Context, stackID int64, payload StackPayload, config map[string]any, actorID int64) (Stack, bool, error) {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return Stack{}, false, err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	var lockedID int64
	if err := tx.QueryRow(ctx, `SELECT id FROM docker_stacks WHERE id=$1 FOR UPDATE`, stackID).Scan(&lockedID); errors.Is(err, pgx.ErrNoRows) {
		return Stack{}, false, nil
	} else if err != nil {
		return Stack{}, false, err
	}
	var nextNumber int
	if err := tx.QueryRow(ctx, `SELECT COALESCE(MAX(version_number),0)+1 FROM docker_stack_versions WHERE stack_id=$1`, stackID).Scan(&nextNumber); err != nil {
		return Stack{}, false, err
	}
	var versionID int64
	if err := tx.QueryRow(ctx, `
INSERT INTO docker_stack_versions(
 stack_id,version_number,compose_yaml,environment_cipher,secrets_cipher,config_json,note,created_by)
VALUES($1,$2,$3,
 pgp_sym_encrypt($4,$9,'cipher-algo=aes256,compress-algo=1'),
 pgp_sym_encrypt($5,$9,'cipher-algo=aes256,compress-algo=1'),$6::jsonb,$7,$8)
RETURNING id`, stackID, nextNumber, payload.ComposeYAML, objectJSON(payload.Environment), objectJSON(payload.Secrets),
		objectJSON(config), payload.Note, actorID, r.key).Scan(&versionID); err != nil {
		return Stack{}, false, err
	}
	if _, err := tx.Exec(ctx, `UPDATE docker_stacks SET display_name=$2,description=$3,current_version_id=$4 WHERE id=$1`,
		stackID, payload.Name, payload.Description, versionID); err != nil {
		return Stack{}, false, err
	}
	item, ok, err := findWith(ctx, tx, stackID, r.key)
	if err != nil || !ok {
		return Stack{}, ok, err
	}
	if err := tx.Commit(ctx); err != nil {
		return Stack{}, false, err
	}
	return item, true, nil
}

func (r *Repository) Versions(ctx context.Context, stackID int64) ([]Version, error) {
	rows, err := r.pool.Query(ctx, `
SELECT versions.id,versions.stack_id,versions.version_number,''::text,'{}'::text,'{}'::text,
       versions.config_json::text,versions.note,
       COALESCE(users.display_name,'Người dùng đã xoá'),versions.created_at::text
FROM docker_stack_versions versions
LEFT JOIN app_users users ON users.id=versions.created_by
WHERE versions.stack_id=$1 ORDER BY versions.version_number DESC`, stackID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := make([]Version, 0)
	for rows.Next() {
		var item Version
		var environmentJSON, secretsJSON, configJSON string
		if err := rows.Scan(&item.ID, &item.StackID, &item.VersionNumber, &item.ComposeYAML,
			&environmentJSON, &secretsJSON, &configJSON, &item.Note, &item.CreatedByName, &item.CreatedAt); err != nil {
			return nil, err
		}
		item.Environment = decodeStringObject(environmentJSON)
		item.Secrets = decodeStringObject(secretsJSON)
		item.Config = decodeObject(configJSON)
		items = append(items, item)
	}
	return items, rows.Err()
}

func (r *Repository) Activate(ctx context.Context, stackID, versionID int64) (Stack, bool, error) {
	row := r.pool.QueryRow(ctx, `
WITH selected AS (
 SELECT * FROM docker_stack_versions WHERE id=$2 AND stack_id=$1
), updated AS (
 UPDATE docker_stacks stacks SET current_version_id=selected.id
 FROM selected WHERE stacks.id=$1 RETURNING stacks.*
)
SELECT updated.id,updated.project_id,updated.environment_id,updated.server_id,COALESCE(updated.parent_stack_id,0),updated.preview_key,
       updated.stack_key,updated.display_name,updated.description,
       updated.current_version_id,COALESCE(updated.deployed_version_id,0),
       selected.version_number,selected.compose_yaml,
       pgp_sym_decrypt(selected.environment_cipher,$3),pgp_sym_decrypt(selected.secrets_cipher,$3),
       selected.config_json::text,selected.note,
       COALESCE(users.display_name,'Người dùng đã xoá'),
       updated.created_at::text,updated.updated_at::text
FROM updated JOIN selected ON selected.id=updated.current_version_id
LEFT JOIN app_users users ON users.id=updated.created_by`, stackID, versionID, r.key)
	item, err := scanStack(row)
	if errors.Is(err, pgx.ErrNoRows) {
		return Stack{}, false, nil
	}
	return item, err == nil, err
}

func (r *Repository) MarkDeployed(ctx context.Context, stackID, versionID int64) error {
	command, err := r.pool.Exec(ctx, `
UPDATE docker_stacks SET deployed_version_id=$2
WHERE id=$1 AND EXISTS(SELECT 1 FROM docker_stack_versions WHERE id=$2 AND stack_id=$1)`, stackID, versionID)
	if err != nil {
		return err
	}
	if command.RowsAffected() != 1 {
		return fmt.Errorf("stack version no longer exists")
	}
	return nil
}

func (r *Repository) Delete(ctx context.Context, stackID int64) (bool, error) {
	command, err := r.pool.Exec(ctx, `DELETE FROM docker_stacks WHERE id=$1`, stackID)
	return command.RowsAffected() == 1, err
}

type rowScanner interface {
	Scan(...any) error
}

type queryRower interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}

func findWith(ctx context.Context, query queryRower, id int64, key string) (Stack, bool, error) {
	item, err := scanStack(query.QueryRow(ctx, `
SELECT stacks.id,stacks.project_id,stacks.environment_id,stacks.server_id,COALESCE(stacks.parent_stack_id,0),stacks.preview_key,
       stacks.stack_key,stacks.display_name,stacks.description,
       COALESCE(stacks.current_version_id,0),COALESCE(stacks.deployed_version_id,0),
       COALESCE(version.version_number,0),COALESCE(version.compose_yaml,''),
       COALESCE(pgp_sym_decrypt(version.environment_cipher,$2),'{}'),
       COALESCE(pgp_sym_decrypt(version.secrets_cipher,$2),'{}'),
       COALESCE(version.config_json::text,'{}'),COALESCE(version.note,''),
       COALESCE(users.display_name,'Người dùng đã xoá'),stacks.created_at::text,stacks.updated_at::text
FROM docker_stacks stacks
LEFT JOIN docker_stack_versions version ON version.id=stacks.current_version_id
LEFT JOIN app_users users ON users.id=stacks.created_by WHERE stacks.id=$1`, id, key))
	if errors.Is(err, pgx.ErrNoRows) {
		return Stack{}, false, nil
	}
	return item, err == nil, err
}

func scanStack(row rowScanner) (Stack, error) {
	var item Stack
	var environmentJSON, secretsJSON, configJSON string
	err := row.Scan(&item.ID, &item.ProjectID, &item.EnvironmentID, &item.ServerID, &item.ParentStackID, &item.PreviewKey,
		&item.Key, &item.Name, &item.Description, &item.CurrentVersionID, &item.DeployedVersionID, &item.VersionNumber,
		&item.ComposeYAML, &environmentJSON, &secretsJSON, &configJSON,
		&item.Note, &item.CreatedByName, &item.CreatedAt, &item.UpdatedAt)
	if err != nil {
		return Stack{}, err
	}
	item.Environment = decodeStringObject(environmentJSON)
	item.Secrets = decodeStringObject(secretsJSON)
	item.Config = decodeObject(configJSON)
	return item, nil
}

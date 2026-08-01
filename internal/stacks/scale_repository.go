package stacks

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/qunv/remotee/internal/access"
)

var errProjectNeedsAdmin = errors.New("project must retain at least one admin")

func (r *Repository) Projects(ctx context.Context, userID int64, globalAdmin bool) ([]Project, error) {
	rows, err := r.pool.Query(ctx, `
SELECT projects.id,projects.project_key,projects.display_name,projects.description,
 projects.max_environments,projects.max_resources,projects.max_previews,
 CASE WHEN $2 THEN 'admin' ELSE members.role END,
 projects.created_at::text,projects.updated_at::text
FROM managed_projects projects
LEFT JOIN project_members members ON members.project_id=projects.id AND members.user_id=$1
WHERE $2 OR members.user_id IS NOT NULL
ORDER BY lower(projects.display_name),projects.id`, userID, globalAdmin)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := make([]Project, 0)
	for rows.Next() {
		var item Project
		var role string
		if err := rows.Scan(&item.ID, &item.Key, &item.Name, &item.Description, &item.MaxEnvironments,
			&item.MaxResources, &item.MaxPreviews, &role, &item.CreatedAt, &item.UpdatedAt); err != nil {
			return nil, err
		}
		item.Role, _ = access.ParseRole(role)
		items = append(items, item)
	}
	return items, rows.Err()
}

func (r *Repository) Environments(ctx context.Context, projectID, userID int64, globalAdmin bool) ([]Environment, error) {
	rows, err := r.pool.Query(ctx, `
SELECT environments.id,environments.project_id,projects.project_key,environments.environment_key,
 environments.display_name,environments.kind,environments.naming_prefix,environments.max_resources,
 environments.ephemeral,COUNT(stacks.id),environments.created_at::text,environments.updated_at::text
FROM managed_environments environments
JOIN managed_projects projects ON projects.id=environments.project_id
LEFT JOIN project_members members ON members.project_id=projects.id AND members.user_id=$2
LEFT JOIN docker_stacks stacks ON stacks.environment_id=environments.id
WHERE environments.project_id=$1 AND ($3 OR members.user_id IS NOT NULL)
GROUP BY environments.id,projects.project_key
ORDER BY CASE environments.kind WHEN 'production' THEN 0 WHEN 'staging' THEN 1 WHEN 'custom' THEN 2 ELSE 3 END,
 lower(environments.display_name),environments.id`, projectID, userID, globalAdmin)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := make([]Environment, 0)
	for rows.Next() {
		var item Environment
		if err := rows.Scan(&item.ID, &item.ProjectID, &item.ProjectKey, &item.Key, &item.Name, &item.Kind,
			&item.NamingPrefix, &item.MaxResources, &item.Ephemeral, &item.ResourceCount,
			&item.CreatedAt, &item.UpdatedAt); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func (r *Repository) Servers(ctx context.Context) ([]Server, error) {
	rows, err := r.pool.Query(ctx, `
SELECT id,server_key,display_name,server_type,endpoint,COALESCE(agent_token_cipher,''::bytea),enabled,
 concurrency_limit,timeout_seconds,health_status,health_message,COALESCE(last_checked_at::text,''),
 created_at::text,updated_at::text
FROM managed_servers ORDER BY CASE server_type WHEN 'local' THEN 0 ELSE 1 END,lower(display_name),id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := make([]Server, 0)
	for rows.Next() {
		item, err := scanServer(rows)
		if err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func (r *Repository) Server(ctx context.Context, id int64) (Server, bool, error) {
	item, err := scanServer(r.pool.QueryRow(ctx, `
SELECT id,server_key,display_name,server_type,endpoint,COALESCE(agent_token_cipher,''::bytea),enabled,
 concurrency_limit,timeout_seconds,health_status,health_message,COALESCE(last_checked_at::text,''),
 created_at::text,updated_at::text FROM managed_servers WHERE id=$1`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return Server{}, false, nil
	}
	return item, err == nil, err
}

func scanServer(row rowScanner) (Server, error) {
	var item Server
	err := row.Scan(&item.ID, &item.Key, &item.Name, &item.Type, &item.Endpoint, &item.AgentTokenCipher,
		&item.Enabled, &item.ConcurrencyLimit, &item.TimeoutSeconds, &item.HealthStatus,
		&item.HealthMessage, &item.LastCheckedAt, &item.CreatedAt, &item.UpdatedAt)
	return item, err
}

func (r *Repository) UpsertServer(ctx context.Context, item Server, actorID int64) (Server, error) {
	if item.ID == 0 {
		return scanServer(r.pool.QueryRow(ctx, `
INSERT INTO managed_servers(server_key,display_name,server_type,endpoint,agent_token_cipher,enabled,
 concurrency_limit,timeout_seconds,health_status,created_by)
VALUES($1,$2,$3,$4,NULLIF($5,''::bytea),$6,$7,$8,CASE WHEN $6 THEN 'unknown' ELSE 'disabled' END,$9)
RETURNING id,server_key,display_name,server_type,endpoint,COALESCE(agent_token_cipher,''::bytea),enabled,
 concurrency_limit,timeout_seconds,health_status,health_message,COALESCE(last_checked_at::text,''),created_at::text,updated_at::text`,
			item.Key, item.Name, item.Type, item.Endpoint, item.AgentTokenCipher, item.Enabled,
			item.ConcurrencyLimit, item.TimeoutSeconds, actorID))
	}
	return scanServer(r.pool.QueryRow(ctx, `
UPDATE managed_servers SET display_name=$2,endpoint=$3,agent_token_cipher=NULLIF($4,''::bytea),enabled=$5,
 concurrency_limit=$6,timeout_seconds=$7,
 health_status=CASE WHEN $5 THEN CASE WHEN enabled THEN health_status ELSE 'unknown' END ELSE 'disabled' END,
 updated_at=NOW()
WHERE id=$1 AND server_type='agent'
RETURNING id,server_key,display_name,server_type,endpoint,COALESCE(agent_token_cipher,''::bytea),enabled,
 concurrency_limit,timeout_seconds,health_status,health_message,COALESCE(last_checked_at::text,''),created_at::text,updated_at::text`,
		item.ID, item.Name, item.Endpoint, item.AgentTokenCipher, item.Enabled, item.ConcurrencyLimit, item.TimeoutSeconds))
}

func (r *Repository) UpdateServerHealth(ctx context.Context, id int64, status, message string, checked time.Time) error {
	_, err := r.pool.Exec(ctx, `
UPDATE managed_servers SET health_status=$2,health_message=$3,last_checked_at=$4,updated_at=NOW() WHERE id=$1`,
		id, status, message, checked)
	return err
}

func (r *Repository) DeleteServer(ctx context.Context, id int64) (bool, error) {
	result, err := r.pool.Exec(ctx, `
DELETE FROM managed_servers servers
WHERE servers.id=$1 AND servers.server_type='agent'
  AND NOT EXISTS(SELECT 1 FROM docker_stacks stacks WHERE stacks.server_id=servers.id)`, id)
	return result.RowsAffected() == 1, err
}

func (r *Repository) CreateProject(ctx context.Context, item Project, actorID int64) (Project, error) {
	var role string
	err := r.pool.QueryRow(ctx, `
WITH inserted AS (
 INSERT INTO managed_projects(project_key,display_name,description,max_environments,max_resources,max_previews,created_by)
 VALUES($1,$2,$3,$4,$5,$6,$7)
 RETURNING *
), membership AS (
 INSERT INTO project_members(project_id,user_id,role,granted_by)
 SELECT id,$7,'admin',$7 FROM inserted
)
SELECT id,project_key,display_name,description,max_environments,max_resources,max_previews,'admin',created_at::text,updated_at::text FROM inserted`,
		item.Key, item.Name, item.Description, item.MaxEnvironments, item.MaxResources, item.MaxPreviews, actorID).Scan(
		&item.ID, &item.Key, &item.Name, &item.Description, &item.MaxEnvironments, &item.MaxResources,
		&item.MaxPreviews, &role, &item.CreatedAt, &item.UpdatedAt)
	item.Role, _ = access.ParseRole(role)
	return item, err
}

func (r *Repository) CreateEnvironment(ctx context.Context, item Environment, actorID int64) (Environment, error) {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return Environment{}, err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	var maximum, current int
	if err = tx.QueryRow(ctx, `
SELECT max_environments,(SELECT COUNT(*) FROM managed_environments WHERE project_id=projects.id)
FROM managed_projects projects WHERE id=$1 FOR UPDATE`, item.ProjectID).Scan(&maximum, &current); err != nil {
		return Environment{}, err
	}
	if current >= maximum {
		return Environment{}, fmt.Errorf("project environment quota exceeded")
	}
	err = tx.QueryRow(ctx, `
INSERT INTO managed_environments(project_id,environment_key,display_name,kind,naming_prefix,max_resources,ephemeral,created_by)
VALUES($1,$2,$3,$4,$5,$6,$7,$8)
RETURNING id,project_id,(SELECT project_key FROM managed_projects WHERE id=$1),environment_key,display_name,kind,
 naming_prefix,max_resources,ephemeral,0,created_at::text,updated_at::text`,
		item.ProjectID, item.Key, item.Name, item.Kind, item.NamingPrefix, item.MaxResources,
		item.Ephemeral, actorID).Scan(&item.ID, &item.ProjectID, &item.ProjectKey, &item.Key,
		&item.Name, &item.Kind, &item.NamingPrefix, &item.MaxResources, &item.Ephemeral,
		&item.ResourceCount, &item.CreatedAt, &item.UpdatedAt)
	if err != nil {
		return Environment{}, err
	}
	if err = tx.Commit(ctx); err != nil {
		return Environment{}, err
	}
	return item, nil
}

func (r *Repository) ProjectMembers(ctx context.Context, projectID int64) ([]ProjectMember, error) {
	rows, err := r.pool.Query(ctx, `
SELECT members.project_id,members.user_id,users.username,users.display_name,members.role,members.granted_at::text
FROM project_members members JOIN app_users users ON users.id=members.user_id
WHERE members.project_id=$1 ORDER BY lower(users.display_name),users.id`, projectID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := make([]ProjectMember, 0)
	for rows.Next() {
		var item ProjectMember
		var role string
		if err := rows.Scan(&item.ProjectID, &item.UserID, &item.Username, &item.DisplayName, &role, &item.GrantedAt); err != nil {
			return nil, err
		}
		item.Role, _ = access.ParseRole(role)
		items = append(items, item)
	}
	return items, rows.Err()
}

func (r *Repository) UpsertProjectMember(ctx context.Context, projectID, userID int64, role access.Role, actorID int64) error {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	var lockedID int64
	if err = tx.QueryRow(ctx, `SELECT id FROM managed_projects WHERE id=$1 FOR UPDATE`, projectID).Scan(&lockedID); err != nil {
		return err
	}
	var currentRole string
	err = tx.QueryRow(ctx, `SELECT role FROM project_members WHERE project_id=$1 AND user_id=$2`, projectID, userID).Scan(&currentRole)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	if currentRole == "admin" && role != access.RoleAdmin {
		var adminCount int
		if err = tx.QueryRow(ctx, `SELECT COUNT(*) FROM project_members WHERE project_id=$1 AND role='admin'`, projectID).Scan(&adminCount); err != nil {
			return err
		}
		if adminCount <= 1 {
			return errProjectNeedsAdmin
		}
	}
	if _, err = tx.Exec(ctx, `
INSERT INTO project_members(project_id,user_id,role,granted_by) VALUES($1,$2,$3,$4)
ON CONFLICT(project_id,user_id) DO UPDATE SET role=EXCLUDED.role,granted_by=EXCLUDED.granted_by,granted_at=NOW()`,
		projectID, userID, string(role), actorID); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func (r *Repository) DeleteProjectMember(ctx context.Context, projectID, userID int64) (bool, error) {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return false, err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	var lockedID int64
	if err = tx.QueryRow(ctx, `SELECT id FROM managed_projects WHERE id=$1 FOR UPDATE`, projectID).Scan(&lockedID); err != nil {
		return false, err
	}
	var role string
	if err = tx.QueryRow(ctx, `SELECT role FROM project_members WHERE project_id=$1 AND user_id=$2`, projectID, userID).Scan(&role); errors.Is(err, pgx.ErrNoRows) {
		return false, nil
	} else if err != nil {
		return false, err
	}
	if role == "admin" {
		var adminCount int
		if err = tx.QueryRow(ctx, `SELECT COUNT(*) FROM project_members WHERE project_id=$1 AND role='admin'`, projectID).Scan(&adminCount); err != nil {
			return false, err
		}
		if adminCount <= 1 {
			return false, errProjectNeedsAdmin
		}
	}
	result, err := tx.Exec(ctx, `DELETE FROM project_members WHERE project_id=$1 AND user_id=$2`, projectID, userID)
	if err != nil {
		return false, err
	}
	if err = tx.Commit(ctx); err != nil {
		return false, err
	}
	return result.RowsAffected() == 1, nil
}

func (r *Repository) ProjectRole(ctx context.Context, projectID, userID int64, globalAdmin bool) (access.Role, bool, error) {
	if globalAdmin {
		var exists bool
		err := r.pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM managed_projects WHERE id=$1)`, projectID).Scan(&exists)
		return access.RoleAdmin, exists, err
	}
	var roleText string
	err := r.pool.QueryRow(ctx, `SELECT role FROM project_members WHERE project_id=$1 AND user_id=$2`, projectID, userID).Scan(&roleText)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", false, nil
	}
	role, ok := access.ParseRole(roleText)
	if !ok {
		return "", false, fmt.Errorf("invalid project role %q", roleText)
	}
	return role, err == nil, err
}

func (r *Repository) ScopeForStack(ctx context.Context, stackID, userID int64, globalAdmin bool) (ResourceScope, bool, error) {
	var item ResourceScope
	var roleText string
	err := r.pool.QueryRow(ctx, `
SELECT projects.id,projects.project_key,projects.display_name,
 environments.id,environments.environment_key,environments.display_name,environments.kind,
 servers.id,servers.server_key,servers.display_name,servers.server_type,
 CASE WHEN $3 THEN 'admin' ELSE members.role END
FROM docker_stacks stacks
JOIN managed_projects projects ON projects.id=stacks.project_id
JOIN managed_environments environments ON environments.id=stacks.environment_id
JOIN managed_servers servers ON servers.id=stacks.server_id
LEFT JOIN project_members members ON members.project_id=projects.id AND members.user_id=$2
WHERE stacks.id=$1 AND ($3 OR members.user_id IS NOT NULL)`, stackID, userID, globalAdmin).Scan(
		&item.ProjectID, &item.ProjectKey, &item.ProjectName, &item.EnvironmentID, &item.EnvironmentKey,
		&item.EnvironmentName, &item.EnvironmentKind, &item.ServerID, &item.ServerKey, &item.ServerName,
		&item.ServerType, &roleText)
	if errors.Is(err, pgx.ErrNoRows) {
		return ResourceScope{}, false, nil
	}
	item.Role, _ = access.ParseRole(roleText)
	return item, err == nil, err
}

func (r *Repository) ResolveCreateScope(ctx context.Context, projectID, environmentID, serverID, userID int64, globalAdmin bool) (ResourceScope, error) {
	if projectID == 0 || environmentID == 0 || serverID == 0 {
		var defaultProject, defaultEnvironment, defaultServer int64
		err := r.pool.QueryRow(ctx, `
SELECT projects.id,environments.id,servers.id
FROM managed_projects projects
JOIN managed_environments environments ON environments.project_id=projects.id AND environments.environment_key='production'
CROSS JOIN managed_servers servers
LEFT JOIN project_members members ON members.project_id=projects.id AND members.user_id=$1
WHERE projects.project_key='default' AND servers.server_key='local' AND ($2 OR members.user_id IS NOT NULL)`, userID, globalAdmin).Scan(
			&defaultProject, &defaultEnvironment, &defaultServer)
		if err != nil {
			return ResourceScope{}, err
		}
		if projectID == 0 {
			projectID = defaultProject
		}
		if environmentID == 0 {
			environmentID = defaultEnvironment
		}
		if serverID == 0 {
			serverID = defaultServer
		}
	}
	var item ResourceScope
	var roleText string
	var environmentResources, environmentMaximum, projectResources, projectMaximum int
	err := r.pool.QueryRow(ctx, `
SELECT projects.id,projects.project_key,projects.display_name,
 environments.id,environments.environment_key,environments.display_name,environments.kind,environments.naming_prefix,
 servers.id,servers.server_key,servers.display_name,servers.server_type,
 CASE WHEN $5 THEN 'admin' ELSE members.role END,
 (SELECT COUNT(*) FROM docker_stacks WHERE environment_id=environments.id),environments.max_resources,
 (SELECT COUNT(*) FROM docker_stacks WHERE project_id=projects.id),projects.max_resources
FROM managed_projects projects
JOIN managed_environments environments ON environments.project_id=projects.id
JOIN managed_servers servers ON servers.id=$3 AND servers.enabled=TRUE
LEFT JOIN project_members members ON members.project_id=projects.id AND members.user_id=$4
WHERE projects.id=$1 AND environments.id=$2 AND ($5 OR members.user_id IS NOT NULL)`,
		projectID, environmentID, serverID, userID, globalAdmin).Scan(
		&item.ProjectID, &item.ProjectKey, &item.ProjectName, &item.EnvironmentID, &item.EnvironmentKey,
		&item.EnvironmentName, &item.EnvironmentKind, &item.NamingPrefix, &item.ServerID, &item.ServerKey,
		&item.ServerName, &item.ServerType, &roleText, &environmentResources, &environmentMaximum,
		&projectResources, &projectMaximum)
	if err != nil {
		return ResourceScope{}, err
	}
	item.Role, _ = access.ParseRole(roleText)
	if !item.Role.OperateDocker() {
		return ResourceScope{}, fmt.Errorf("project role does not allow resource mutation")
	}
	if environmentResources >= environmentMaximum || projectResources >= projectMaximum {
		return ResourceScope{}, fmt.Errorf("resource quota exceeded")
	}
	item.EnvironmentName = strings.TrimSpace(item.EnvironmentName)
	return item, nil
}

package stacks

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
)

func (r *Repository) CreateTerminalCapability(ctx context.Context, tokenHash string, item TerminalCapability) (TerminalCapability, error) {
	err := r.pool.QueryRow(ctx, `
INSERT INTO terminal_capabilities(token_hash,user_id,stack_id,server_id,service_name,container_id,command_json,expires_at)
VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8)
RETURNING id,user_id,COALESCE(session_id::text,''),stack_id,server_id,service_name,container_id,command_json::text,expires_at::text`,
		tokenHash, item.UserID, item.StackID, item.ServerID, item.ServiceName, item.ContainerID,
		objectJSON(item.Command), time.Now().UTC().Add(time.Minute)).Scan(
		&item.ID, &item.UserID, &item.SessionID, &item.StackID, &item.ServerID,
		&item.ServiceName, &item.ContainerID, newJSONStrings(&item.Command), &item.ExpiresAt)
	return item, err
}

func (r *Repository) ConsumeTerminalCapability(ctx context.Context, tokenHash string) (TerminalCapability, bool, error) {
	var item TerminalCapability
	err := r.pool.QueryRow(ctx, `
UPDATE terminal_capabilities SET consumed_at=NOW()
WHERE token_hash=$1 AND consumed_at IS NULL AND expires_at>NOW()
RETURNING id,user_id,COALESCE(session_id::text,''),stack_id,server_id,service_name,container_id,command_json::text,expires_at::text`, tokenHash).Scan(
		&item.ID, &item.UserID, &item.SessionID, &item.StackID, &item.ServerID,
		&item.ServiceName, &item.ContainerID, newJSONStrings(&item.Command), &item.ExpiresAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return TerminalCapability{}, false, nil
	}
	return item, err == nil, err
}

func (r *Repository) StartTerminalSession(ctx context.Context, capability TerminalCapability) (string, error) {
	var id string
	err := r.pool.QueryRow(ctx, `
INSERT INTO terminal_sessions(capability_id,user_id,stack_id,server_id,service_name,container_id)
VALUES($1,$2,$3,$4,$5,$6) RETURNING id::text`, capability.ID, capability.UserID,
		capability.StackID, capability.ServerID, capability.ServiceName, capability.ContainerID).Scan(&id)
	return id, err
}

func (r *Repository) FinishTerminalSession(ctx context.Context, id, status, reason string, fromClient, toClient int64) error {
	_, err := r.pool.Exec(ctx, `
UPDATE terminal_sessions SET status=$2,close_reason=$3,bytes_from_client=$4,bytes_to_client=$5,
 last_activity_at=NOW(),finished_at=NOW() WHERE id=$1::uuid`, id, status, truncateRunes(reason, 160), fromClient, toClient)
	return err
}

func (r *Repository) ReconcileTerminalSessions(ctx context.Context) error {
	_, err := r.pool.Exec(ctx, `
UPDATE terminal_sessions SET status='failed',finished_at=NOW(),close_reason='Remotee restarted before terminal close.'
WHERE status='running'`)
	return err
}

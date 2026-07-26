package sharing

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type Share struct {
	Token            string
	RelativePath     string
	FileIdentity     string
	CreatedBy        int64
	CreatedByName    string
	AccessScope      string
	RecipientNames   string
	RecipientCount   int64
	CreatedAt        string
	ExpiresAt        string
	RevokedAt        string
	DownloadCount    int64
	LastDownloadedAt string
	Status           string
}

// ShareRepository is intentionally small so the HTTP contract can be tested
// without a PostgreSQL process while the production implementation remains
// transaction-backed.
type ShareRepository interface {
	ListByCreator(context.Context, int64) ([]Share, error)
	Find(context.Context, string) (Share, bool, error)
	Create(context.Context, string, string, string, int64, int, string, []int64) (Share, error)
	Revoke(context.Context, string, int64, bool) (bool, error)
	ReserveDownload(context.Context, string, int) (string, error)
	CommitDownload(context.Context, string) error
	ReleaseDownload(context.Context, string) error
	CanAccess(context.Context, Share, int64, bool) (bool, error)
	EnsureUnlockKey(context.Context, string, string, time.Time) error
	IsUnlocked(context.Context, string, string) (bool, error)
	CleanupUnlocks(context.Context)
	CleanupDownloadReservations(context.Context)
}

var (
	ErrDownloadLimit              = errors.New("share download limit reached")
	ErrShareInactive              = errors.New("share is no longer active")
	ErrDownloadReservationMissing = errors.New("download reservation is no longer active")
)

type Repository struct{ pool *pgxpool.Pool }

func NewRepository(pool *pgxpool.Pool) *Repository { return &Repository{pool: pool} }

const shareSelect = `
SELECT share.token,share.relative_path,share.file_identity,share.created_by,
       COALESCE(creator.display_name,'Người dùng đã xoá'),share.access_scope,
       COALESCE(recipients.names,''),COALESCE(recipients.count,0),
       share.created_at::text,share.expires_at::text,COALESCE(share.revoked_at::text,''),
       share.download_count,COALESCE(share.last_downloaded_at::text,''),
       CASE WHEN share.revoked_at IS NOT NULL THEN 'revoked'
            WHEN share.expires_at<=NOW() THEN 'expired' ELSE 'active' END
FROM file_shares share
LEFT JOIN app_users creator ON creator.id=share.created_by
LEFT JOIN LATERAL (
 SELECT string_agg(users.display_name,', ' ORDER BY lower(users.display_name),users.id) names,
        COUNT(*)::bigint count
 FROM file_share_recipients recipient JOIN app_users users ON users.id=recipient.user_id
 WHERE recipient.share_token=share.token
) recipients ON TRUE`

func scanShare(row interface{ Scan(...any) error }) (Share, error) {
	var item Share
	err := row.Scan(&item.Token, &item.RelativePath, &item.FileIdentity, &item.CreatedBy,
		&item.CreatedByName, &item.AccessScope, &item.RecipientNames, &item.RecipientCount,
		&item.CreatedAt, &item.ExpiresAt, &item.RevokedAt, &item.DownloadCount,
		&item.LastDownloadedAt, &item.Status)
	return item, err
}

func (r *Repository) ListByCreator(ctx context.Context, creatorID int64) ([]Share, error) {
	rows, err := r.pool.Query(ctx, shareSelect+`
WHERE share.created_by=$1
ORDER BY (share.revoked_at IS NULL AND share.expires_at>NOW()) DESC,share.created_at DESC
LIMIT 200`, creatorID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := make([]Share, 0)
	for rows.Next() {
		item, err := scanShare(rows)
		if err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func (r *Repository) Find(ctx context.Context, token string) (Share, bool, error) {
	item, err := scanShare(r.pool.QueryRow(ctx, shareSelect+` WHERE share.token=$1`, token))
	if errors.Is(err, pgx.ErrNoRows) {
		return Share{}, false, nil
	}
	return item, err == nil, err
}

func (r *Repository) Create(ctx context.Context, token, relativePath, identity string, creatorID int64, lifetimeHours int, accessScope string, recipients []int64) (Share, error) {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return Share{}, err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	if accessScope != "public" && accessScope != "users" {
		return Share{}, fmt.Errorf("invalid access scope")
	}
	if lifetimeHours <= 0 || lifetimeHours > 720 {
		return Share{}, fmt.Errorf("invalid lifetime")
	}
	if _, err := tx.Exec(ctx, `
INSERT INTO file_shares(token,relative_path,file_identity,created_by,expires_at,access_scope)
VALUES($1,$2,$3,$4,NOW()+($5::int*INTERVAL '1 hour'),$6)`, token, relativePath, identity, creatorID, lifetimeHours, accessScope); err != nil {
		return Share{}, err
	}
	if accessScope == "users" {
		if len(recipients) == 0 {
			return Share{}, fmt.Errorf("private share requires recipients")
		}
		command, err := tx.Exec(ctx, `
INSERT INTO file_share_recipients(share_token,user_id)
SELECT $1,users.id FROM app_users users
WHERE users.id=ANY($2::bigint[]) AND users.active=TRUE AND users.id<>$3
ON CONFLICT DO NOTHING`, token, recipients, creatorID)
		if err != nil {
			return Share{}, err
		}
		if command.RowsAffected() == 0 {
			return Share{}, fmt.Errorf("no valid recipients")
		}
	}
	item, err := scanShare(tx.QueryRow(ctx, shareSelect+` WHERE share.token=$1`, token))
	if err != nil {
		return Share{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return Share{}, err
	}
	return item, nil
}

// Revoke preserves the legacy firmware bridge semantics: a mirrored firmware
// share revokes both the firmware record and its file_shares mirror, while a
// normal Private Drive share only updates file_shares.
func (r *Repository) Revoke(ctx context.Context, token string, actorID int64, admin bool) (bool, error) {
	var revoked bool
	err := r.pool.QueryRow(ctx, `
WITH bridge_info AS (
  SELECT bridge.firmware_share_id,bridge.file_share_token,firmware.created_by,firmware.revoked_at
  FROM firmware_file_share_bridge bridge
  JOIN firmware_share_links firmware ON firmware.id=bridge.firmware_share_id
  WHERE bridge.file_share_token=$1
), firmware_target AS (
  SELECT * FROM bridge_info
  WHERE revoked_at IS NULL AND ($3::boolean OR created_by=$2)
), revoked_firmware AS (
  UPDATE firmware_share_links firmware SET revoked_at=NOW()
  FROM firmware_target target WHERE firmware.id=target.firmware_share_id
  RETURNING firmware.id
), revoked_firmware_file AS (
  UPDATE file_shares share SET revoked_at=NOW()
  FROM firmware_target target WHERE share.token=target.file_share_token
  RETURNING share.token
), revoked_regular AS (
  UPDATE file_shares share SET revoked_at=NOW()
  WHERE share.token=$1 AND share.revoked_at IS NULL
    AND NOT EXISTS(SELECT 1 FROM bridge_info)
    AND ($3::boolean OR share.created_by=$2)
  RETURNING share.token
)
SELECT EXISTS(SELECT 1 FROM revoked_firmware) OR EXISTS(SELECT 1 FROM revoked_regular)`, token, actorID, admin).Scan(&revoked)
	return revoked, err
}

func (r *Repository) ReserveDownload(ctx context.Context, token string, maximum int) (string, error) {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return "", err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	var downloads int64
	if err := tx.QueryRow(ctx, `
SELECT download_count FROM file_shares
WHERE token=$1 AND revoked_at IS NULL AND expires_at>NOW()
FOR UPDATE`, token).Scan(&downloads); errors.Is(err, pgx.ErrNoRows) {
		return "", ErrShareInactive
	} else if err != nil {
		return "", err
	}
	if _, err := tx.Exec(ctx, `DELETE FROM file_share_download_reservations WHERE share_token=$1 AND expires_at<=NOW()`, token); err != nil {
		return "", err
	}
	var reservations int64
	if err := tx.QueryRow(ctx, `
SELECT COUNT(*) FROM file_share_download_reservations
WHERE share_token=$1 AND expires_at>NOW()`, token).Scan(&reservations); err != nil {
		return "", err
	}
	if maximum > 0 && downloads+reservations >= int64(maximum) {
		return "", ErrDownloadLimit
	}
	var reservationID string
	if err := tx.QueryRow(ctx, `
INSERT INTO file_share_download_reservations(share_token)
VALUES($1) RETURNING id::text`, token).Scan(&reservationID); err != nil {
		return "", err
	}
	if err := tx.Commit(ctx); err != nil {
		return "", err
	}
	return reservationID, nil
}

func (r *Repository) CommitDownload(ctx context.Context, reservationID string) error {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	var token string
	if err := tx.QueryRow(ctx, `
DELETE FROM file_share_download_reservations
WHERE id=$1::uuid RETURNING share_token`, reservationID).Scan(&token); errors.Is(err, pgx.ErrNoRows) {
		return ErrDownloadReservationMissing
	} else if err != nil {
		return err
	}
	command, err := tx.Exec(ctx, `
UPDATE file_shares SET download_count=download_count+1,last_downloaded_at=NOW()
WHERE token=$1`, token)
	if err != nil {
		return err
	}
	if command.RowsAffected() != 1 {
		return ErrShareInactive
	}
	return tx.Commit(ctx)
}

func (r *Repository) ReleaseDownload(ctx context.Context, reservationID string) error {
	_, err := r.pool.Exec(ctx, `DELETE FROM file_share_download_reservations WHERE id=$1::uuid`, reservationID)
	return err
}

func (r *Repository) CanAccess(ctx context.Context, share Share, userID int64, authenticated bool) (bool, error) {
	if share.AccessScope == "public" {
		return true, nil
	}
	if !authenticated {
		return false, nil
	}
	if share.CreatedBy == userID {
		return true, nil
	}
	var allowed bool
	err := r.pool.QueryRow(ctx, `SELECT EXISTS(
 SELECT 1 FROM file_share_recipients WHERE share_token=$1 AND user_id=$2
)`, share.Token, userID).Scan(&allowed)
	return allowed, err
}

func (r *Repository) EnsureUnlockKey(ctx context.Context, key, token string, expiry time.Time) error {
	_, err := r.pool.Exec(ctx, `
INSERT INTO public_share_unlock_sessions(unlock_key,share_token,expires_at)
VALUES($1::uuid,$2,$3)
ON CONFLICT(unlock_key,share_token) DO UPDATE SET unlocked_at=NOW(),expires_at=EXCLUDED.expires_at`, key, token, expiry)
	return err
}

func (r *Repository) IsUnlocked(ctx context.Context, key, token string) (bool, error) {
	if strings.TrimSpace(key) == "" {
		return false, nil
	}
	var unlocked bool
	err := r.pool.QueryRow(ctx, `SELECT EXISTS(
 SELECT 1 FROM public_share_unlock_sessions
 WHERE unlock_key=$1::uuid AND share_token=$2 AND expires_at>NOW()
)`, key, token).Scan(&unlocked)
	return unlocked, err
}

func (r *Repository) CleanupUnlocks(ctx context.Context) {
	_, _ = r.pool.Exec(ctx, `DELETE FROM public_share_unlock_sessions WHERE expires_at<=NOW()`)
}

func (r *Repository) CleanupDownloadReservations(ctx context.Context) {
	_, _ = r.pool.Exec(ctx, `DELETE FROM file_share_download_reservations WHERE expires_at<=NOW()`)
}

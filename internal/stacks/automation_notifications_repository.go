package stacks

import (
	"context"
	"encoding/json"
	"errors"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
)

func (r *Repository) UpsertNotificationRoute(ctx context.Context, item NotificationRoute) (NotificationRoute, error) {
	configJSON, err := json.Marshal(item.Config)
	if err != nil {
		return NotificationRoute{}, err
	}
	if item.ID == 0 {
		err = r.pool.QueryRow(ctx, `
INSERT INTO notification_routes(project_id,stack_id,profile_id,provider_kind,name,event_patterns,route_config,enabled,created_by)
VALUES($1,NULLIF($2,0),$3,$4,$5,$6,$7::jsonb,$8,NULLIF($9,0))
RETURNING id,project_id,COALESCE(stack_id,0),profile_id,
          (SELECT display_name FROM integration_profiles WHERE id=$3),provider_kind,name,event_patterns,
          route_config::text,enabled,COALESCE(created_by,0),created_at::text,updated_at::text`,
			item.ProjectID, item.StackID, item.ProfileID, item.ProviderKind, item.Name,
			item.EventPatterns, string(configJSON), item.Enabled, item.CreatedBy,
		).Scan(&item.ID, &item.ProjectID, &item.StackID, &item.ProfileID, &item.ProfileName,
			&item.ProviderKind, &item.Name, &item.EventPatterns, &configJSON,
			&item.Enabled, &item.CreatedBy, &item.CreatedAt, &item.UpdatedAt)
	} else {
		err = r.pool.QueryRow(ctx, `
UPDATE notification_routes SET profile_id=$4,provider_kind=$5,name=$6,event_patterns=$7,route_config=$8::jsonb,enabled=$9,updated_at=NOW()
WHERE id=$1 AND project_id=$2 AND ($3=0 OR stack_id=$3)
RETURNING id,project_id,COALESCE(stack_id,0),profile_id,
          (SELECT display_name FROM integration_profiles WHERE id=$4),provider_kind,name,event_patterns,
          route_config::text,enabled,COALESCE(created_by,0),created_at::text,updated_at::text`,
			item.ID, item.ProjectID, item.StackID, item.ProfileID, item.ProviderKind, item.Name,
			item.EventPatterns, string(configJSON), item.Enabled,
		).Scan(&item.ID, &item.ProjectID, &item.StackID, &item.ProfileID, &item.ProfileName,
			&item.ProviderKind, &item.Name, &item.EventPatterns, &configJSON,
			&item.Enabled, &item.CreatedBy, &item.CreatedAt, &item.UpdatedAt)
	}
	if err != nil {
		return NotificationRoute{}, err
	}
	item.Config = map[string]any{}
	if err := json.Unmarshal(configJSON, &item.Config); err != nil {
		return NotificationRoute{}, err
	}
	return item, nil
}

func (r *Repository) NotificationRoutes(ctx context.Context, stackID int64) ([]NotificationRoute, error) {
	rows, err := r.pool.Query(ctx, `
SELECT routes.id,routes.project_id,COALESCE(routes.stack_id,0),routes.profile_id,profiles.display_name,
       routes.provider_kind,routes.name,routes.event_patterns,routes.route_config::text,routes.enabled,
       COALESCE(routes.created_by,0),routes.created_at::text,routes.updated_at::text
FROM notification_routes routes
JOIN integration_profiles profiles ON profiles.id=routes.profile_id
WHERE ($1=0 OR routes.stack_id=$1)
ORDER BY routes.created_at DESC,routes.id DESC`, stackID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := make([]NotificationRoute, 0)
	for rows.Next() {
		var item NotificationRoute
		var configJSON string
		if err := rows.Scan(&item.ID, &item.ProjectID, &item.StackID, &item.ProfileID, &item.ProfileName,
			&item.ProviderKind, &item.Name, &item.EventPatterns, &configJSON, &item.Enabled,
			&item.CreatedBy, &item.CreatedAt, &item.UpdatedAt); err != nil {
			return nil, err
		}
		item.Config = map[string]any{}
		if err := json.Unmarshal([]byte(configJSON), &item.Config); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func (r *Repository) NotificationRoute(ctx context.Context, stackID, id int64) (NotificationRoute, bool, error) {
	var item NotificationRoute
	var configJSON string
	err := r.pool.QueryRow(ctx, `
SELECT routes.id,routes.project_id,COALESCE(routes.stack_id,0),routes.profile_id,profiles.display_name,
       routes.provider_kind,routes.name,routes.event_patterns,routes.route_config::text,routes.enabled,
       COALESCE(routes.created_by,0),routes.created_at::text,routes.updated_at::text
FROM notification_routes routes
JOIN integration_profiles profiles ON profiles.id=routes.profile_id
WHERE routes.id=$1 AND ($2=0 OR routes.stack_id=$2)
  AND routes.enabled=TRUE AND profiles.enabled=TRUE AND profiles.provider_kind=routes.provider_kind`, id, stackID).Scan(
		&item.ID, &item.ProjectID, &item.StackID, &item.ProfileID, &item.ProfileName,
		&item.ProviderKind, &item.Name, &item.EventPatterns, &configJSON, &item.Enabled,
		&item.CreatedBy, &item.CreatedAt, &item.UpdatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return NotificationRoute{}, false, nil
	}
	if err != nil {
		return NotificationRoute{}, false, err
	}
	item.Config = map[string]any{}
	if err := json.Unmarshal([]byte(configJSON), &item.Config); err != nil {
		return NotificationRoute{}, false, err
	}
	return item, true, nil
}

func (r *Repository) DeleteNotificationRoute(ctx context.Context, stackID, id int64) (bool, error) {
	result, err := r.pool.Exec(ctx, `DELETE FROM notification_routes WHERE id=$1 AND ($2=0 OR stack_id=$2)`, id, stackID)
	return result.RowsAffected() == 1, err
}

func (r *Repository) PrepareNotificationDeliveries(ctx context.Context, event OutboxEvent) (int64, error) {
	rows, err := r.pool.Query(ctx, `
SELECT routes.id,routes.project_id,COALESCE(routes.stack_id,0),routes.event_patterns,routes.route_config::text
FROM notification_routes routes
JOIN integration_profiles profiles ON profiles.id=routes.profile_id
WHERE routes.enabled=TRUE AND profiles.enabled=TRUE AND profiles.provider_kind=routes.provider_kind`)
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
		var configJSON string
		if err := rows.Scan(&id, &scopeProjectID, &scopeStackID, &patterns, &configJSON); err != nil {
			return created, err
		}
		if scopeStackID != 0 && scopeStackID != stackID {
			continue
		}
		if scopeProjectID != projectID {
			continue
		}
		if !eventMatches(patterns, event.EventType) {
			continue
		}
		config := map[string]any{}
		if err := json.Unmarshal([]byte(configJSON), &config); err != nil {
			return created, err
		}
		severity := notificationSeverity(event.EventType, event.Payload)
		dedupeKey := notificationDedupeKey(event, stackID)
		suppressedReason := ""
		if !notificationSeverityAllows(notificationConfigString(config, "minimumSeverity"), severity) {
			suppressedReason = "below minimum severity"
		}
		if suppressedReason == "" {
			cooldownSeconds := notificationConfigSeconds(config, "cooldownSeconds", 0, 604800)
			if cooldownSeconds > 0 {
				var recentlyQueued bool
				if err := r.pool.QueryRow(ctx, `
SELECT EXISTS(
  SELECT 1 FROM notification_deliveries
  WHERE route_id=$1 AND dedupe_key=$2 AND status IN ('pending','sending','succeeded')
    AND created_at>NOW()-($3::bigint*INTERVAL '1 second')
)`, id, dedupeKey, cooldownSeconds).Scan(&recentlyQueued); err != nil {
					return created, err
				}
				if recentlyQueued {
					suppressedReason = "cooldown active"
				}
			}
		}
		status := "pending"
		if suppressedReason != "" {
			status = "suppressed"
		}
		result, err := r.pool.Exec(ctx, `
INSERT INTO notification_deliveries(route_id,outbox_event_id,status,severity,dedupe_key,suppressed_reason)
VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(route_id,outbox_event_id) DO NOTHING`,
			id, event.ID, status, severity, dedupeKey, suppressedReason)
		if err != nil {
			return created, err
		}
		created += result.RowsAffected()
	}
	return created, rows.Err()
}

func (r *Repository) ClaimNotificationDelivery(ctx context.Context) (NotificationDelivery, bool, error) {
	var item NotificationDelivery
	var payloadJSON, routeConfigJSON, profileConfigJSON string
	err := r.pool.QueryRow(ctx, `
WITH selected AS (
  SELECT deliveries.id FROM notification_deliveries deliveries
  JOIN notification_routes routes ON routes.id=deliveries.route_id
  JOIN integration_profiles profiles ON profiles.id=routes.profile_id
  WHERE deliveries.status IN ('pending','failed') AND deliveries.available_at<=NOW()
    AND routes.enabled=TRUE AND profiles.enabled=TRUE AND profiles.provider_kind=routes.provider_kind
  ORDER BY deliveries.available_at,deliveries.created_at,deliveries.id
  FOR UPDATE OF deliveries SKIP LOCKED LIMIT 1
), delivery_context AS (
  SELECT deliveries.id,routes.id route_id,events.id outbox_event_id,routes.name route_name,
         routes.provider_kind,profiles.id profile_id,profiles.display_name profile_name,
         profiles.config_json::text profile_config,profiles.credentials_cipher,routes.route_config::text route_config,
         events.event_type,events.aggregate_type,events.aggregate_id,events.schema_version,events.payload::text,
         projects.id project_id,projects.project_key,projects.display_name project_name,
         COALESCE(environments.id,0) environment_id,COALESCE(environments.environment_key,'') environment_key,COALESCE(environments.display_name,'') environment_name,
         COALESCE(stacks.id,0) stack_id,COALESCE(stacks.stack_key,'') stack_key,COALESCE(stacks.display_name,'') stack_name,
         COALESCE(servers.id,0) server_id,COALESCE(servers.server_key,'') server_key,COALESCE(servers.display_name,'') server_name,
         events.created_at::text occurred_at
  FROM selected
  JOIN notification_deliveries deliveries ON deliveries.id=selected.id
  JOIN notification_routes routes ON routes.id=deliveries.route_id
  JOIN integration_profiles profiles ON profiles.id=routes.profile_id
  JOIN event_outbox events ON events.id=deliveries.outbox_event_id
  JOIN managed_projects projects ON projects.id=routes.project_id
  LEFT JOIN docker_stacks stacks ON stacks.id=COALESCE(
    routes.stack_id,
    CASE WHEN events.payload->>'stackId' ~ '^[0-9]+$' THEN (events.payload->>'stackId')::bigint END
  )
  LEFT JOIN managed_environments environments ON environments.id=stacks.environment_id
  LEFT JOIN managed_servers servers ON servers.id=stacks.server_id
)
UPDATE notification_deliveries deliveries
SET status='sending',claimed_at=NOW(),attempts=deliveries.attempts+1
FROM delivery_context context
WHERE deliveries.id=context.id
RETURNING deliveries.id,context.route_id,context.outbox_event_id,context.route_name,
          context.provider_kind,context.profile_id,context.profile_name,context.profile_config,
          context.credentials_cipher,context.route_config,context.event_type,context.aggregate_type,
          context.aggregate_id,context.schema_version,context.payload,
          context.project_id,context.project_key,context.project_name,
          context.environment_id,context.environment_key,context.environment_name,
          context.stack_id,context.stack_key,context.stack_name,
          context.server_id,context.server_key,context.server_name,
          deliveries.status,deliveries.severity,deliveries.dedupe_key,deliveries.suppressed_reason,
          deliveries.attempts,deliveries.available_at::text,deliveries.response_status,deliveries.response_body,
          deliveries.provider_message_id,deliveries.last_error,context.occurred_at,
          deliveries.created_at::text,COALESCE(deliveries.delivered_at::text,'')`).Scan(
		&item.ID, &item.RouteID, &item.OutboxEventID, &item.RouteName,
		&item.ProviderKind, &item.ProfileID, &item.ProfileName, &profileConfigJSON,
		&item.CredentialsCipher, &routeConfigJSON, &item.EventType, &item.AggregateType,
		&item.AggregateID, &item.SchemaVersion, &payloadJSON,
		&item.ProjectID, &item.ProjectKey, &item.ProjectName,
		&item.EnvironmentID, &item.EnvironmentKey, &item.EnvironmentName,
		&item.StackID, &item.StackKey, &item.StackName,
		&item.ServerID, &item.ServerKey, &item.ServerName,
		&item.Status, &item.Severity, &item.DedupeKey, &item.SuppressedReason,
		&item.Attempts, &item.AvailableAt, &item.ResponseStatus, &item.ResponseBody,
		&item.ProviderMessageID, &item.LastError, &item.OccurredAt, &item.CreatedAt, &item.DeliveredAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return NotificationDelivery{}, false, nil
	}
	if err != nil {
		return NotificationDelivery{}, false, err
	}
	item.Payload, item.RouteConfig, item.ProfileConfig = map[string]any{}, map[string]any{}, map[string]any{}
	if err := json.Unmarshal([]byte(payloadJSON), &item.Payload); err != nil {
		return NotificationDelivery{}, false, err
	}
	if err := json.Unmarshal([]byte(routeConfigJSON), &item.RouteConfig); err != nil {
		return NotificationDelivery{}, false, err
	}
	if err := json.Unmarshal([]byte(profileConfigJSON), &item.ProfileConfig); err != nil {
		return NotificationDelivery{}, false, err
	}
	return item, true, nil
}

func (r *Repository) CompleteNotificationDelivery(ctx context.Context, id int64, status int, body, messageID string) error {
	_, err := r.pool.Exec(ctx, `
UPDATE notification_deliveries
SET status='succeeded',delivered_at=NOW(),claimed_at=NULL,response_status=$2,response_body=$3,
    provider_message_id=$4,last_error=''
WHERE id=$1 AND status='sending'`, id, status, body, messageID)
	return err
}

func (r *Repository) FailNotificationDelivery(ctx context.Context, id int64, status int, body string, cause error, delay time.Duration) error {
	message := "notification delivery failed"
	if cause != nil {
		message = cause.Error()
	}
	_, err := r.pool.Exec(ctx, `
UPDATE notification_deliveries
SET status=CASE WHEN attempts>=8 THEN 'dead' ELSE 'failed' END,
    available_at=CASE WHEN attempts>=8 THEN available_at ELSE NOW()+($2::bigint*INTERVAL '1 millisecond') END,
    claimed_at=NULL,response_status=$3,response_body=$4,last_error=LEFT($5,8192)
WHERE id=$1 AND status='sending'`, id, delay.Milliseconds(), status, body, message)
	return err
}

func (r *Repository) NotificationDeliveries(ctx context.Context, stackID int64, limit int) ([]NotificationDelivery, error) {
	rows, err := r.pool.Query(ctx, `
SELECT deliveries.id,deliveries.route_id,deliveries.outbox_event_id,routes.name,routes.provider_kind,
       profiles.id,profiles.display_name,events.event_type,events.aggregate_type,events.aggregate_id,
       events.schema_version,events.payload::text,deliveries.status,deliveries.severity,
       deliveries.dedupe_key,deliveries.suppressed_reason,deliveries.attempts,deliveries.available_at::text,
       deliveries.response_status,deliveries.response_body,deliveries.provider_message_id,
       deliveries.last_error,events.created_at::text,deliveries.created_at::text,COALESCE(deliveries.delivered_at::text,'')
FROM notification_deliveries deliveries
JOIN notification_routes routes ON routes.id=deliveries.route_id
JOIN integration_profiles profiles ON profiles.id=routes.profile_id
JOIN event_outbox events ON events.id=deliveries.outbox_event_id
WHERE ($1=0 OR routes.stack_id=$1)
ORDER BY deliveries.created_at DESC,deliveries.id DESC LIMIT $2`, stackID, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := make([]NotificationDelivery, 0)
	for rows.Next() {
		var item NotificationDelivery
		var payloadJSON string
		if err := rows.Scan(&item.ID, &item.RouteID, &item.OutboxEventID, &item.RouteName,
			&item.ProviderKind, &item.ProfileID, &item.ProfileName, &item.EventType,
			&item.AggregateType, &item.AggregateID, &item.SchemaVersion, &payloadJSON,
			&item.Status, &item.Severity, &item.DedupeKey, &item.SuppressedReason,
			&item.Attempts, &item.AvailableAt, &item.ResponseStatus, &item.ResponseBody,
			&item.ProviderMessageID, &item.LastError, &item.OccurredAt, &item.CreatedAt, &item.DeliveredAt); err != nil {
			return nil, err
		}
		item.Payload = map[string]any{}
		_ = json.Unmarshal([]byte(payloadJSON), &item.Payload)
		items = append(items, item)
	}
	return items, rows.Err()
}

func (r *Repository) NotificationDeliverySummary(ctx context.Context, stackID int64) (NotificationDeliverySummary, error) {
	var item NotificationDeliverySummary
	err := r.pool.QueryRow(ctx, `
SELECT
  COUNT(*) FILTER (WHERE deliveries.status='pending'),
  COUNT(*) FILTER (WHERE deliveries.status='sending'),
  COUNT(*) FILTER (WHERE deliveries.status='succeeded'),
  COUNT(*) FILTER (WHERE deliveries.status='failed'),
  COUNT(*) FILTER (WHERE deliveries.status='dead'),
  COUNT(*) FILTER (WHERE deliveries.status='suppressed'),
  COALESCE((MAX(deliveries.delivered_at) FILTER (WHERE deliveries.status='succeeded'))::text,''),
  COALESCE((MAX(deliveries.created_at) FILTER (WHERE deliveries.status IN ('failed','dead')))::text,'')
FROM notification_deliveries deliveries
JOIN notification_routes routes ON routes.id=deliveries.route_id
WHERE ($1=0 OR routes.stack_id=$1)`, stackID).Scan(
		&item.Pending, &item.Sending, &item.Succeeded, &item.Failed, &item.Dead, &item.Suppressed,
		&item.LastSucceededAt, &item.LastFailedAt,
	)
	return item, err
}

func (r *Repository) RetryNotificationDelivery(ctx context.Context, stackID, id int64) (bool, error) {
	result, err := r.pool.Exec(ctx, `
UPDATE notification_deliveries deliveries
SET status='pending',attempts=0,available_at=NOW(),claimed_at=NULL,last_error='',suppressed_reason=''
FROM notification_routes routes,integration_profiles profiles
WHERE deliveries.id=$1 AND routes.id=deliveries.route_id AND profiles.id=routes.profile_id
  AND ($2=0 OR routes.stack_id=$2) AND routes.enabled=TRUE AND profiles.enabled=TRUE
  AND profiles.provider_kind=routes.provider_kind AND deliveries.status IN ('failed','dead')`, id, stackID)
	return result.RowsAffected() == 1, err
}

func (r *Repository) QueueNotificationTest(ctx context.Context, route NotificationRoute, eventType string, actorID int64) (int64, error) {
	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return 0, err
	}
	defer func() { _ = tx.Rollback(context.Background()) }()
	payloadJSON, err := json.Marshal(map[string]any{
		"projectId": route.ProjectID, "stackId": route.StackID, "routeId": route.ID,
		"test": true, "requestedBy": actorID, "status": "test",
		"message": "Remotee notification route test",
	})
	if err != nil {
		return 0, err
	}
	var eventID int64
	if err := tx.QueryRow(ctx, `
INSERT INTO event_outbox(event_type,aggregate_type,aggregate_id,payload)
VALUES($1,'notification_route',$2,$3::jsonb) RETURNING id`,
		eventType, strconv.FormatInt(route.ID, 10), string(payloadJSON)).Scan(&eventID); err != nil {
		return 0, err
	}
	if _, err := tx.Exec(ctx, `
INSERT INTO notification_deliveries(route_id,outbox_event_id,severity,dedupe_key)
VALUES($1,$2,'info',$3)`, route.ID, eventID, eventType+":test:"+strconv.FormatInt(eventID, 10)); err != nil {
		return 0, err
	}
	if _, err := tx.Exec(ctx, `UPDATE event_outbox SET status='published',published_at=NOW() WHERE id=$1`, eventID); err != nil {
		return 0, err
	}
	if err := tx.Commit(ctx); err != nil {
		return 0, err
	}
	return eventID, nil
}

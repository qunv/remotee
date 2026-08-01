package stacks

import (
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/qunv/remotee/internal/platform/httpx"
	platformi18n "github.com/qunv/remotee/internal/platform/i18n"
)

var telegramChatIDPattern = regexp.MustCompile(`^(?:-?[0-9]{1,20}|@[A-Za-z0-9_]{5,64})$`)

type notificationRouteInput struct {
	ProfileID     int64          `json:"profileId"`
	Name          string         `json:"name"`
	EventPatterns []string       `json:"eventPatterns"`
	Config        map[string]any `json:"config"`
	Enabled       *bool          `json:"enabled"`
}

func (s *Service) createNotificationRoute(w http.ResponseWriter, r *http.Request) error {
	return s.saveNotificationRoute(w, r, 0)
}

func (s *Service) updateNotificationRoute(w http.ResponseWriter, r *http.Request) error {
	id, err := parseAutomationID(r, "routeId")
	if err != nil {
		return err
	}
	return s.saveNotificationRoute(w, r, id)
}

func (s *Service) saveNotificationRoute(w http.ResponseWriter, r *http.Request, id int64) error {
	principal, err := s.requireMutation(r)
	if err != nil {
		return err
	}
	stackID, err := parsePathID(r, "id")
	if err != nil {
		return err
	}
	stack, ok, err := s.repository.Find(r.Context(), stackID)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	if !ok {
		return notFoundStack(r)
	}
	var input notificationRouteInput
	if err := httpx.DecodeJSON(r, 1<<20, &input); err != nil {
		return err
	}
	input.Name = strings.TrimSpace(input.Name)
	if input.Config == nil {
		input.Config = map[string]any{}
	}
	if !automationNamePattern.MatchString(input.Name) || input.ProfileID <= 0 ||
		len(input.EventPatterns) == 0 || len(input.EventPatterns) > 32 {
		return httpx.BadRequest(platformi18n.Text(r, "stack.invalidAutomation"))
	}
	patterns := make([]string, 0, len(input.EventPatterns))
	seenPatterns := map[string]bool{}
	for _, pattern := range input.EventPatterns {
		pattern = strings.TrimSpace(pattern)
		if !eventPattern.MatchString(pattern) {
			return httpx.BadRequest(platformi18n.Text(r, "stack.invalidAutomation"))
		}
		if !seenPatterns[pattern] {
			seenPatterns[pattern] = true
			patterns = append(patterns, pattern)
		}
	}
	profile, err := s.stackIntegrationProfile(r.Context(), stackID, input.ProfileID, "slack", "telegram", "smtp")
	if err != nil || profile.ProjectID != stack.ProjectID || profile.Kind == "" {
		return httpx.BadRequest(platformi18n.Text(r, "stack.invalidAutomation"))
	}
	config, err := validateNotificationRouteConfig(profile, input.Config)
	if err != nil {
		return httpx.BadRequest(err.Error())
	}
	item, err := s.repository.UpsertNotificationRoute(r.Context(), NotificationRoute{
		ID: id, ProjectID: stack.ProjectID, StackID: stackID, ProfileID: profile.ID,
		ProviderKind: profile.Kind, Name: input.Name, EventPatterns: patterns, Config: config,
		Enabled: boolValue(input.Enabled, true), CreatedBy: principal.ID,
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound("Notification route not found.")
	}
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	s.writeAudit(r.Context(), principal.ID, "docker.stack.notification-route.upsert", strconv.FormatInt(item.ID, 10), map[string]any{
		"stackId": stackID, "routeId": item.ID, "profileId": item.ProfileID,
		"provider": item.ProviderKind, "events": item.EventPatterns, "enabled": item.Enabled,
	})
	return httpx.OK(w, map[string]any{"ok": true, "notificationRoute": notificationRouteView(item)})
}

func (s *Service) testNotificationRoute(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireMutation(r)
	if err != nil {
		return err
	}
	stackID, err := parsePathID(r, "id")
	if err != nil {
		return err
	}
	id, err := parseAutomationID(r, "routeId")
	if err != nil {
		return err
	}
	route, ok, err := s.repository.NotificationRoute(r.Context(), stackID, id)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	if !ok || !route.Enabled {
		return httpx.NotFound("Enabled notification route not found.")
	}
	eventID, err := s.repository.QueueNotificationTest(r.Context(), route, "notification.test", principal.ID)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	s.signalNotifications()
	s.writeAudit(r.Context(), principal.ID, "docker.stack.notification-route.test", strconv.FormatInt(id, 10), map[string]any{
		"stackId": stackID, "routeId": id, "eventId": eventID, "provider": route.ProviderKind,
	})
	return httpx.JSON(w, http.StatusAccepted, map[string]any{"ok": true, "eventId": eventID, "status": "pending"})
}

func (s *Service) retryNotificationDelivery(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireMutation(r)
	if err != nil {
		return err
	}
	stackID, err := parsePathID(r, "id")
	if err != nil {
		return err
	}
	id, err := parseAutomationID(r, "deliveryId")
	if err != nil {
		return err
	}
	retried, err := s.repository.RetryNotificationDelivery(r.Context(), stackID, id)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	if !retried {
		return httpx.Conflict("Only failed or dead notification deliveries can be retried.")
	}
	s.signalNotifications()
	s.writeAudit(r.Context(), principal.ID, "docker.stack.notification-delivery.retry", strconv.FormatInt(id, 10), map[string]any{
		"stackId": stackID, "deliveryId": id,
	})
	return httpx.JSON(w, http.StatusAccepted, map[string]any{"ok": true, "deliveryId": id, "status": "pending"})
}

func (s *Service) deleteNotificationRoute(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireMutation(r)
	if err != nil {
		return err
	}
	stackID, err := parsePathID(r, "id")
	if err != nil {
		return err
	}
	id, err := parseAutomationID(r, "routeId")
	if err != nil {
		return err
	}
	deleted, err := s.repository.DeleteNotificationRoute(r.Context(), stackID, id)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	if !deleted {
		return httpx.NotFound("Notification route not found.")
	}
	s.writeAudit(r.Context(), principal.ID, "docker.stack.notification-route.delete", strconv.FormatInt(id, 10), map[string]any{
		"stackId": stackID, "routeId": id,
	})
	return httpx.OK(w, map[string]any{"ok": true})
}

func validateNotificationRouteConfig(profile IntegrationProfile, config map[string]any) (map[string]any, error) {
	data, err := json.Marshal(config)
	if err != nil || len(data) > 16<<10 || integrationConfigContainsSecret(config) {
		return nil, errors.New("notification route configuration is invalid")
	}
	allowed := map[string]bool{
		"minimumSeverity": true, "cooldownSeconds": true, "subjectTemplate": true, "bodyTemplate": true,
	}
	minimumSeverity := strings.ToLower(notificationConfigString(config, "minimumSeverity"))
	if minimumSeverity == "" {
		minimumSeverity = "info"
	}
	if minimumSeverity != "info" && minimumSeverity != "warning" && minimumSeverity != "critical" {
		return nil, errors.New("minimumSeverity must be info, warning, or critical")
	}
	config["minimumSeverity"] = minimumSeverity
	if raw, exists := config["cooldownSeconds"]; exists {
		seconds, ok := notificationIntegerValue(raw, 0, 604800)
		if !ok {
			return nil, errors.New("cooldownSeconds must be between 0 and 604800")
		}
		config["cooldownSeconds"] = seconds
	}
	if subjectTemplate := notificationConfigString(config, "subjectTemplate"); subjectTemplate != "" {
		if err := validateNotificationTemplate(subjectTemplate, 500); err != nil {
			return nil, err
		}
		config["subjectTemplate"] = subjectTemplate
	}
	if bodyTemplate := notificationConfigString(config, "bodyTemplate"); bodyTemplate != "" {
		if err := validateNotificationTemplate(bodyTemplate, 12000); err != nil {
			return nil, err
		}
		config["bodyTemplate"] = bodyTemplate
	}
	switch profile.Kind {
	case "slack":
		allowed["channel"] = true
		channel := notificationConfigString(config, "channel")
		if len(channel) > 100 || strings.ContainsAny(channel, "\r\n") {
			return nil, errors.New("Slack channel override is invalid")
		}
	case "telegram":
		allowed["chatId"] = true
		chatID := firstNonEmpty(notificationConfigString(config, "chatId"), integrationString(profile.Config, "defaultChatId"))
		if !telegramChatIDPattern.MatchString(chatID) {
			return nil, errors.New("Telegram chatId is required and must be numeric or an @channel username")
		}
		if notificationConfigString(config, "chatId") != "" {
			config["chatId"] = chatID
		}
	case "smtp":
		allowed["recipients"] = true
		if _, err := notificationEmailRecipients(config["recipients"]); err != nil {
			return nil, err
		}
	default:
		return nil, errors.New("notification provider is invalid")
	}
	for _, key := range sortedNotificationKeys(config) {
		if !allowed[key] {
			return nil, errors.New("notification route contains an unsupported configuration field")
		}
	}
	return config, nil
}

func notificationRouteView(item NotificationRoute) map[string]any {
	return map[string]any{
		"id": item.ID, "projectId": item.ProjectID, "stackId": item.StackID,
		"profileId": item.ProfileID, "profileName": item.ProfileName,
		"provider": item.ProviderKind, "name": item.Name, "eventPatterns": item.EventPatterns,
		"config": item.Config, "enabled": item.Enabled,
		"createdAt": item.CreatedAt, "updatedAt": item.UpdatedAt,
	}
}

func notificationRouteViews(items []NotificationRoute) []map[string]any {
	output := make([]map[string]any, 0, len(items))
	for _, item := range items {
		output = append(output, notificationRouteView(item))
	}
	return output
}

func notificationDeliveryViews(items []NotificationDelivery) []map[string]any {
	output := make([]map[string]any, 0, len(items))
	for _, item := range items {
		output = append(output, map[string]any{
			"id": item.ID, "routeId": item.RouteID, "routeName": item.RouteName,
			"profileId": item.ProfileID, "profileName": item.ProfileName, "provider": item.ProviderKind,
			"eventType": item.EventType, "status": item.Status, "severity": item.Severity,
			"attempts": item.Attempts, "availableAt": item.AvailableAt,
			"suppressedReason": item.SuppressedReason,
			"responseStatus":   item.ResponseStatus, "responseBody": item.ResponseBody,
			"providerMessageId": item.ProviderMessageID, "lastError": item.LastError,
			"occurredAt": item.OccurredAt, "createdAt": item.CreatedAt, "deliveredAt": item.DeliveredAt,
		})
	}
	return output
}

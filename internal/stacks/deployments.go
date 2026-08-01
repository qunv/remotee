package stacks

import (
	"errors"
	"net/http"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/qunv/remotee/internal/platform/httpx"
	platformi18n "github.com/qunv/remotee/internal/platform/i18n"
)

const (
	deploymentOutputLimit = 256 << 10
	deploymentErrorLimit  = 8 << 10
)

var idempotencyKeyPattern = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._:-]{7,127}$`)

func (s *Service) deployments(w http.ResponseWriter, r *http.Request) error {
	stackID, err := parsePathID(r, "id")
	if err != nil {
		return err
	}
	if _, _, err := s.requireStackRead(r, stackID); err != nil {
		return err
	}
	if _, ok, err := s.repository.Find(r.Context(), stackID); err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	} else if !ok {
		return notFoundStack(r)
	}
	limit := parseDeploymentLimit(r.URL.Query().Get("limit"))
	items, err := s.repository.Deployments(r.Context(), stackID, limit)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	output := make([]map[string]any, 0, len(items))
	for _, item := range items {
		output = append(output, deploymentView(item))
	}
	return httpx.OK(w, map[string]any{"items": output, "limit": limit})
}

func (s *Service) enqueueDeployment(r *http.Request, stack Stack, action string, actorID int64) (Deployment, bool, error) {
	idempotencyKey := ""
	var err error
	if trackedDeploymentAction(action) {
		idempotencyKey, err = deploymentIdempotencyKey(r)
		if err != nil {
			return Deployment{}, false, err
		}
	}
	deployment, created, err := s.repository.EnqueueDeployment(
		r.Context(), stack.ID, stack.CurrentVersionID, action, actorID,
		idempotencyKey, httpx.RequestID(r),
	)
	if err != nil {
		return Deployment{}, false, databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	if created {
		s.signalDeployments()
		s.signalOutbox()
	}
	return deployment, created, nil
}

func (s *Service) cancelDeployment(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireMutation(r)
	if err != nil {
		return err
	}
	stackID, err := parsePathID(r, "id")
	if err != nil {
		return err
	}
	deploymentID, err := parseDeploymentID(r)
	if err != nil {
		return err
	}
	item, mode, err := s.repository.RequestDeploymentCancel(r.Context(), stackID, deploymentID)
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound(platformi18n.Text(r, "stack.deploymentNotFound"))
	}
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	if mode == "terminal" {
		return httpx.Conflict(platformi18n.Text(r, "stack.deploymentAlreadyFinished"))
	}
	if mode == "requested" {
		s.cancelActiveDeployment(item.ID)
	}
	s.signalOutbox()
	s.writeAudit(r.Context(), principal.ID, "docker.stack.deployment.cancel", strconv.FormatInt(item.ID, 10), map[string]any{
		"stackId": stackID, "deploymentId": item.ID, "mode": mode,
	})
	return httpx.OK(w, map[string]any{
		"ok": true, "deployment": deploymentView(item), "message": platformi18n.Text(r, "stack.deploymentCancelRequested"),
	})
}

func (s *Service) retryDeployment(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireMutation(r)
	if err != nil {
		return err
	}
	stackID, err := parsePathID(r, "id")
	if err != nil {
		return err
	}
	deploymentID, err := parseDeploymentID(r)
	if err != nil {
		return err
	}
	idempotencyKey, err := deploymentIdempotencyKey(r)
	if err != nil {
		return err
	}
	item, created, err := s.repository.RetryDeployment(
		r.Context(), stackID, deploymentID, principal.ID, idempotencyKey, httpx.RequestID(r),
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound(platformi18n.Text(r, "stack.deploymentNotFound"))
	}
	if err != nil {
		return httpx.Conflict(err.Error())
	}
	if created {
		s.signalDeployments()
		s.signalOutbox()
	}
	s.writeAudit(r.Context(), principal.ID, "docker.stack.deployment.retry", strconv.FormatInt(item.ID, 10), map[string]any{
		"stackId": stackID, "deploymentId": item.ID, "retryOf": deploymentID, "reused": !created,
	})
	return httpx.JSON(w, http.StatusAccepted, queuedDeploymentResponse(item, created, platformi18n.Text(r, "stack.deploymentQueued")))
}

func queuedDeploymentResponse(item Deployment, created bool, message string) map[string]any {
	return map[string]any{
		"ok": true, "queued": item.Status == "queued" || item.Status == "running", "deploymentId": item.ID,
		"deploymentStatus": item.Status, "reused": !created, "message": message,
	}
}

func deploymentView(item Deployment) map[string]any {
	return map[string]any{
		"id": item.ID, "stackId": item.StackID, "versionId": item.VersionID,
		"version": item.VersionNumber, "parentDeploymentId": item.ParentID, "attempt": item.Attempt,
		"action": item.Action, "status": item.Status, "output": item.Output,
		"errorMessage": item.ErrorMessage, "actor": item.ActorName,
		"sourceType": item.SourceType, "sourceRevision": item.SourceRevision,
		"sourceAuthor": item.SourceAuthor, "sourceMessage": item.SourceMessage,
		"startedAt": item.StartedAt, "claimedAt": item.ClaimedAt, "finishedAt": item.FinishedAt,
		"cancelRequestedAt": item.CancelRequested, "durationMs": item.DurationMS,
		"cancellable": item.Status == "queued" || (item.Status == "running" && item.CancelRequested == ""),
		"retryable":   item.Status == "failed" || item.Status == "cancelled",
	}
}

func trackedDeploymentAction(action string) bool {
	switch action {
	case "start", "rebuild", "redeploy":
		return true
	default:
		return false
	}
}

func deploymentIdempotencyKey(r *http.Request) (string, error) {
	value := strings.TrimSpace(r.Header.Get("Idempotency-Key"))
	if value == "" {
		return "", nil
	}
	if !idempotencyKeyPattern.MatchString(value) {
		return "", httpx.BadRequest(platformi18n.Text(r, "stack.invalidIdempotencyKey"))
	}
	return value, nil
}

func parseDeploymentID(r *http.Request) (int64, error) {
	value, err := strconv.ParseInt(r.PathValue("deploymentId"), 10, 64)
	if err != nil || value <= 0 {
		return 0, httpx.NotFound(platformi18n.Text(r, "stack.deploymentNotFound"))
	}
	return value, nil
}

func parseDeploymentLimit(value string) int {
	if value == "" {
		return 25
	}
	parsed, err := strconv.Atoi(value)
	if err != nil {
		return 25
	}
	return min(max(parsed, 10), 100)
}

func redactDeploymentText(value string, secrets map[string]string, limit int) string {
	values := make([]string, 0, len(secrets))
	for _, secret := range secrets {
		if secret != "" {
			values = append(values, secret)
		}
	}
	sort.Slice(values, func(i, j int) bool { return len(values[i]) > len(values[j]) })
	for _, secret := range values {
		value = strings.ReplaceAll(value, secret, "[REDACTED]")
	}
	if limit <= 0 || len(value) <= limit {
		return value
	}
	value = value[:limit]
	for value != "" && !utf8.ValidString(value) {
		value = value[:len(value)-1]
	}
	return value + "\n… [truncated]"
}

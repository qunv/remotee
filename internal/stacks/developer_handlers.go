package stacks

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/qunv/remotee/internal/access"
	"github.com/qunv/remotee/internal/platform/httpx"
	platformi18n "github.com/qunv/remotee/internal/platform/i18n"
)

var (
	domainPattern                  = regexp.MustCompile(`^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$`)
	composeEnvironmentPattern      = regexp.MustCompile(`\$\{([A-Za-z_][A-Za-z0-9_]*)(?:(:-|-)([^}]*))?\}`)
	composeEnvironmentWholePattern = regexp.MustCompile(`^\$\{([A-Za-z_][A-Za-z0-9_]*)(?:(:-|-)([^}]*))?\}$`)
)

func (s *Service) developerDetail(w http.ResponseWriter, r *http.Request) error {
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
	tasks, err := s.repository.ScheduledTasks(r.Context(), stackID)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	taskRuns, err := s.repository.ScheduledTaskRuns(r.Context(), stackID, 50)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	builds, err := s.repository.SourceBuildRuns(r.Context(), stackID, 50)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	routes, err := s.repository.StackRoutes(r.Context(), stackID)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	proxy, err := s.repository.EdgeProxyState(r.Context())
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	return httpx.OK(w, map[string]any{"tasks": scheduledTaskViews(tasks), "taskRuns": scheduledTaskRunViews(taskRuns), "builds": sourceBuildViews(builds), "routes": stackRouteViews(routes), "edgeProxy": edgeProxyView(proxy)})
}

type scheduledTaskInput struct {
	Name           string   `json:"name"`
	ServiceName    string   `json:"serviceName"`
	Command        []string `json:"command"`
	CronExpression string   `json:"cronExpression"`
	Timezone       string   `json:"timezone"`
	TimeoutSeconds int      `json:"timeoutSeconds"`
	Enabled        *bool    `json:"enabled"`
}

func (s *Service) createScheduledTask(w http.ResponseWriter, r *http.Request) error {
	return s.saveScheduledTask(w, r, 0)
}
func (s *Service) updateScheduledTask(w http.ResponseWriter, r *http.Request) error {
	id, err := parseAutomationID(r, "taskId")
	if err != nil {
		return err
	}
	return s.saveScheduledTask(w, r, id)
}
func (s *Service) saveScheduledTask(w http.ResponseWriter, r *http.Request, id int64) error {
	principal, err := s.requireMutation(r)
	if err != nil {
		return err
	}
	stackID, err := parsePathID(r, "id")
	if err != nil {
		return err
	}
	var input scheduledTaskInput
	if err = httpx.DecodeJSON(r, 1<<20, &input); err != nil {
		return err
	}
	input.Name = strings.TrimSpace(input.Name)
	input.ServiceName = strings.TrimSpace(input.ServiceName)
	input.CronExpression = strings.TrimSpace(input.CronExpression)
	input.Timezone = strings.TrimSpace(input.Timezone)
	if input.Timezone == "" {
		input.Timezone = "UTC"
	}
	if input.TimeoutSeconds == 0 {
		input.TimeoutSeconds = 300
	}
	if !automationNamePattern.MatchString(input.Name) || !resourceNamePattern.MatchString(input.ServiceName) || len(input.Command) == 0 || len(input.Command) > 64 || input.TimeoutSeconds < 1 || input.TimeoutSeconds > 86400 {
		return httpx.BadRequest(platformi18n.Text(r, "stack.invalidDeveloperPlatform"))
	}
	for _, arg := range input.Command {
		if strings.TrimSpace(arg) == "" || len(arg) > 8192 {
			return httpx.BadRequest(platformi18n.Text(r, "stack.invalidDeveloperPlatform"))
		}
	}
	stack, ok, err := s.repository.Find(r.Context(), stackID)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	if !ok {
		return notFoundStack(r)
	}
	services, _ := stack.Config["services"].(map[string]any)
	if _, exists := services[input.ServiceName]; !exists {
		return httpx.BadRequest(platformi18n.Text(r, "stack.taskServiceNotFound"))
	}
	schedule, err := parseCronSchedule(input.CronExpression, input.Timezone)
	if err != nil {
		return httpx.BadRequest(err.Error())
	}
	next, err := schedule.Next(time.Now())
	if err != nil {
		return httpx.BadRequest(err.Error())
	}
	item, err := s.repository.UpsertScheduledTask(r.Context(), ScheduledTask{ID: id, StackID: stackID, Name: input.Name, ServiceName: input.ServiceName, Command: input.Command, CronExpression: input.CronExpression, Timezone: input.Timezone, TimeoutSeconds: input.TimeoutSeconds, Enabled: boolValue(input.Enabled, true)}, principal.ID, next)
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound(platformi18n.Text(r, "stack.taskNotFound"))
	}
	if errors.Is(err, errScheduledTaskActive) {
		return httpx.Conflict(platformi18n.Text(r, "stack.taskAlreadyActive"))
	}
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	s.signalAutomation()
	s.writeAudit(r.Context(), principal.ID, "docker.stack.task.upsert", strconv.FormatInt(item.ID, 10), map[string]any{"stackId": stackID, "service": item.ServiceName, "cron": item.CronExpression})
	return httpx.OK(w, map[string]any{"ok": true, "task": scheduledTaskView(item)})
}
func (s *Service) deleteScheduledTask(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireMutation(r)
	if err != nil {
		return err
	}
	stackID, err := parsePathID(r, "id")
	if err != nil {
		return err
	}
	taskID, err := parseAutomationID(r, "taskId")
	if err != nil {
		return err
	}
	deleted, err := s.repository.DeleteScheduledTask(r.Context(), stackID, taskID)
	if errors.Is(err, errScheduledTaskActive) {
		return httpx.Conflict(platformi18n.Text(r, "stack.taskAlreadyActive"))
	}
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	if !deleted {
		return httpx.NotFound(platformi18n.Text(r, "stack.taskNotFound"))
	}
	s.writeAudit(r.Context(), principal.ID, "docker.stack.task.delete", strconv.FormatInt(taskID, 10), map[string]any{"stackId": stackID})
	return httpx.OK(w, map[string]any{"ok": true})
}
func (s *Service) runScheduledTaskNow(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireMutation(r)
	if err != nil {
		return err
	}
	stackID, err := parsePathID(r, "id")
	if err != nil {
		return err
	}
	taskID, err := parseAutomationID(r, "taskId")
	if err != nil {
		return err
	}
	run, err := s.repository.TriggerScheduledTask(r.Context(), stackID, taskID)
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound(platformi18n.Text(r, "stack.taskNotFound"))
	}
	if errors.Is(err, errScheduledTaskActive) {
		return httpx.Conflict(platformi18n.Text(r, "stack.taskAlreadyActive"))
	}
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	s.signalAutomation()
	s.writeAudit(r.Context(), principal.ID, "docker.stack.task.run", strconv.FormatInt(run.ID, 10), map[string]any{"stackId": stackID, "taskId": taskID})
	return httpx.JSON(w, http.StatusAccepted, map[string]any{"ok": true, "run": scheduledTaskRunView(run)})
}
func (s *Service) cancelScheduledTaskRun(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireMutation(r)
	if err != nil {
		return err
	}
	stackID, err := parsePathID(r, "id")
	if err != nil {
		return err
	}
	runID, err := parseAutomationID(r, "runId")
	if err != nil {
		return err
	}
	run, mode, err := s.repository.RequestScheduledTaskCancel(r.Context(), stackID, runID)
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound(platformi18n.Text(r, "stack.taskRunNotFound"))
	}
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	if mode == "terminal" {
		return httpx.Conflict(platformi18n.Text(r, "stack.taskAlreadyFinished"))
	}
	if mode == "requested" {
		s.cancelActiveTask(runID)
	} else if mode == "cancelled" {
		task, ok, loadErr := s.repository.ScheduledTask(r.Context(), stackID, run.TaskID)
		if loadErr != nil {
			return databaseError(platformi18n.Text(r, "stack.readFailed"), loadErr)
		}
		if ok {
			schedule, parseErr := parseCronSchedule(task.CronExpression, task.Timezone)
			if parseErr == nil {
				if next, nextErr := schedule.Next(time.Now()); nextErr == nil {
					if rescheduleErr := s.repository.RescheduleScheduledTask(r.Context(), task.ID, next); rescheduleErr != nil {
						return databaseError(platformi18n.Text(r, "stack.saveFailed"), rescheduleErr)
					}
				}
			}
		}
		s.signalOutbox()
	}
	s.writeAudit(r.Context(), principal.ID, "docker.stack.task.cancel", strconv.FormatInt(runID, 10), map[string]any{"stackId": stackID, "mode": mode})
	return httpx.OK(w, map[string]any{"ok": true, "run": scheduledTaskRunView(run)})
}

func (s *Service) triggerSourceBuild(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireMutation(r)
	if err != nil {
		return err
	}
	stackID, err := parsePathID(r, "id")
	if err != nil {
		return err
	}
	source, ok, err := s.repository.GitSource(r.Context(), stackID)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	if !ok || !source.BuildEnabled {
		return httpx.BadRequest(platformi18n.Text(r, "stack.buildNotConfigured"))
	}
	var input struct {
		Revision string `json:"revision"`
	}
	if r.ContentLength != 0 {
		if err = httpx.DecodeJSON(r, 1<<20, &input); err != nil {
			return err
		}
	}
	input.Revision = strings.TrimSpace(input.Revision)
	if input.Revision == "" {
		input.Revision = source.LastRevision
	}
	if len(input.Revision) > 128 {
		return httpx.BadRequest(platformi18n.Text(r, "stack.invalidDeveloperPlatform"))
	}
	run, _, err := s.repository.EnqueueSourceBuild(r.Context(), stackID, principal.ID, input.Revision, "")
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	s.signalAutomation()
	s.writeAudit(r.Context(), principal.ID, "docker.stack.build.queue", strconv.FormatInt(run.ID, 10), map[string]any{"stackId": stackID, "revision": input.Revision})
	return httpx.JSON(w, http.StatusAccepted, map[string]any{"ok": true, "build": sourceBuildView(run)})
}

type stackRouteInput struct {
	Domain      string `json:"domain"`
	ServiceName string `json:"serviceName"`
	TargetPort  int    `json:"targetPort"`
	TLSMode     string `json:"tlsMode"`
	Enabled     *bool  `json:"enabled"`
}

func (s *Service) createStackRoute(w http.ResponseWriter, r *http.Request) error {
	return s.saveStackRoute(w, r, 0)
}
func (s *Service) updateStackRoute(w http.ResponseWriter, r *http.Request) error {
	id, err := parseAutomationID(r, "routeId")
	if err != nil {
		return err
	}
	return s.saveStackRoute(w, r, id)
}
func (s *Service) saveStackRoute(w http.ResponseWriter, r *http.Request, id int64) error {
	principal, err := s.requireMutation(r)
	if err != nil {
		return err
	}
	if principal.Role != access.RoleAdmin {
		return httpx.Forbidden(platformi18n.Text(r, "stack.routeAdminOnly"))
	}
	stackID, err := parsePathID(r, "id")
	if err != nil {
		return err
	}
	var input stackRouteInput
	if err = httpx.DecodeJSON(r, 1<<20, &input); err != nil {
		return err
	}
	input.Domain = strings.ToLower(strings.TrimSpace(input.Domain))
	input.ServiceName = strings.TrimSpace(input.ServiceName)
	input.TLSMode = strings.ToLower(strings.TrimSpace(input.TLSMode))
	if input.TLSMode == "" {
		input.TLSMode = "auto"
	}
	if !validRouteDomain(input.Domain) || !resourceNamePattern.MatchString(input.ServiceName) ||
		input.TargetPort < 1 || input.TargetPort > 65535 ||
		(input.TLSMode != "off" && input.TLSMode != "auto" && input.TLSMode != "internal") {
		return httpx.BadRequest(platformi18n.Text(r, "stack.invalidDeveloperPlatform"))
	}
	stack, ok, err := s.repository.Find(r.Context(), stackID)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	if !ok {
		return notFoundStack(r)
	}
	if !routeTargetPublished(stack.Config, stack.Environment, input.ServiceName, input.TargetPort) {
		return httpx.BadRequest(platformi18n.Text(r, "stack.routeTargetNotPublished"))
	}
	item, err := s.repository.UpsertStackRoute(r.Context(), StackRoute{
		ID: id, StackID: stackID, Domain: input.Domain, ServiceName: input.ServiceName,
		TargetPort: input.TargetPort, TLSMode: input.TLSMode, Enabled: boolValue(input.Enabled, true),
	}, principal.ID)
	if errors.Is(err, pgx.ErrNoRows) {
		return httpx.NotFound(platformi18n.Text(r, "stack.routeNotFound"))
	}
	if isUniqueViolation(err) {
		return httpx.Conflict(platformi18n.Text(r, "stack.routeDuplicate"))
	}
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	s.writeAudit(r.Context(), principal.ID, "docker.stack.route.upsert", strconv.FormatInt(item.ID, 10), map[string]any{"stackId": stackID, "domain": item.Domain, "port": item.TargetPort})
	return httpx.OK(w, map[string]any{"ok": true, "route": stackRouteView(item)})
}
func (s *Service) deleteStackRoute(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireMutation(r)
	if err != nil {
		return err
	}
	if principal.Role != access.RoleAdmin {
		return httpx.Forbidden(platformi18n.Text(r, "stack.routeAdminOnly"))
	}
	stackID, err := parsePathID(r, "id")
	if err != nil {
		return err
	}
	routeID, err := parseAutomationID(r, "routeId")
	if err != nil {
		return err
	}
	deleted, err := s.repository.DeleteStackRoute(r.Context(), stackID, routeID)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.saveFailed"), err)
	}
	if !deleted {
		return httpx.NotFound(platformi18n.Text(r, "stack.routeNotFound"))
	}
	return httpx.OK(w, map[string]any{"ok": true})
}
func (s *Service) previewEdgeProxy(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireMutation(r)
	if err != nil {
		return err
	}
	if principal.Role != access.RoleAdmin {
		return httpx.Forbidden(platformi18n.Text(r, "stack.routeAdminOnly"))
	}
	var input edgeProxyApplyInput
	if r.ContentLength != 0 {
		if err = httpx.DecodeJSON(r, 1<<20, &input); err != nil {
			return err
		}
	}
	preview, err := s.edgeProxyPreview(r.Context(), input)
	if err != nil {
		return err
	}
	return httpx.OK(w, preview)
}
func (s *Service) applyEdgeProxy(w http.ResponseWriter, r *http.Request) error {
	principal, err := s.requireMutation(r)
	if err != nil {
		return err
	}
	if principal.Role != access.RoleAdmin {
		return httpx.Forbidden(platformi18n.Text(r, "stack.routeAdminOnly"))
	}
	var input edgeProxyApplyInput
	if r.ContentLength != 0 {
		if err = httpx.DecodeJSON(r, 1<<20, &input); err != nil {
			return err
		}
	}
	result, err := s.applyEdgeProxyConfig(r.Context(), input, principal.ID)
	if err != nil {
		return err
	}
	return httpx.OK(w, result)
}

func validRouteDomain(value string) bool {
	if value == "localhost" {
		return true
	}
	return len(value) <= 253 && domainPattern.MatchString(value) && !strings.Contains(value, "..")
}

func routeTargetPublished(config map[string]any, environment map[string]string, serviceName string, publishedPort int) bool {
	services, _ := config["services"].(map[string]any)
	service, _ := services[serviceName].(map[string]any)
	ports, _ := service["ports"].([]any)
	for _, raw := range ports {
		switch port := raw.(type) {
		case map[string]any:
			if numericValue(expandComposeEnvironment(fmt.Sprint(port["published"]), environment)) == publishedPort {
				return true
			}
		case string:
			parts := strings.Split(expandComposeEnvironment(port, environment), ":")
			if len(parts) >= 2 {
				value := strings.Split(parts[len(parts)-2], "/")[0]
				parsed, _ := strconv.Atoi(value)
				if parsed == publishedPort {
					return true
				}
			}
		}
	}
	return false
}

func expandComposeEnvironment(value string, environment map[string]string) string {
	return composeEnvironmentPattern.ReplaceAllStringFunc(value, func(match string) string {
		parts := composeEnvironmentWholePattern.FindStringSubmatch(match)
		if len(parts) == 0 {
			return match
		}
		current, exists := environment[parts[1]]
		if exists && (parts[2] != ":-" || current != "") {
			return current
		}
		if parts[2] != "" {
			return parts[3]
		}
		return ""
	})
}

func isUniqueViolation(err error) bool {
	var postgresError *pgconn.PgError
	return errors.As(err, &postgresError) && postgresError.Code == "23505"
}

func numericValue(value any) int {
	switch current := value.(type) {
	case float64:
		return int(current)
	case int:
		return current
	case int64:
		return int(current)
	case json.Number:
		parsed, _ := strconv.Atoi(current.String())
		return parsed
	case string:
		parsed, _ := strconv.Atoi(current)
		return parsed
	default:
		return 0
	}
}

func scheduledTaskView(item ScheduledTask) map[string]any {
	return map[string]any{"id": item.ID, "stackId": item.StackID, "name": item.Name, "serviceName": item.ServiceName, "command": item.Command, "cronExpression": item.CronExpression, "timezone": item.Timezone, "timeoutSeconds": item.TimeoutSeconds, "enabled": item.Enabled, "nextRunAt": item.NextRunAt, "createdAt": item.CreatedAt, "updatedAt": item.UpdatedAt}
}
func scheduledTaskViews(items []ScheduledTask) []map[string]any {
	output := make([]map[string]any, 0, len(items))
	for _, item := range items {
		output = append(output, scheduledTaskView(item))
	}
	return output
}
func scheduledTaskRunView(item ScheduledTaskRun) map[string]any {
	return map[string]any{"id": item.ID, "taskId": item.TaskID, "stackId": item.StackID, "status": item.Status, "containerId": item.ContainerID, "exitCode": item.ExitCode, "output": item.Output, "errorMessage": item.ErrorMessage, "startedAt": item.StartedAt, "cancelRequestedAt": item.CancelRequested, "finishedAt": item.FinishedAt}
}
func scheduledTaskRunViews(items []ScheduledTaskRun) []map[string]any {
	output := make([]map[string]any, 0, len(items))
	for _, item := range items {
		output = append(output, scheduledTaskRunView(item))
	}
	return output
}
func sourceBuildView(item SourceBuildRun) map[string]any {
	return map[string]any{"id": item.ID, "stackId": item.StackID, "revision": item.Revision, "status": item.Status, "imageReference": item.ImageReference, "imageDigest": item.ImageDigest, "output": item.Output, "errorMessage": item.ErrorMessage, "startedAt": item.StartedAt, "finishedAt": item.FinishedAt}
}
func sourceBuildViews(items []SourceBuildRun) []map[string]any {
	output := make([]map[string]any, 0, len(items))
	for _, item := range items {
		output = append(output, sourceBuildView(item))
	}
	return output
}
func stackRouteView(item StackRoute) map[string]any {
	return map[string]any{"id": item.ID, "stackId": item.StackID, "domain": item.Domain, "serviceName": item.ServiceName, "targetPort": item.TargetPort, "tlsMode": item.TLSMode, "enabled": item.Enabled, "status": item.Status, "certificateStatus": item.CertificateStatus, "lastError": item.LastError, "createdAt": item.CreatedAt, "updatedAt": item.UpdatedAt}
}
func stackRouteViews(items []StackRoute) []map[string]any {
	output := make([]map[string]any, 0, len(items))
	for _, item := range items {
		output = append(output, stackRouteView(item))
	}
	return output
}
func edgeProxyView(item EdgeProxyState) map[string]any {
	return map[string]any{"httpPort": item.HTTPPort, "httpsPort": item.HTTPSPort, "configRevision": item.ConfigRevision, "appliedRevision": item.AppliedRevision, "status": item.Status, "lastError": item.LastError, "updatedAt": item.UpdatedAt}
}
func configRevision(value string) string {
	sum := sha256.Sum256([]byte(value))
	return hex.EncodeToString(sum[:])
}

var _ = fmt.Sprintf

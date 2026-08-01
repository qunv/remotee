package stacks

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"os"
	"strings"
	"time"
)

func (s *Service) automationWorker(ctx context.Context) {
	defer s.lifecycle.wg.Done()
	ticker := time.NewTicker(5 * time.Second)
	defer ticker.Stop()
	for {
		processed, err := s.processAutomationWork(ctx)
		if err != nil && !errors.Is(err, context.Canceled) {
			s.logger.Error("process stack automation", "error", err)
		}
		if processed {
			continue
		}
		select {
		case <-ctx.Done():
			return
		case <-s.lifecycle.automationWake:
		case <-ticker.C:
		}
	}
}

func (s *Service) processAutomationWork(ctx context.Context) (bool, error) {
	if processed, err := s.processNextPreview(ctx); processed || err != nil {
		return processed, err
	}
	if processed, err := s.processNextHealthPolicy(ctx); processed || err != nil {
		return processed, err
	}
	if !s.readOnly && !s.engine.ReadOnly() {
		if processed, err := s.processDeveloperWork(ctx); processed || err != nil {
			return processed, err
		}
		if processed, err := s.repository.ClaimDueRestoreDrill(ctx); processed || err != nil {
			if processed {
				s.signalOutbox()
			}
			return processed, err
		}
		if processed, err := s.processNextRestoreRun(ctx); processed || err != nil {
			return processed, err
		}
		if _, _, queued, err := s.repository.ClaimBackupSchedule(ctx); err != nil {
			return false, err
		} else if queued {
			s.signalOutbox()
			return true, nil
		}
		if processed, err := s.processNextBackupRun(ctx); processed || err != nil {
			return processed, err
		}
	}
	return false, nil
}

func (s *Service) processNextHealthPolicy(ctx context.Context) (bool, error) {
	policy, ok, err := s.repository.ClaimHealthPolicy(ctx)
	if err != nil || !ok {
		return ok, err
	}
	observation := healthObservation{At: time.Now().UTC()}
	checkCtx, cancel := context.WithTimeout(ctx, time.Duration(policy.TimeoutSeconds)*time.Second)
	defer cancel()
	if policy.Mode == "http" {
		observation.Healthy, observation.Message = s.checkHTTPHealth(checkCtx, policy.EndpointURL)
	} else {
		observation.Healthy, observation.Message = s.checkDockerHealth(checkCtx, policy.StackID, policy.StackKey, policy.ServiceName)
	}
	finishCtx, finishCancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer finishCancel()
	if err := s.repository.CompleteHealthObservation(finishCtx, policy, observation); err != nil {
		return true, err
	}
	s.signalOutbox()
	return true, nil
}

func (s *Service) checkHTTPHealth(ctx context.Context, endpoint string) (bool, string) {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return false, err.Error()
	}
	request.Header.Set("User-Agent", "Remotee-Health/1.0")
	response, err := s.httpClient.Do(request)
	if err != nil {
		return false, err.Error()
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode >= 400 {
		return false, fmt.Sprintf("HTTP %d", response.StatusCode)
	}
	return true, fmt.Sprintf("HTTP %d", response.StatusCode)
}

func (s *Service) checkDockerHealth(ctx context.Context, stackID int64, stackKey, serviceName string) (bool, string) {
	stack, ok, err := s.repository.Find(ctx, stackID)
	if err != nil {
		return false, err.Error()
	}
	if !ok {
		return false, "Managed stack was not found"
	}
	services, err := s.targets.Inspect(ctx, stack.ServerID, stackKey)
	if err != nil {
		return false, err.Error()
	}
	if len(services) == 0 {
		return false, "Compose project has no running services"
	}
	matched := 0
	unhealthy := make([]string, 0)
	for _, service := range services {
		name := firstMapString(service, "Service", "service", "Name", "name")
		if serviceName != "" && name != serviceName {
			continue
		}
		matched++
		state := strings.ToLower(firstMapString(service, "State", "state"))
		health := strings.ToLower(firstMapString(service, "Health", "health"))
		if state != "running" || health == "unhealthy" || health == "starting" {
			unhealthy = append(unhealthy, fmt.Sprintf("%s(state=%s health=%s)", name, state, health))
		}
	}
	if matched == 0 {
		return false, "Configured Compose service was not found"
	}
	if len(unhealthy) > 0 {
		return false, strings.Join(unhealthy, ", ")
	}
	return true, fmt.Sprintf("%d Compose service(s) healthy", matched)
}

func firstMapString(value map[string]any, keys ...string) string {
	for _, key := range keys {
		if current, ok := value[key]; ok {
			return strings.TrimSpace(fmt.Sprint(current))
		}
	}
	return ""
}

func (s *Service) processNextBackupRun(ctx context.Context) (bool, error) {
	schedule, run, ok, err := s.repository.ClaimBackupRun(ctx)
	if err != nil || !ok {
		return ok, err
	}
	s.signalOutbox()
	operationCtx, cancel := context.WithTimeout(ctx, 30*time.Minute)
	objectKey, localPath, size, checksum, output, operationErr := s.executeBackup(operationCtx, schedule, run)
	cancel()
	status := "succeeded"
	errorMessage := ""
	if operationErr != nil {
		status = "failed"
		errorMessage = operationErr.Error()
	}
	finishCtx, finishCancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
	defer finishCancel()
	if err := s.repository.FinishBackupRun(
		finishCtx, schedule, run, status, objectKey, localPath, size, checksum,
		redactDeploymentText(output, nil, backupOutputLimit),
		redactDeploymentText(errorMessage, nil, deploymentErrorLimit),
	); err != nil {
		return true, err
	}
	if status == "failed" && localPath != "" {
		_ = os.Remove(localPath)
	}
	if status == "succeeded" {
		s.pruneBackupArtifacts(finishCtx, schedule)
	}
	s.signalOutbox()
	return true, nil
}

func (s *Service) processNextRestoreRun(ctx context.Context) (bool, error) {
	schedule, source, restore, ok, err := s.repository.ClaimRestoreRun(ctx)
	if err != nil || !ok {
		return ok, err
	}
	s.signalOutbox()
	operationCtx, cancel := context.WithTimeout(ctx, 60*time.Minute)
	actualChecksum, output, operationErr := s.executeRestore(operationCtx, schedule, source, restore)
	cancel()
	status := "succeeded"
	errorMessage := ""
	if operationErr != nil {
		status = "failed"
		errorMessage = operationErr.Error()
	}
	finishCtx, finishCancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
	defer finishCancel()
	if err := s.repository.FinishRestoreRun(
		finishCtx, restore, status, actualChecksum,
		redactDeploymentText(output, nil, backupOutputLimit),
		redactDeploymentText(errorMessage, nil, deploymentErrorLimit),
	); err != nil {
		return true, err
	}
	s.signalOutbox()
	return true, nil
}

func (s *Service) notificationDeliveryWorker(ctx context.Context) {
	defer s.lifecycle.wg.Done()
	ticker := time.NewTicker(2 * time.Second)
	defer ticker.Stop()
	for {
		processed, err := s.processNextNotificationDelivery(ctx)
		if err != nil && !errors.Is(err, context.Canceled) {
			s.logger.Error("deliver routed notification", "error", err)
		}
		if processed {
			continue
		}
		select {
		case <-ctx.Done():
			return
		case <-s.lifecycle.notificationWake:
		case <-ticker.C:
		}
	}
}

func (s *Service) processNextNotificationDelivery(ctx context.Context) (bool, error) {
	item, ok, err := s.repository.ClaimNotificationDelivery(ctx)
	if err != nil || !ok {
		return ok, err
	}
	deliveryCtx, cancel := context.WithTimeout(ctx, 20*time.Second)
	status, body, messageID, deliveryErr := s.deliverNotification(deliveryCtx, item)
	cancel()
	finishCtx, finishCancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer finishCancel()
	body = truncateRunes(body, 8192)
	messageID = truncateRunes(messageID, 255)
	if deliveryErr == nil {
		return true, s.repository.CompleteNotificationDelivery(finishCtx, item.ID, status, body, messageID)
	}
	delay := time.Duration(1<<min(item.Attempts, 6)) * time.Second
	if err := s.repository.FailNotificationDelivery(finishCtx, item.ID, status, body, deliveryErr, delay); err != nil {
		return true, err
	}
	return true, deliveryErr
}

func (s *Service) webhookDeliveryWorker(ctx context.Context) {
	defer s.lifecycle.wg.Done()
	ticker := time.NewTicker(2 * time.Second)
	defer ticker.Stop()
	for {
		processed, err := s.processNextWebhookDelivery(ctx)
		if err != nil && !errors.Is(err, context.Canceled) {
			s.logger.Error("deliver automation webhook", "error", err)
		}
		if processed {
			continue
		}
		select {
		case <-ctx.Done():
			return
		case <-s.lifecycle.webhookWake:
		case <-ticker.C:
		}
	}
}

func (s *Service) processNextWebhookDelivery(ctx context.Context) (bool, error) {
	item, ok, err := s.repository.ClaimWebhookDelivery(ctx)
	if err != nil || !ok {
		return ok, err
	}
	deliveryCtx, cancel := context.WithTimeout(ctx, 20*time.Second)
	status, body, deliveryErr := s.deliverWebhook(deliveryCtx, item)
	cancel()
	finishCtx, finishCancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer finishCancel()
	body = truncateRunes(body, 8192)
	if deliveryErr == nil {
		return true, s.repository.CompleteWebhookDelivery(finishCtx, item.ID, status, body)
	}
	delay := time.Duration(1<<min(item.Attempts, 6)) * time.Second
	if err := s.repository.FailWebhookDelivery(finishCtx, item.ID, status, body, deliveryErr, delay); err != nil {
		return true, err
	}
	return true, deliveryErr
}

package stacks

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"sync"
	"time"
)

const deploymentWorkerCount = 2

type deploymentLifecycle struct {
	cancel context.CancelFunc
	wg     sync.WaitGroup

	deploymentWake   chan struct{}
	outboxWake       chan struct{}
	automationWake   chan struct{}
	webhookWake      chan struct{}
	notificationWake chan struct{}
	targetWake       chan struct{}

	activeMu    sync.Mutex
	active      map[int64]context.CancelFunc
	activeTasks map[int64]context.CancelFunc
}

func newDeploymentLifecycle() deploymentLifecycle {
	return deploymentLifecycle{
		deploymentWake:   make(chan struct{}, 1),
		outboxWake:       make(chan struct{}, 1),
		automationWake:   make(chan struct{}, 1),
		webhookWake:      make(chan struct{}, 1),
		notificationWake: make(chan struct{}, 1),
		targetWake:       make(chan struct{}, 1),
		active:           map[int64]context.CancelFunc{},
		activeTasks:      map[int64]context.CancelFunc{},
	}
}

func (s *Service) Start(parent context.Context) {
	if s.lifecycle.cancel != nil {
		return
	}
	ctx, cancel := context.WithCancel(parent)
	s.lifecycle.cancel = cancel

	reconcileCtx, reconcileCancel := context.WithTimeout(context.WithoutCancel(parent), 10*time.Second)
	interrupted, err := s.repository.ReconcileDeployments(reconcileCtx)
	if err != nil {
		s.logger.Error("reconcile stack deployment queue", "error", err)
	} else if interrupted > 0 {
		s.logger.Warn("reconciled interrupted stack deployments", "count", interrupted)
	}
	if err := s.repository.ReconcileAutomation(reconcileCtx); err != nil {
		s.logger.Error("reconcile stack automation", "error", err)
	}
	if err := s.repository.ReconcileTerminalSessions(reconcileCtx); err != nil {
		s.logger.Error("reconcile terminal sessions", "error", err)
	}
	if err := s.repository.ReconcileDeveloperJobs(reconcileCtx); err != nil {
		s.logger.Error("reconcile stack developer jobs", "error", err)
	}
	reconcileCancel()

	if !s.readOnly && !s.engine.ReadOnly() {
		for worker := 0; worker < deploymentWorkerCount; worker++ {
			s.lifecycle.wg.Add(1)
			go s.deploymentWorker(ctx, worker+1)
		}
	}
	s.lifecycle.wg.Add(5)
	go s.outboxWorker(ctx)
	go s.automationWorker(ctx)
	go s.webhookDeliveryWorker(ctx)
	go s.notificationDeliveryWorker(ctx)
	go s.targetHealthWorker(ctx)
	s.signalDeployments()
	s.signalOutbox()
	s.signalAutomation()
	s.signalWebhooks()
	s.signalNotifications()
	s.signalTargets()
}

func (s *Service) Close(ctx context.Context) error {
	if s.lifecycle.cancel == nil {
		return nil
	}
	s.lifecycle.cancel()
	done := make(chan struct{})
	go func() {
		s.lifecycle.wg.Wait()
		close(done)
	}()
	select {
	case <-done:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (s *Service) signalDeployments() {
	select {
	case s.lifecycle.deploymentWake <- struct{}{}:
	default:
	}
}

func (s *Service) signalOutbox() {
	select {
	case s.lifecycle.outboxWake <- struct{}{}:
	default:
	}
}

func (s *Service) signalAutomation() {
	select {
	case s.lifecycle.automationWake <- struct{}{}:
	default:
	}
}

func (s *Service) signalWebhooks() {
	select {
	case s.lifecycle.webhookWake <- struct{}{}:
	default:
	}
}

func (s *Service) signalNotifications() {
	select {
	case s.lifecycle.notificationWake <- struct{}{}:
	default:
	}
}

func (s *Service) signalTargets() {
	select {
	case s.lifecycle.targetWake <- struct{}{}:
	default:
	}
}

func (s *Service) deploymentWorker(ctx context.Context, worker int) {
	defer s.lifecycle.wg.Done()
	ticker := time.NewTicker(2 * time.Second)
	defer ticker.Stop()
	for {
		processed, err := s.processNextDeployment(ctx)
		if err != nil && !errors.Is(err, context.Canceled) {
			s.logger.Error("process stack deployment", "worker", worker, "error", err)
		}
		if processed {
			continue
		}
		select {
		case <-ctx.Done():
			return
		case <-s.lifecycle.deploymentWake:
		case <-ticker.C:
		}
	}
}

func (s *Service) processNextDeployment(ctx context.Context) (bool, error) {
	deployment, ok, err := s.repository.ClaimDeployment(ctx)
	if err != nil || !ok {
		return ok, err
	}
	s.signalOutbox()
	operationCtx, cancel := context.WithCancel(ctx)
	s.lifecycle.activeMu.Lock()
	s.lifecycle.active[deployment.ID] = cancel
	s.lifecycle.activeMu.Unlock()
	defer func() {
		cancel()
		s.lifecycle.activeMu.Lock()
		delete(s.lifecycle.active, deployment.ID)
		s.lifecycle.activeMu.Unlock()
	}()

	stack, found, loadErr := s.repository.FindVersionStack(operationCtx, deployment.StackID, deployment.VersionID)
	if loadErr != nil || !found {
		cause := loadErr
		if cause == nil {
			cause = fmt.Errorf("deployment version no longer exists")
		}
		s.finishDeployment(deployment, Stack{}, "failed", "", cause.Error())
		return true, nil
	}

	output, operationErr := s.executeDeployment(operationCtx, stack, deployment.Action)
	status := "succeeded"
	errorMessage := ""
	if operationErr != nil {
		status = "failed"
		errorMessage = operationErr.Error()
		checkCtx, checkCancel := context.WithTimeout(context.Background(), 3*time.Second)
		cancelRequested, checkErr := s.repository.DeploymentCancelRequested(checkCtx, deployment.ID)
		checkCancel()
		if checkErr == nil && cancelRequested {
			status = "cancelled"
		}
	}
	s.finishDeployment(deployment, stack, status, output, errorMessage)
	return true, nil
}

func (s *Service) executeDeployment(ctx context.Context, stack Stack, action string) (string, error) {
	composeAction := action
	switch action {
	case "create", "update", "rollback":
		composeAction = "start"
	}
	output, err := s.targets.Deploy(ctx, stack.ServerID, stack.Key, stack.ComposeYAML, stack.Environment, stack.Secrets, composeAction)
	if err != nil {
		return output, err
	}
	markCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer cancel()
	if err := s.repository.MarkDeployed(markCtx, stack.ID, stack.CurrentVersionID); err != nil {
		return output, err
	}
	return output, nil
}

func (s *Service) finishDeployment(deployment Deployment, stack Stack, status, output, errorMessage string) {
	secrets := stack.Secrets
	finishCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := s.repository.FinishDeployment(
		finishCtx,
		deployment.ID,
		status,
		redactDeploymentText(output, secrets, deploymentOutputLimit),
		redactDeploymentText(errorMessage, secrets, deploymentErrorLimit),
	); err != nil {
		s.logger.Error("finish stack deployment", "deployment_id", deployment.ID, "status", status, "error", err)
		return
	}
	s.signalOutbox()
}

func (s *Service) cancelActiveDeployment(id int64) bool {
	s.lifecycle.activeMu.Lock()
	cancel := s.lifecycle.active[id]
	s.lifecycle.activeMu.Unlock()
	if cancel == nil {
		return false
	}
	cancel()
	return true
}

func (s *Service) outboxWorker(ctx context.Context) {
	defer s.lifecycle.wg.Done()
	ticker := time.NewTicker(2 * time.Second)
	defer ticker.Stop()
	for {
		processed, err := s.publishNextOutboxEvent(ctx)
		if err != nil && !errors.Is(err, context.Canceled) {
			s.logger.Error("publish event outbox", "error", err)
		}
		if processed {
			continue
		}
		select {
		case <-ctx.Done():
			return
		case <-s.lifecycle.outboxWake:
		case <-ticker.C:
		}
	}
}

func (s *Service) publishNextOutboxEvent(ctx context.Context) (bool, error) {
	event, ok, err := s.repository.ClaimOutboxEvent(ctx)
	if err != nil || !ok {
		return ok, err
	}
	webhookDeliveries, prepareErr := s.repository.PrepareWebhookDeliveries(ctx, event)
	if prepareErr == nil {
		var notificationDeliveries int64
		notificationDeliveries, prepareErr = s.repository.PrepareNotificationDeliveries(ctx, event)
		if prepareErr == nil {
			s.logger.Info("domain event", "event_type", event.EventType, "aggregate_type", event.AggregateType,
				"aggregate_id", event.AggregateID, "schema_version", event.SchemaVersion,
				"webhook_deliveries", webhookDeliveries, "notification_deliveries", notificationDeliveries,
				"payload", event.Payload)
			if webhookDeliveries > 0 {
				s.signalWebhooks()
			}
			if notificationDeliveries > 0 {
				s.signalNotifications()
			}
		}
	}
	if prepareErr != nil {
		delay := time.Duration(1<<min(event.Attempts, 6)) * time.Second
		_ = s.repository.FailOutboxEvent(context.WithoutCancel(ctx), event.ID, prepareErr, delay)
		return true, prepareErr
	}
	completeCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 3*time.Second)
	defer cancel()
	if err := s.repository.CompleteOutboxEvent(completeCtx, event.ID); err != nil {
		delay := time.Duration(1<<min(event.Attempts, 6)) * time.Second
		_ = s.repository.FailOutboxEvent(completeCtx, event.ID, err, delay)
		return true, err
	}
	return true, nil
}

func serviceLogger(logger *slog.Logger) *slog.Logger {
	if logger == nil {
		return slog.Default()
	}
	return logger
}

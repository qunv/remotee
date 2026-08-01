package stacks

import (
	"context"
	"errors"
	"time"
)

func (s *Service) targetHealthWorker(ctx context.Context) {
	defer s.lifecycle.wg.Done()
	ticker := time.NewTicker(30 * time.Second)
	defer ticker.Stop()
	for {
		if err := s.refreshTargetHealth(ctx); err != nil && !errors.Is(err, context.Canceled) {
			s.logger.Error("refresh Docker target health", "error", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-s.lifecycle.targetWake:
		case <-ticker.C:
		}
	}
}

func (s *Service) refreshTargetHealth(ctx context.Context) error {
	servers, err := s.repository.Servers(ctx)
	if err != nil {
		return err
	}
	for _, server := range servers {
		if !server.Enabled {
			continue
		}
		checkCtx, cancel := context.WithTimeout(ctx, time.Duration(server.TimeoutSeconds)*time.Second)
		available, message := s.targets.Available(checkCtx, server.ID)
		cancel()
		status := "healthy"
		if !available {
			status = "unhealthy"
		}
		updateCtx, updateCancel := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
		if err := s.repository.UpdateServerHealth(updateCtx, server.ID, status, truncateRunes(message, 2000), time.Now().UTC()); err != nil {
			updateCancel()
			return err
		}
		updateCancel()
	}
	return nil
}

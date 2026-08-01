package stacks

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	platformcrypto "github.com/qunv/remotee/internal/platform/crypto"
)

func (s *Service) processNextPreview(ctx context.Context) (bool, error) {
	policy, preview, ok, err := s.repository.ClaimPreviewWork(ctx)
	if err != nil || !ok {
		return ok, err
	}
	operationCtx, cancel := context.WithTimeout(ctx, 20*time.Minute)
	defer cancel()
	switch preview.Status {
	case "queued":
		err = s.provisionPreview(operationCtx, policy, preview)
	case "building":
		err = s.advancePreviewBuild(operationCtx, policy, preview)
	case "deploying":
		err = s.advancePreviewDeployment(operationCtx, policy, preview)
	case "closing":
		err = s.cleanupPreview(operationCtx, policy, preview)
	default:
		err = s.repository.ReleasePreview(operationCtx, preview.ID, preview.Status, preview.LastError, 30*time.Second)
	}
	if err != nil {
		finishCtx, finishCancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
		defer finishCancel()
		_ = s.repository.ReleasePreview(finishCtx, preview.ID, preview.Status, err.Error(), previewBackoff(preview))
		return true, err
	}
	return true, nil
}

func previewBackoff(item PreviewEnvironment) time.Duration {
	if item.Status == "building" || item.Status == "deploying" {
		return 5 * time.Second
	}
	return 15 * time.Second
}

func (s *Service) provisionPreview(ctx context.Context, policy PreviewPolicy, preview PreviewEnvironment) error {
	base, ok, err := s.repository.Find(ctx, policy.StackID)
	if err != nil || !ok {
		if err == nil {
			err = fmt.Errorf("base stack no longer exists")
		}
		return err
	}
	server, ok, err := s.repository.Server(ctx, base.ServerID)
	if err != nil || !ok || server.Type != "local" {
		return fmt.Errorf("preview environments currently require the local Docker target")
	}
	environment, err := s.repository.EnsurePreviewEnvironment(ctx, base.ProjectID, policy.CreatedBy,
		preview.EnvironmentKey, "Preview "+preview.ExternalID)
	if err != nil {
		return err
	}
	child, exists, err := s.repository.FindPreviewStack(ctx, base.ID, preview.EnvironmentKey)
	if err != nil {
		return err
	}
	if !exists {
		stackKey := previewStackKey(base.Key, preview.ExternalID)
		environmentValues := copyStringMap(base.Environment)
		environmentValues[policy.PublishedPortEnv] = strconv.Itoa(preview.PublishedPort)
		secrets := map[string]string{}
		if policy.SecretPolicy == "inherit" && !preview.Forked {
			secrets = copyStringMap(base.Secrets)
		}
		payload := StackPayload{
			ProjectID: base.ProjectID, EnvironmentID: environment.ID, ServerID: base.ServerID,
			ParentStackID: base.ID, PreviewKey: preview.EnvironmentKey,
			Key: stackKey, Name: base.Name + " · " + preview.EnvironmentKey,
			Description: "Ephemeral preview for " + preview.ExternalID,
			ComposeYAML: base.ComposeYAML, Environment: environmentValues, Secrets: secrets,
			Note: "Preview " + preview.ExternalID + " @ " + truncateRunes(preview.SourceRevision, 40),
		}
		validation, err := s.targets.Validate(ctx, base.ServerID, payload.Key, payload.ComposeYAML,
			payload.Environment, payload.Secrets, false)
		if err != nil {
			return err
		}
		child, exists, err = s.repository.Create(ctx, payload, validation.Config, policy.CreatedBy)
		if err != nil {
			return err
		}
		if !exists {
			return fmt.Errorf("preview stack key already exists")
		}
	}
	source, ok, err := s.repository.GitSource(ctx, base.ID)
	if err != nil || !ok || !source.BuildEnabled {
		if err == nil {
			err = fmt.Errorf("base stack source build is unavailable")
		}
		return err
	}
	if _, exists, err := s.repository.GitSource(ctx, child.ID); err != nil {
		return err
	} else if !exists {
		hookToken, err := platformcrypto.RandomToken(24)
		if err != nil {
			return err
		}
		webhookSecret, err := platformcrypto.RandomToken(32)
		if err != nil {
			return err
		}
		webhookCipher, err := s.box.Encrypt([]byte(webhookSecret))
		if err != nil {
			return err
		}
		source.StackID = child.ID
		if _, err = s.repository.UpsertGitSource(ctx, source, platformcrypto.SHA256Hex(hookToken), webhookCipher); err != nil {
			return err
		}
	}
	if _, _, err := s.repository.EnqueueSourceBuild(ctx, child.ID, policy.CreatedBy, preview.SourceRevision,
		fmt.Sprintf("preview:%d:%s", preview.ID, preview.SourceRevision)); err != nil {
		return err
	}
	if err := s.repository.SetPreviewResources(ctx, preview.ID, environment.ID, child.ID, "building", 3*time.Second); err != nil {
		return err
	}
	s.signalAutomation()
	s.signalOutbox()
	return nil
}

func previewStackKey(baseKey, externalID string) string {
	suffix := strings.ToLower(externalID)
	var normalized strings.Builder
	for _, character := range suffix {
		if (character >= 'a' && character <= 'z') || (character >= '0' && character <= '9') || character == '-' {
			normalized.WriteRune(character)
		} else {
			normalized.WriteByte('-')
		}
	}
	suffix = strings.Trim(normalized.String(), "-")
	if suffix == "" {
		suffix = platformcrypto.SHA256Hex(externalID)[:10]
	}
	maximumBase := 63 - len("-pr-") - min(len(suffix), 20)
	baseKey = truncateRunes(baseKey, maximumBase)
	return strings.Trim(baseKey, "-") + "-pr-" + truncateRunes(suffix, 20)
}

func (s *Service) advancePreviewBuild(ctx context.Context, policy PreviewPolicy, preview PreviewEnvironment) error {
	if preview.PreviewStackID == 0 {
		return s.repository.ReleasePreview(ctx, preview.ID, "queued", "", 0)
	}
	runs, err := s.repository.SourceBuildRuns(ctx, preview.PreviewStackID, 50)
	if err != nil {
		return err
	}
	var selected *SourceBuildRun
	for index := range runs {
		if runs[index].Revision == preview.SourceRevision {
			selected = &runs[index]
			break
		}
	}
	if selected == nil || selected.Status == "queued" || selected.Status == "running" {
		return s.repository.ReleasePreview(ctx, preview.ID, "building", "", 5*time.Second)
	}
	if selected.Status != "succeeded" {
		message := firstNonEmpty(selected.ErrorMessage, selected.Output, "Preview source build failed")
		if err := s.repository.FinishPreview(ctx, preview.ID, "failed", "pending", message); err != nil {
			return err
		}
		return s.deliverPreviewCallback(ctx, policy, preview, "failed", message)
	}
	return s.repository.ReleasePreview(ctx, preview.ID, "deploying", "", 3*time.Second)
}

func (s *Service) advancePreviewDeployment(ctx context.Context, policy PreviewPolicy, preview PreviewEnvironment) error {
	deployments, err := s.repository.Deployments(ctx, preview.PreviewStackID, 50)
	if err != nil {
		return err
	}
	if len(deployments) == 0 || deployments[0].Status == "queued" || deployments[0].Status == "running" {
		return s.repository.ReleasePreview(ctx, preview.ID, "deploying", "", 5*time.Second)
	}
	if deployments[0].Status != "succeeded" {
		message := firstNonEmpty(deployments[0].ErrorMessage, deployments[0].Output, "Preview deployment failed")
		if err := s.repository.FinishPreview(ctx, preview.ID, "failed", "pending", message); err != nil {
			return err
		}
		return s.deliverPreviewCallback(ctx, policy, preview, "failed", message)
	}
	if preview.Domain != "" {
		_, err := s.repository.UpsertStackRoute(ctx, StackRoute{
			StackID: preview.PreviewStackID, Domain: preview.Domain, ServiceName: policy.ServiceName,
			TargetPort: preview.PublishedPort, TLSMode: "auto", Enabled: true,
		}, policy.CreatedBy)
		if err != nil && !isUniqueViolation(err) {
			return err
		}
		if _, err := s.applyEdgeProxyConfig(ctx, edgeProxyApplyInput{}, policy.CreatedBy); err != nil {
			return err
		}
	}
	if err := s.repository.FinishPreview(ctx, preview.ID, "ready", "pending", ""); err != nil {
		return err
	}
	return s.deliverPreviewCallback(ctx, policy, preview, "ready", "")
}

func (s *Service) cleanupPreview(ctx context.Context, policy PreviewPolicy, preview PreviewEnvironment) error {
	if preview.PreviewStackID != 0 {
		routes, err := s.repository.StackRoutes(ctx, preview.PreviewStackID)
		if err != nil {
			return err
		}
		for _, route := range routes {
			if _, err := s.repository.DeleteStackRoute(ctx, preview.PreviewStackID, route.ID); err != nil {
				return err
			}
		}
		if len(routes) > 0 {
			if _, err := s.applyEdgeProxyConfig(ctx, edgeProxyApplyInput{}, policy.CreatedBy); err != nil {
				return err
			}
		}
		stack, ok, err := s.repository.Find(ctx, preview.PreviewStackID)
		if err != nil {
			return err
		}
		if ok {
			_, _ = s.targets.Action(ctx, stack.ServerID, stack.Key, "down")
			if _, err := s.repository.Delete(ctx, stack.ID); err != nil {
				return err
			}
			if err := s.targets.RemoveProjectFiles(ctx, stack.ServerID, stack.Key); err != nil {
				return err
			}
		}
	}
	if preview.ManagedEnvironmentID != 0 {
		if err := s.repository.DeleteManagedEnvironment(ctx, preview.ManagedEnvironmentID); err != nil {
			return err
		}
	}
	if err := s.repository.FinishPreview(ctx, preview.ID, "closed", "pending", ""); err != nil {
		return err
	}
	return s.deliverPreviewCallback(ctx, policy, preview, "closed", "")
}

func (s *Service) deliverPreviewCallback(ctx context.Context, policy PreviewPolicy, preview PreviewEnvironment, status, message string) error {
	if policy.CallbackURL == "" {
		return s.repository.UpdatePreviewCallback(ctx, preview.ID, "skipped")
	}
	payload, err := json.Marshal(map[string]any{
		"event": "preview." + status, "previewId": preview.ID, "baseStackId": policy.StackID,
		"stackId": preview.PreviewStackID, "externalId": preview.ExternalID,
		"environmentKey": preview.EnvironmentKey, "revision": preview.SourceRevision,
		"domain": preview.Domain, "status": status, "message": truncateRunes(message, 2000),
	})
	if err != nil {
		return err
	}
	secret, err := s.box.Decrypt(policy.CallbackSecretCipher)
	if err != nil {
		return err
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, policy.CallbackURL, bytes.NewReader(payload))
	if err != nil {
		return err
	}
	mac := hmac.New(sha256.New, secret)
	_, _ = mac.Write(payload)
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("User-Agent", "Remotee-Preview/1.0")
	request.Header.Set("X-Remotee-Signature", "sha256="+hex.EncodeToString(mac.Sum(nil)))
	response, err := s.httpClient.Do(request)
	if err != nil {
		_ = s.repository.UpdatePreviewCallback(context.WithoutCancel(ctx), preview.ID, "failed")
		return err
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		_ = s.repository.UpdatePreviewCallback(context.WithoutCancel(ctx), preview.ID, "failed")
		return fmt.Errorf("preview callback returned HTTP %d", response.StatusCode)
	}
	return s.repository.UpdatePreviewCallback(ctx, preview.ID, "succeeded")
}

func previewBuildError(item *SourceBuildRun) error {
	if item == nil {
		return errors.New("preview build not found")
	}
	return errors.New(firstNonEmpty(item.ErrorMessage, item.Output, "preview build failed"))
}

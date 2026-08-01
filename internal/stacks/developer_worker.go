package stacks

import (
	"archive/tar"
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"
)

const (
	developerOutputLimit = 256 << 10
	buildContextLimit    = int64(256 << 20)
)

type dockerExecCreateResponse struct {
	ID string `json:"Id"`
}
type dockerExecInspectResponse struct {
	Running     bool   `json:"Running"`
	ExitCode    int    `json:"ExitCode"`
	ContainerID string `json:"ContainerID"`
}
type dockerContainerInspect struct {
	ID     string `json:"Id"`
	Config struct {
		Labels map[string]string `json:"Labels"`
	} `json:"Config"`
	State struct {
		Running bool `json:"Running"`
	} `json:"State"`
}
type dockerImageInspect struct {
	ID          string   `json:"Id"`
	RepoDigests []string `json:"RepoDigests"`
}

func (s *Service) processDeveloperWork(ctx context.Context) (bool, error) {
	if queued, err := s.repository.ScheduleDueTask(ctx); queued || err != nil {
		return queued, err
	}
	if processed, err := s.processNextScheduledTask(ctx); processed || err != nil {
		return processed, err
	}
	if processed, err := s.processNextSourceBuild(ctx); processed || err != nil {
		return processed, err
	}
	return false, nil
}

func (s *Service) processNextScheduledTask(ctx context.Context) (bool, error) {
	task, run, ok, err := s.repository.ClaimScheduledTaskRun(ctx)
	if err != nil || !ok {
		return ok, err
	}
	operationCtx, cancel := context.WithTimeout(ctx, time.Duration(task.TimeoutSeconds)*time.Second)
	s.lifecycle.activeMu.Lock()
	s.lifecycle.activeTasks[run.ID] = cancel
	s.lifecycle.activeMu.Unlock()
	defer func() {
		cancel()
		s.lifecycle.activeMu.Lock()
		delete(s.lifecycle.activeTasks, run.ID)
		s.lifecycle.activeMu.Unlock()
	}()
	containerID, output, exitCode, operationErr := s.executeScheduledTask(operationCtx, task, run.ID)
	cancelRequested := false
	if operationErr != nil {
		checkCtx, checkCancel := context.WithTimeout(context.Background(), 3*time.Second)
		cancelRequested, _ = s.repository.ScheduledTaskCancelRequested(checkCtx, run.ID)
		checkCancel()
	}
	status, errorMessage := scheduledTaskTerminalState(operationErr, cancelRequested)
	schedule, scheduleErr := parseCronSchedule(task.CronExpression, task.Timezone)
	next := time.Now().UTC().Add(24 * time.Hour)
	if scheduleErr == nil {
		if value, err := schedule.Next(time.Now()); err == nil {
			next = value
		}
	}
	finishCtx, finishCancel := context.WithTimeout(context.WithoutCancel(ctx), 8*time.Second)
	defer finishCancel()
	if err := s.repository.FinishScheduledTaskRun(finishCtx, task, run, status, containerID, exitCode,
		redactDeploymentText(output, nil, developerOutputLimit), redactDeploymentText(errorMessage, nil, deploymentErrorLimit), next); err != nil {
		return true, err
	}
	s.signalOutbox()
	return true, nil
}

func scheduledTaskTerminalState(operationErr error, cancelRequested bool) (string, string) {
	if operationErr == nil {
		return "succeeded", ""
	}
	if cancelRequested {
		return "cancelled", operationErr.Error()
	}
	return "failed", operationErr.Error()
}

type runningComposeContainer struct {
	ID string
}

func (s *Service) findTaskContainer(ctx context.Context, task ScheduledTask) (runningComposeContainer, error) {
	services, err := s.compose.Inspect(ctx, task.StackKey)
	if err != nil {
		return runningComposeContainer{}, err
	}
	containerID := ""
	for _, service := range services {
		name := firstMapString(service, "Service", "service")
		state := strings.ToLower(firstMapString(service, "State", "state"))
		if name == task.ServiceName && state == "running" {
			containerID = firstMapString(service, "ID", "Id", "id")
			if containerID == "" {
				containerID = firstMapString(service, "Name", "name")
			}
			break
		}
	}
	if containerID == "" {
		return runningComposeContainer{}, fmt.Errorf("running Compose service %q was not found", task.ServiceName)
	}
	var inspected dockerContainerInspect
	if err := s.engine.Do(ctx, http.MethodGet, "/containers/"+dockerEscape(containerID)+"/json", nil, nil, &inspected); err != nil {
		return runningComposeContainer{}, err
	}
	if !inspected.State.Running || inspected.Config.Labels["com.docker.compose.project"] != task.StackKey || inspected.Config.Labels["com.docker.compose.service"] != task.ServiceName {
		return runningComposeContainer{}, fmt.Errorf("container ownership changed before execution")
	}
	return runningComposeContainer{ID: inspected.ID}, nil
}

func (s *Service) executeScheduledTask(ctx context.Context, task ScheduledTask, runID int64) (string, string, int, error) {
	container, err := s.findTaskContainer(ctx, task)
	if err != nil {
		return "", "", -1, err
	}
	containerID := container.ID
	pidFile := fmt.Sprintf("/tmp/remotee-task-%d.pid", runID)
	supervisor := `set -eu
pidfile="$1"
shift
"$@" &
child=$!
printf '%s %s\n' "$$" "$child" > "$pidfile"
cleanup() { rm -f "$pidfile"; }
terminate() { kill -TERM "$child" 2>/dev/null || true; }
trap terminate HUP INT TERM
trap cleanup EXIT
wait "$child"`
	command := append([]string{"sh", "-c", supervisor, "remotee-task", pidFile}, task.Command...)
	var created dockerExecCreateResponse
	body := map[string]any{"AttachStdin": false, "AttachStdout": true, "AttachStderr": true, "Tty": true, "Cmd": command}
	ownershipHeaders := http.Header{
		"X-Remotee-Compose-Project": []string{task.StackKey},
		"X-Remotee-Compose-Service": []string{task.ServiceName},
	}
	if err := s.engine.DoWithHeaders(ctx, http.MethodPost, "/containers/"+dockerEscape(containerID)+"/exec", nil, ownershipHeaders, body, &created); err != nil {
		return containerID, "", -1, err
	}
	if created.ID == "" {
		return containerID, "", -1, fmt.Errorf("Docker did not return an exec ID")
	}
	var output strings.Builder
	if err := s.engine.Do(ctx, http.MethodPost, "/exec/"+dockerEscape(created.ID)+"/start", nil, map[string]any{"Detach": false, "Tty": true}, &limitedStringWriter{builder: &output, remaining: developerOutputLimit}); err != nil {
		if ctx.Err() != nil {
			if terminateErr := s.terminateScheduledTask(containerID, created.ID, pidFile, task.StackKey, task.ServiceName); terminateErr == nil {
				return containerID, output.String(), -1, ctx.Err()
			} else {
				return containerID, output.String(), -1, fmt.Errorf("task cancellation failed: %w", terminateErr)
			}
		}
		return containerID, output.String(), -1, err
	}
	var execInfo dockerExecInspectResponse
	if err := s.engine.Do(ctx, http.MethodGet, "/exec/"+dockerEscape(created.ID)+"/json", nil, nil, &execInfo); err != nil {
		return containerID, output.String(), -1, err
	}
	if execInfo.Running {
		return containerID, output.String(), -1, fmt.Errorf("exec remained running after attached start completed")
	}
	if execInfo.ContainerID != containerID {
		return containerID, output.String(), execInfo.ExitCode, fmt.Errorf("exec container ownership changed")
	}
	if execInfo.ExitCode != 0 {
		return containerID, output.String(), execInfo.ExitCode, fmt.Errorf("task exited with code %d", execInfo.ExitCode)
	}
	return containerID, output.String(), execInfo.ExitCode, nil
}

func (s *Service) terminateScheduledTask(containerID, execID, pidFile, project, service string) error {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	script := `if [ -f "$1" ]; then
  pids=$(cat "$1")
  kill -TERM $pids 2>/dev/null || true
  sleep 1
  kill -KILL $pids 2>/dev/null || true
  rm -f "$1"
fi`
	var created dockerExecCreateResponse
	body := map[string]any{
		"AttachStdin": false, "AttachStdout": true, "AttachStderr": true,
		"Tty": true, "Cmd": []string{"sh", "-c", script, "remotee-cancel", pidFile},
	}
	headers := http.Header{
		"X-Remotee-Compose-Project": []string{project},
		"X-Remotee-Compose-Service": []string{service},
	}
	if err := s.engine.DoWithHeaders(ctx, http.MethodPost, "/containers/"+dockerEscape(containerID)+"/exec", nil, headers, body, &created); err != nil {
		return err
	}
	if created.ID == "" {
		return fmt.Errorf("Docker did not return cancellation exec ID")
	}
	var discard strings.Builder
	if err := s.engine.Do(ctx, http.MethodPost, "/exec/"+dockerEscape(created.ID)+"/start", nil,
		map[string]any{"Detach": false, "Tty": true}, &limitedStringWriter{builder: &discard, remaining: 8192}); err != nil {
		return err
	}
	for {
		var original dockerExecInspectResponse
		if err := s.engine.Do(ctx, http.MethodGet, "/exec/"+dockerEscape(execID)+"/json", nil, nil, &original); err != nil {
			return err
		}
		if !original.Running {
			return nil
		}
		select {
		case <-ctx.Done():
			return fmt.Errorf("task exec remained running after cancellation: %w", ctx.Err())
		case <-time.After(250 * time.Millisecond):
		}
	}
}

func (s *Service) cancelActiveTask(id int64) bool {
	s.lifecycle.activeMu.Lock()
	cancel := s.lifecycle.activeTasks[id]
	s.lifecycle.activeMu.Unlock()
	if cancel == nil {
		return false
	}
	cancel()
	return true
}

func (s *Service) processNextSourceBuild(ctx context.Context) (bool, error) {
	source, run, ok, err := s.repository.ClaimSourceBuild(ctx)
	if err != nil || !ok {
		return ok, err
	}
	operationCtx, cancel := context.WithTimeout(ctx, 30*time.Minute)
	imageRef, digest, output, operationErr := s.executeSourceBuild(operationCtx, source, run)
	cancel()
	status := "succeeded"
	errorMessage := ""
	if operationErr == nil {
		promotionCtx, promotionCancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Minute)
		operationErr = s.promoteBuiltImage(promotionCtx, source, run, imageRef, digest)
		promotionCancel()
	}
	if operationErr != nil {
		status = "failed"
		errorMessage = operationErr.Error()
	}
	finishCtx, finishCancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
	defer finishCancel()
	if err := s.repository.FinishSourceBuild(finishCtx, run, status, imageRef, digest, redactDeploymentText(output, nil, developerOutputLimit), redactDeploymentText(errorMessage, nil, deploymentErrorLimit)); err != nil {
		return true, err
	}
	s.signalOutbox()
	return true, nil
}

func (s *Service) executeSourceBuild(ctx context.Context, source GitSource, run SourceBuildRun) (string, string, string, error) {
	if !source.BuildEnabled {
		return "", "", "", fmt.Errorf("source build is disabled")
	}
	stack, ok, err := s.repository.Find(ctx, source.StackID)
	if err != nil || !ok {
		if err == nil {
			err = fmt.Errorf("stack no longer exists")
		}
		return "", "", "", err
	}
	projectDir, err := s.compose.ProjectDirectory(stack.Key)
	if err != nil {
		return "", "", "", err
	}
	workspace := filepath.Join(projectDir, "builds", strconv.FormatInt(run.ID, 10))
	_ = os.RemoveAll(workspace)
	if err := os.MkdirAll(workspace, 0o700); err != nil {
		return "", "", "", err
	}
	defer os.RemoveAll(workspace)
	cloneOutput, err := s.cloneSource(ctx, source, run, workspace)
	if err != nil {
		return "", "", cloneOutput, err
	}
	repoRoot := filepath.Join(workspace, "repo")
	contextRoot, err := safeChildPath(repoRoot, source.BuildContext)
	if err != nil {
		return "", "", cloneOutput, err
	}
	dockerfile, err := safeChildPath(repoRoot, source.DockerfilePath)
	if err != nil {
		return "", "", cloneOutput, err
	}
	dockerfileRel, err := filepath.Rel(contextRoot, dockerfile)
	if err != nil || strings.HasPrefix(dockerfileRel, "..") {
		return "", "", cloneOutput, fmt.Errorf("Dockerfile must be inside build context")
	}
	archive, err := tarBuildContext(contextRoot)
	if err != nil {
		return "", "", cloneOutput, err
	}
	defer archive.Close()
	revision := run.Revision
	if revision == "" {
		revision = source.LastRevision
	}
	tagRevision := revision
	if len(tagRevision) > 12 {
		tagRevision = tagRevision[:12]
	}
	if tagRevision == "" {
		tagRevision = strconv.FormatInt(run.ID, 10)
	}
	imageRef := strings.TrimSuffix(source.ImageRepository, ":") + ":" + tagRevision
	var buildOutput strings.Builder
	query := url.Values{"t": []string{imageRef}, "dockerfile": []string{filepath.ToSlash(dockerfileRel)}, "rm": []string{"1"}, "forcerm": []string{"1"}, "pull": []string{"1"}}
	if err := s.engine.DoRaw(ctx, http.MethodPost, "/build", query, "application/x-tar", archive, &limitedStringWriter{builder: &buildOutput, remaining: developerOutputLimit}); err != nil {
		return imageRef, "", cloneOutput + "\n" + buildOutput.String(), err
	}
	var inspected dockerImageInspect
	if err := s.engine.Do(ctx, http.MethodGet, "/images/"+url.PathEscape(imageRef)+"/json", nil, nil, &inspected); err != nil {
		return imageRef, "", cloneOutput + "\n" + buildOutput.String(), err
	}
	registryUsername, registryPassword, registryServer, registryConfigured, err := s.registryCredential(ctx, source)
	if err != nil {
		return imageRef, "", cloneOutput + "\n" + buildOutput.String(), err
	}
	if registryConfigured {
		pushOutput, err := s.pushBuiltImage(ctx, imageRef, registryUsername, registryPassword, registryServer)
		buildOutput.WriteString("\n")
		buildOutput.WriteString(pushOutput)
		if err != nil {
			return imageRef, "", cloneOutput + "\n" + buildOutput.String(), err
		}
		if err := s.engine.Do(ctx, http.MethodGet, "/images/"+url.PathEscape(imageRef)+"/json", nil, nil, &inspected); err != nil {
			return imageRef, "", cloneOutput + "\n" + buildOutput.String(), err
		}
	}
	digest := inspected.ID
	if repositoryDigest := matchingRepositoryDigest(imageRef, inspected.RepoDigests); repositoryDigest != "" {
		digest = repositoryDigest
	}
	if registryConfigured && !strings.Contains(digest, "@sha256:") {
		return imageRef, "", cloneOutput + "\n" + buildOutput.String(), fmt.Errorf("registry push did not return an immutable repository digest for %s", imageRef)
	}
	return imageRef, digest, strings.TrimSpace(cloneOutput + "\n" + buildOutput.String()), nil
}

func (s *Service) pushBuiltImage(ctx context.Context, imageRef, username, password, serverAddress string) (string, error) {
	repository, tag, err := splitTaggedImageReference(imageRef)
	if err != nil {
		return "", err
	}
	if strings.TrimSpace(serverAddress) == "" {
		serverAddress = registryServerAddress(repository)
	}
	authJSON, err := json.Marshal(map[string]string{
		"username": username, "password": password, "serveraddress": serverAddress,
	})
	if err != nil {
		return "", err
	}
	headers := http.Header{"X-Registry-Auth": []string{base64.URLEncoding.EncodeToString(authJSON)}}
	var output strings.Builder
	if err := s.engine.DoRawWithHeaders(ctx, http.MethodPost, "/images/"+url.PathEscape(repository)+"/push",
		url.Values{"tag": []string{tag}}, headers, "", nil,
		&limitedStringWriter{builder: &output, remaining: developerOutputLimit}); err != nil {
		return output.String(), err
	}
	return output.String(), nil
}

func matchingRepositoryDigest(imageRef string, repoDigests []string) string {
	repository, _, err := splitTaggedImageReference(imageRef)
	if err != nil {
		return ""
	}
	prefix := repository + "@sha256:"
	for _, digest := range repoDigests {
		if strings.HasPrefix(digest, prefix) {
			return digest
		}
	}
	return ""
}

func splitTaggedImageReference(value string) (string, string, error) {
	lastSlash := strings.LastIndex(value, "/")
	lastColon := strings.LastIndex(value, ":")
	if lastColon <= lastSlash || lastColon == len(value)-1 {
		return "", "", fmt.Errorf("image repository must include an explicit tag")
	}
	return value[:lastColon], value[lastColon+1:], nil
}

func registryServerAddress(repository string) string {
	first, _, _ := strings.Cut(repository, "/")
	if strings.Contains(first, ".") || strings.Contains(first, ":") || first == "localhost" {
		return first
	}
	return "https://index.docker.io/v1/"
}

func resolvePublicGitHost(ctx context.Context, repositoryURL string) (string, error) {
	parsed, err := url.Parse(repositoryURL)
	if err != nil || parsed.Scheme != "https" || parsed.Hostname() == "" {
		return "", fmt.Errorf("source build requires an absolute HTTPS repository URL")
	}
	host := parsed.Hostname()
	addresses, err := net.DefaultResolver.LookupIP(ctx, "ip", host)
	if err != nil {
		return "", fmt.Errorf("resolve repository host: %w", err)
	}
	if len(addresses) == 0 {
		return "", fmt.Errorf("repository host resolved to no addresses")
	}
	var selected net.IP
	for _, address := range addresses {
		if !publicGitIP(address) {
			return "", fmt.Errorf("repository host resolved to a non-public address")
		}
		if selected == nil || (selected.To4() == nil && address.To4() != nil) {
			selected = address
		}
	}
	if selected.To4() != nil {
		return host + ":" + selected.String(), nil
	}
	return host + ":[" + selected.String() + "]", nil
}

func (s *Service) cloneSource(ctx context.Context, source GitSource, run SourceBuildRun, workspace string) (string, error) {
	image := "alpine/git:2.49.1"
	if err := s.pullBackupImage(ctx, image); err != nil {
		return "", err
	}
	extraHost, err := resolvePublicGitHost(ctx, source.RepositoryURL)
	if err != nil {
		return "", err
	}
	username, token, err := s.gitAccessToken(ctx, source)
	if err != nil {
		return "", err
	}
	credentialPath := filepath.Join(workspace, ".git-credentials")
	if token != "" {
		credentialURL, parseErr := url.Parse(source.RepositoryURL)
		if parseErr != nil {
			return "", parseErr
		}
		credentialURL.User = url.UserPassword(username, token)
		if err := os.WriteFile(credentialPath, []byte(credentialURL.String()+"\n"), 0o600); err != nil {
			return "", err
		}
		defer os.Remove(credentialPath)
	}
	script := `set -eu
repo="$1"
branch="$2"
revision="$3"
git_remotee() {
  if [ -f /workspace/.git-credentials ]; then
    git -c http.followRedirects=false -c credential.helper="store --file=/workspace/.git-credentials" "$@"
  else
    git -c http.followRedirects=false "$@"
  fi
}
git_remotee clone --filter=blob:none --no-checkout "$repo" /workspace/repo
cd /workspace/repo
if [ -n "$revision" ]; then
  git_remotee fetch --depth 1 origin "$revision"
else
  git_remotee fetch --depth 1 origin "refs/heads/$branch"
fi
git checkout --detach FETCH_HEAD`
	command := []string{script, "remotee-clone", source.RepositoryURL, source.Branch, run.Revision}
	name := fmt.Sprintf("remotee-build-clone-%d", run.ID)
	body := map[string]any{"Image": image, "Entrypoint": []string{"/bin/sh", "-c"}, "Cmd": command, "Tty": true, "HostConfig": map[string]any{"NetworkMode": "bridge", "ExtraHosts": []string{extraHost}, "Binds": []string{workspace + ":/workspace"}, "ReadonlyRootfs": true, "AutoRemove": false, "CapDrop": []string{"ALL"}, "SecurityOpt": []string{"no-new-privileges"}, "Memory": int64(512 << 20), "PidsLimit": 128, "Tmpfs": map[string]string{"/tmp": "rw,noexec,nosuid,size=64m,mode=1777"}}}
	var created dockerCreateResponse
	if err := s.engine.Do(ctx, http.MethodPost, "/containers/create", url.Values{"name": []string{name}}, body, &created); err != nil {
		return "", err
	}
	defer func() {
		cleanupCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		_ = s.engine.Do(cleanupCtx, http.MethodDelete, "/containers/"+dockerEscape(created.ID), url.Values{"force": []string{"1"}}, nil, nil)
	}()
	if err := s.engine.Do(ctx, http.MethodPost, "/containers/"+dockerEscape(created.ID)+"/start", nil, nil, nil); err != nil {
		return "", err
	}
	var waited dockerWaitResponse
	if err := s.engine.Do(ctx, http.MethodPost, "/containers/"+dockerEscape(created.ID)+"/wait", url.Values{"condition": []string{"not-running"}}, nil, &waited); err != nil {
		return "", err
	}
	var logs strings.Builder
	_ = s.engine.Do(ctx, http.MethodGet, "/containers/"+dockerEscape(created.ID)+"/logs", url.Values{"stdout": []string{"1"}, "stderr": []string{"1"}, "tail": []string{"500"}}, nil, &limitedStringWriter{builder: &logs, remaining: developerOutputLimit})
	if waited.StatusCode != 0 {
		return logs.String(), fmt.Errorf("Git clone helper exited with status %d", waited.StatusCode)
	}
	return logs.String(), nil
}

func (s *Service) promoteBuiltImage(ctx context.Context, source GitSource, run SourceBuildRun, imageRef, digest string) error {
	stack, ok, err := s.repository.Find(ctx, source.StackID)
	if err != nil || !ok {
		if err == nil {
			err = fmt.Errorf("stack no longer exists")
		}
		return err
	}
	data, err := json.Marshal(stack.Config)
	if err != nil {
		return err
	}
	var config map[string]any
	if err = json.Unmarshal(data, &config); err != nil {
		return err
	}
	services, ok := config["services"].(map[string]any)
	if !ok {
		return fmt.Errorf("stack config has no services")
	}
	service, ok := services[source.BuildService].(map[string]any)
	if !ok {
		return fmt.Errorf("build service %q not found", source.BuildService)
	}
	immutableReference := strings.TrimSpace(digest)
	if immutableReference == "" {
		immutableReference = imageRef
	}
	service["image"] = immutableReference
	delete(service, "build")
	composeJSON, err := json.MarshalIndent(config, "", "  ")
	if err != nil {
		return err
	}
	payload := StackPayload{Key: stack.Key, Name: stack.Name, Description: stack.Description, ComposeYAML: string(composeJSON), Environment: stack.Environment, Secrets: stack.Secrets, Note: "Source build " + run.Revision}
	validation, err := s.compose.Validate(ctx, stack.Key, payload.ComposeYAML, payload.Environment, payload.Secrets, true)
	if err != nil {
		return err
	}
	updated, created, err := s.repository.CreateVersion(ctx, stack.ID, payload, validation.Config, run.ActorID)
	if err != nil || !created {
		if err == nil {
			err = fmt.Errorf("stack version was not created")
		}
		return err
	}
	deployment, _, err := s.repository.EnqueueDeployment(ctx, updated.ID, updated.CurrentVersionID, "update", run.ActorID, "build:"+strconv.FormatInt(run.ID, 10), "source-build")
	if err != nil {
		return err
	}
	_, err = s.repository.pool.Exec(ctx, `UPDATE docker_stack_deployments SET source_type='build',source_revision=$2,source_author='Remotee build worker',source_message=$3 WHERE id=$1`, deployment.ID, run.Revision, "Built "+imageRef+" ("+digest+")")
	if err == nil {
		s.signalDeployments()
	}
	return err
}

func safeChildPath(root, relative string) (string, error) {
	rootAbs, err := filepath.Abs(root)
	if err != nil {
		return "", err
	}
	candidate, err := filepath.Abs(filepath.Join(root, filepath.Clean(relative)))
	if err != nil {
		return "", err
	}
	rel, err := filepath.Rel(rootAbs, candidate)
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(os.PathSeparator)) {
		return "", fmt.Errorf("path escapes build workspace")
	}
	return candidate, nil
}

func tarBuildContext(root string) (io.ReadCloser, error) {
	reader, writer := io.Pipe()
	go func() {
		tw := tar.NewWriter(writer)
		var total int64
		err := filepath.Walk(root, func(path string, info os.FileInfo, walkErr error) error {
			if walkErr != nil {
				return walkErr
			}
			rel, err := filepath.Rel(root, path)
			if err != nil {
				return err
			}
			if rel == "." {
				return nil
			}
			if info.IsDir() && info.Name() == ".git" {
				return filepath.SkipDir
			}
			if info.Mode()&os.ModeSymlink != 0 {
				return fmt.Errorf("symbolic links are not allowed in build context")
			}
			if !info.Mode().IsRegular() && !info.IsDir() {
				return nil
			}
			if info.Mode().IsRegular() {
				total += info.Size()
				if total > buildContextLimit {
					return fmt.Errorf("build context exceeds %d bytes", buildContextLimit)
				}
			}
			header, err := tar.FileInfoHeader(info, "")
			if err != nil {
				return err
			}
			header.Name = filepath.ToSlash(rel)
			if err = tw.WriteHeader(header); err != nil {
				return err
			}
			if info.Mode().IsRegular() {
				file, err := os.Open(path)
				if err != nil {
					return err
				}
				_, copyErr := io.Copy(tw, file)
				closeErr := file.Close()
				if copyErr != nil {
					return copyErr
				}
				if closeErr != nil {
					return closeErr
				}
			}
			return nil
		})
		closeErr := tw.Close()
		if err == nil {
			err = closeErr
		}
		_ = writer.CloseWithError(err)
	}()
	return reader, nil
}

var _ = bytes.NewBuffer
var _ = sort.Strings

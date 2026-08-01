package stacks

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"sort"
	"strings"
)

type Engine interface {
	Do(context.Context, string, string, url.Values, any, any) error
	DoWithHeaders(context.Context, string, string, url.Values, http.Header, any, any) error
	DoRaw(context.Context, string, string, url.Values, string, io.Reader, io.Writer) error
	DoRawWithHeaders(context.Context, string, string, url.Values, http.Header, string, io.Reader, io.Writer) error
	ReadOnly() bool
}

type dockerContainer struct {
	State  string            `json:"State"`
	Labels map[string]string `json:"Labels"`
}

type runtimeSummary struct {
	Services          map[string]struct{}
	RunningServices   map[string]struct{}
	Containers        int
	RunningContainers int
	WorkingDirectory  string
	ConfigFiles       []string
}

func dockerRuntime(ctx context.Context, engine Engine) (map[string]*runtimeSummary, error) {
	var containers []dockerContainer
	if err := engine.Do(ctx, http.MethodGet, "/containers/json", url.Values{"all": []string{"1"}}, nil, &containers); err != nil {
		return map[string]*runtimeSummary{}, err
	}
	output := map[string]*runtimeSummary{}
	for _, container := range containers {
		project := container.Labels["com.docker.compose.project"]
		if project == "" {
			continue
		}
		summary := output[project]
		if summary == nil {
			summary = &runtimeSummary{Services: map[string]struct{}{}, RunningServices: map[string]struct{}{}}
			output[project] = summary
		}
		summary.Containers++
		if summary.WorkingDirectory == "" {
			summary.WorkingDirectory = container.Labels["com.docker.compose.project.working_dir"]
		}
		if len(summary.ConfigFiles) == 0 {
			summary.ConfigFiles = splitConfigFiles(container.Labels["com.docker.compose.project.config_files"])
		}
		service := container.Labels["com.docker.compose.service"]
		if service != "" {
			summary.Services[service] = struct{}{}
		}
		if container.State == "running" {
			summary.RunningContainers++
			if service != "" {
				summary.RunningServices[service] = struct{}{}
			}
		}
	}
	return output, nil
}

func runtimeSummaryFromCompose(items []map[string]any) *runtimeSummary {
	summary := &runtimeSummary{Services: map[string]struct{}{}, RunningServices: map[string]struct{}{}}
	for _, item := range items {
		service := firstMapString(item, "Service", "service", "Name", "name")
		state := strings.ToLower(firstMapString(item, "State", "state"))
		summary.Containers++
		if service != "" {
			summary.Services[service] = struct{}{}
		}
		if state == "running" {
			summary.RunningContainers++
			if service != "" {
				summary.RunningServices[service] = struct{}{}
			}
		}
	}
	return summary
}

func runtimeState(runtime *runtimeSummary, configured int) string {
	if runtime == nil || runtime.Containers == 0 {
		return "not-created"
	}
	expected := max(configured, len(runtime.Services))
	if expected > 0 && len(runtime.RunningServices) >= expected {
		return "running"
	}
	if runtime.RunningContainers > 0 {
		return "partial"
	}
	return "stopped"
}

func serviceCount(config map[string]any) int {
	services, _ := config["services"].(map[string]any)
	return len(services)
}

func splitConfigFiles(value string) []string {
	items := strings.Split(value, ",")
	output := make([]string, 0, len(items))
	for _, item := range items {
		if item = strings.TrimSpace(item); item != "" {
			output = append(output, item)
		}
	}
	return output
}

func stackSummary(stack Stack, runtime *runtimeSummary) map[string]any {
	configured := serviceCount(stack.Config)
	detected, containers, running := 0, 0, 0
	if runtime != nil {
		detected, containers, running = len(runtime.Services), runtime.Containers, runtime.RunningContainers
	}
	return map[string]any{
		"id": stack.ID, "managed": true, "key": stack.Key, "name": stack.Name,
		"description": stack.Description, "version": stack.VersionNumber,
		"currentVersionId": stack.CurrentVersionID, "deployedVersionId": stack.DeployedVersionID,
		"hasPendingVersion": stack.CurrentVersionID != stack.DeployedVersionID,
		"serviceCount":      configured, "detectedServiceCount": detected,
		"containerCount": containers, "runningCount": running,
		"state": runtimeState(runtime, configured), "updatedAt": stack.UpdatedAt,
	}
}

func discoveredSummary(key string, runtime *runtimeSummary, description string) map[string]any {
	return map[string]any{
		"id": int64(0), "managed": false, "key": key, "name": key,
		"description": description, "descriptionKey": "stack.discoveredDescription",
		"version": 0, "serviceCount": len(runtime.Services), "containerCount": runtime.Containers,
		"runningCount": runtime.RunningContainers, "state": runtimeState(runtime, len(runtime.Services)),
		"importable":      runtime.WorkingDirectory != "" && len(runtime.ConfigFiles) > 0,
		"sourceDirectory": runtime.WorkingDirectory, "configFileCount": len(runtime.ConfigFiles),
	}
}

func runtimeKeys(runtime map[string]*runtimeSummary) []string {
	keys := make([]string, 0, len(runtime))
	for key := range runtime {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	return keys
}

func parseJSONConfig(value string) map[string]any {
	output := map[string]any{}
	_ = json.Unmarshal([]byte(value), &output)
	return output
}

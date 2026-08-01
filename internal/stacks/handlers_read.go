package stacks

import (
	"net/http"

	"github.com/qunv/remotee/internal/access"
	"github.com/qunv/remotee/internal/platform/httpx"
	platformi18n "github.com/qunv/remotee/internal/platform/i18n"
)

func (s *Service) list(w http.ResponseWriter, r *http.Request) error {
	stacks, err := s.repository.List(r.Context())
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readListFailed"), err)
	}
	runtime, runtimeErr := dockerRuntime(r.Context(), s.engine)
	managed := make(map[string]struct{}, len(stacks))
	items := make([]map[string]any, 0, len(stacks))
	for _, stack := range stacks {
		managed[stack.Key] = struct{}{}
		items = append(items, stackSummary(stack, runtime[stack.Key]))
	}
	discovered := make([]map[string]any, 0)
	for _, key := range runtimeKeys(runtime) {
		if _, ok := managed[key]; !ok {
			discovered = append(discovered, discoveredSummary(key, runtime[key], platformi18n.Text(r, "stack.discoveredDescription")))
		}
	}
	principal, _ := access.PrincipalFrom(r.Context())
	available, composeMessage := s.compose.Available(r.Context())
	output := map[string]any{
		"readOnly": s.readOnly || s.engine.ReadOnly(), "canOperate": principal.Role.OperateDocker(),
		"composeAvailable": available, "items": items, "discovered": discovered,
	}
	if composeMessage != "" {
		output["composeError"] = platformi18n.Text(r, "stack.composeUnavailable")
		output["composeErrorKey"] = "stack.composeUnavailable"
	}
	if runtimeErr != nil && composeMessage == "" {
		output["composeError"] = platformi18n.Text(r, "stack.runtimeUnavailable")
		output["composeErrorKey"] = "stack.runtimeUnavailable"
	}
	return httpx.OK(w, output)
}

func (s *Service) detail(w http.ResponseWriter, r *http.Request) error {
	id, err := parsePathID(r, "id")
	if err != nil {
		return err
	}
	stack, ok, err := s.repository.Find(r.Context(), id)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	if !ok {
		return notFoundStack(r)
	}
	versions, err := s.repository.Versions(r.Context(), id)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readVersionsFailed"), err)
	}
	catalogPin, hasCatalogPin, err := s.repository.CatalogPin(r.Context(), id)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	services, runtimeErr := s.compose.Inspect(r.Context(), stack.Key)
	masked, secretNames := maskedSecrets(stack.Secrets)
	versionItems := make([]map[string]any, 0, len(versions))
	for _, version := range versions {
		versionItems = append(versionItems, map[string]any{
			"id": version.ID, "number": version.VersionNumber, "note": version.Note,
			"createdBy": version.CreatedByName, "createdAt": version.CreatedAt,
			"current": version.ID == stack.CurrentVersionID, "deployed": version.ID == stack.DeployedVersionID,
		})
	}
	output := map[string]any{
		"id": stack.ID, "key": stack.Key, "name": stack.Name, "description": stack.Description,
		"version": stack.VersionNumber, "currentVersionId": stack.CurrentVersionID,
		"deployedVersionId": stack.DeployedVersionID,
		"hasPendingVersion": stack.CurrentVersionID != stack.DeployedVersionID,
		"composeYaml":       stack.ComposeYAML, "environment": stack.Environment,
		"secrets": masked, "secretNames": secretNames, "config": stack.Config,
		"services": services, "note": stack.Note, "createdBy": stack.CreatedByName,
		"createdAt": stack.CreatedAt, "updatedAt": stack.UpdatedAt, "versions": versionItems,
		"catalog": nil,
	}
	if hasCatalogPin {
		output["catalog"] = map[string]any{"slug": catalogPin.Slug, "version": catalogPin.Version}
	}
	if runtimeErr != nil {
		output["services"] = []map[string]any{}
		output["runtimeWarning"] = platformi18n.Text(r, "stack.runtimeUnavailable")
		output["runtimeWarningKey"] = "stack.runtimeUnavailable"
	}
	return httpx.OK(w, output)
}

func (s *Service) logs(w http.ResponseWriter, r *http.Request) error {
	id, err := parsePathID(r, "id")
	if err != nil {
		return err
	}
	stack, ok, err := s.repository.Find(r.Context(), id)
	if err != nil {
		return databaseError(platformi18n.Text(r, "stack.readFailed"), err)
	}
	if !ok {
		return notFoundStack(r)
	}
	logs, tail, err := s.compose.Logs(r.Context(), stack.Key, parseTail(r.URL.Query().Get("tail")))
	if err != nil {
		return composeError(r, http.StatusBadGateway, err)
	}
	return httpx.OK(w, map[string]any{"logs": logs, "tail": tail})
}

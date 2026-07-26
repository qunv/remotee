package privatedrive

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"

	cryptox "github.com/qunv/server-manager/remotee/internal/platform/crypto"
)

type TagSummary struct {
	Name  string `json:"name"`
	Count int    `json:"count"`
}

func (s *Store) Recent(ctx context.Context, userID int64, limit int) ([]map[string]any, error) {
	if limit <= 0 {
		limit = 100
	}
	var rawItems []json.RawMessage
	var stars []string
	var tags map[string][]string
	if err := s.WithState(ctx, false, func(state *State) error {
		rawItems = append([]json.RawMessage(nil), state.Recent[fmt.Sprintf("%d", userID)]...)
		stars = append([]string(nil), state.Stars[fmt.Sprintf("%d", userID)]...)
		tags = cloneTags(state.Tags)
		return nil
	}); err != nil {
		return nil, err
	}
	starred := stringSet(stars)
	items := make([]map[string]any, 0, min(limit, len(rawItems)))
	for _, raw := range rawItems {
		if len(items) >= limit {
			break
		}
		var item map[string]any
		if json.Unmarshal(raw, &item) != nil {
			continue
		}
		identity, _ := item["identity"].(string)
		relative, _ := item["path"].(string)
		item["exists"] = s.relativeExists(relative)
		_, item["starred"] = starred[identity]
		item["tags"] = append([]string(nil), tags[identity]...)
		items = append(items, item)
	}
	return items, nil
}

func (s *Store) ListTags(ctx context.Context) ([]TagSummary, error) {
	counts := map[string]int{}
	if err := s.WithState(ctx, false, func(state *State) error {
		for _, values := range state.Tags {
			for _, tag := range values {
				counts[tag]++
			}
		}
		return nil
	}); err != nil {
		return nil, err
	}
	names := make([]string, 0, len(counts))
	for name := range counts {
		names = append(names, name)
	}
	sort.Strings(names)
	items := make([]TagSummary, 0, len(names))
	for _, name := range names {
		items = append(items, TagSummary{Name: name, Count: counts[name]})
	}
	return items, nil
}

func (s *Store) Metadata(ctx context.Context, userID int64, target resolvedPath) (map[string]any, error) {
	identity, _, err := identityForPath(target.Absolute)
	if err != nil {
		return nil, fmt.Errorf("Không thể xác định file trong Private Drive: %w", err)
	}
	output := map[string]any{
		"identity": identity,
		"path":     target.Relative,
		"starred":  false,
		"tags":     []string{},
		"events":   []Event{},
		"versions": []Version{},
	}
	if err := s.WithState(ctx, false, func(state *State) error {
		_, output["starred"] = stringSet(state.Stars[fmt.Sprintf("%d", userID)])[identity]
		output["tags"] = append([]string(nil), state.Tags[identity]...)
		events := make([]Event, 0, 100)
		for index := len(state.Events) - 1; index >= 0 && len(events) < 100; index-- {
			event := state.Events[index]
			if event.Identity == identity || event.Path == target.Relative {
				events = append(events, event)
			}
		}
		output["events"] = events
		output["versions"] = versionsForPath(state, identity, target.Relative)
		return nil
	}); err != nil {
		return nil, err
	}
	return output, nil
}

func (s *Store) UpdateStar(ctx context.Context, actor Actor, target resolvedPath, starred bool) error {
	identity, info, err := identityForPath(target.Absolute)
	if err != nil {
		return err
	}
	return s.WithState(ctx, true, func(state *State) error {
		key := fmt.Sprintf("%d", actor.ID)
		next := make([]string, 0, len(state.Stars[key])+1)
		if starred {
			next = append(next, identity)
		}
		for _, existing := range state.Stars[key] {
			if existing != identity {
				next = append(next, existing)
			}
		}
		state.Stars[key] = next
		action := "files.unstar"
		if starred {
			action = "files.star"
		}
		if err := state.PrependRecent(actor.ID, identity, target.Relative, filepath.Base(target.Absolute), action, info.IsDir()); err != nil {
			return err
		}
		return appendDomainEvent(state, actor, action, identity, target.Relative, map[string]any{"starred": starred})
	})
}

func (s *Store) UpdateTags(ctx context.Context, actor Actor, target resolvedPath, input []any) ([]any, error) {
	identity, info, err := identityForPath(target.Absolute)
	if err != nil {
		return nil, err
	}
	normalized := normalizeTags(input)
	if err := s.WithState(ctx, true, func(state *State) error {
		state.Tags[identity] = normalized
		if err := state.PrependRecent(actor.ID, identity, target.Relative, filepath.Base(target.Absolute), "files.tags.update", info.IsDir()); err != nil {
			return err
		}
		return appendDomainEvent(state, actor, "files.tags.update", identity, target.Relative, map[string]any{"tags": input})
	}); err != nil {
		return nil, err
	}
	return input, nil
}

func appendDomainEvent(state *State, actor Actor, action, identity, path string, details map[string]any) error {
	id, err := cryptox.UUIDString()
	if err != nil {
		return err
	}
	state.AppendEvent(Event{
		ID: id, Identity: identity, Path: path, Action: action,
		ActorID: actor.ID, Actor: actor.DisplayName, Username: actor.Username,
		Details: details, At: NowISO(),
	})
	return nil
}

func normalizeTags(input []any) []string {
	unique := map[string]struct{}{}
	for _, value := range input {
		tag, ok := value.(string)
		if !ok {
			continue
		}
		tag = strings.TrimSpace(tag)
		if tag == "" || len(tag) > 40 {
			continue
		}
		unique[tag] = struct{}{}
		if len(unique) == 20 {
			break
		}
	}
	result := make([]string, 0, len(unique))
	for tag := range unique {
		result = append(result, tag)
	}
	sort.Strings(result)
	return result
}

func (s *Store) relativeExists(relative string) bool {
	if relative == "" {
		return true
	}
	path, err := s.resolvePath(relative, true)
	if err != nil {
		return false
	}
	info, err := os.Lstat(path.Absolute)
	return err == nil && info.Mode()&os.ModeSymlink == 0
}

func stringSet(values []string) map[string]struct{} {
	set := make(map[string]struct{}, len(values))
	for _, value := range values {
		set[value] = struct{}{}
	}
	return set
}

func cloneTags(input map[string][]string) map[string][]string {
	output := make(map[string][]string, len(input))
	for key, values := range input {
		output[key] = append([]string(nil), values...)
	}
	return output
}

func (s *State) MigrateIdentity(oldIdentity, newIdentity, relativePath string) {
	if oldIdentity == "" || newIdentity == "" || oldIdentity == newIdentity {
		return
	}
	if oldTags, ok := s.Tags[oldIdentity]; ok {
		combined := append(append([]string(nil), s.Tags[newIdentity]...), oldTags...)
		s.Tags[newIdentity] = normalizeStringTags(combined)
		delete(s.Tags, oldIdentity)
	}
	for userID, stars := range s.Stars {
		next := make([]string, 0, len(stars))
		seen := map[string]struct{}{}
		for _, identity := range stars {
			if identity == oldIdentity {
				identity = newIdentity
			}
			if _, exists := seen[identity]; exists {
				continue
			}
			seen[identity] = struct{}{}
			next = append(next, identity)
		}
		s.Stars[userID] = next
	}
	for userID, entries := range s.Recent {
		for index, raw := range entries {
			var item map[string]any
			if json.Unmarshal(raw, &item) != nil {
				continue
			}
			identity, _ := item["identity"].(string)
			path, _ := item["path"].(string)
			if identity != oldIdentity || (relativePath != "" && path != relativePath) {
				continue
			}
			item["identity"] = newIdentity
			if encoded, err := json.Marshal(item); err == nil {
				entries[index] = encoded
			}
		}
		s.Recent[userID] = entries
	}

	moved := make([]Version, 0)
	for identity, versions := range s.Versions {
		if identity == newIdentity {
			continue
		}
		remaining := make([]Version, 0, len(versions))
		for _, version := range versions {
			if identity == oldIdentity || (relativePath != "" && version.OriginalPath == relativePath) {
				moved = append(moved, version)
			} else {
				remaining = append(remaining, version)
			}
		}
		if len(remaining) == 0 {
			delete(s.Versions, identity)
		} else {
			s.Versions[identity] = remaining
		}
	}
	if len(moved) > 0 {
		s.Versions[newIdentity] = mergeVersions(s.Versions[newIdentity], moved)
	}
}

func normalizeStringTags(input []string) []string {
	values := make([]any, 0, len(input))
	for _, value := range input {
		values = append(values, value)
	}
	return normalizeTags(values)
}

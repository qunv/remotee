package privatedrive

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sync"
	"syscall"
	"time"

	"github.com/qunv/server-manager/remotee/internal/platform/filesystem"
)

const (
	storageName    = ".private-drive"
	maxRecentItems = 250
	maxEventItems  = 3000
)

var ErrStateLock = errors.New("cannot lock Private Drive state")

type Actor struct {
	ID          int64
	Username    string
	DisplayName string
}

type Version struct {
	ID            string `json:"id"`
	Identity      string `json:"identity"`
	OriginalPath  string `json:"originalPath"`
	StoragePath   string `json:"storagePath"`
	Name          string `json:"name"`
	Size          uint64 `json:"size"`
	Checksum      string `json:"checksum"`
	Reason        string `json:"reason"`
	CreatedBy     int64  `json:"createdBy"`
	CreatedByName string `json:"createdByName"`
	CreatedAt     string `json:"createdAt"`
}

type Event struct {
	ID       string         `json:"id"`
	Identity string         `json:"identity"`
	Path     string         `json:"path"`
	Action   string         `json:"action"`
	ActorID  int64          `json:"actorId"`
	Actor    string         `json:"actor"`
	Username string         `json:"username"`
	Details  map[string]any `json:"details"`
	At       string         `json:"at"`
}

type State struct {
	Version                int                          `json:"version"`
	Stars                  map[string][]string          `json:"stars"`
	Tags                   map[string][]string          `json:"tags"`
	Recent                 map[string][]json.RawMessage `json:"recent"`
	Trash                  []json.RawMessage            `json:"trash"`
	Versions               map[string][]Version         `json:"versions"`
	Events                 []Event                      `json:"events"`
	ShareOptions           map[string]json.RawMessage   `json:"shareOptions"`
	FileRequests           map[string]json.RawMessage   `json:"fileRequests"`
	FileRequestSubmissions []json.RawMessage            `json:"fileRequestSubmissions"`
	Extra                  map[string]json.RawMessage   `json:"-"`
}

func defaultState() State {
	return State{
		Version: 1,
		Stars:   map[string][]string{}, Tags: map[string][]string{}, Recent: map[string][]json.RawMessage{},
		Trash: []json.RawMessage{}, Versions: map[string][]Version{}, Events: []Event{},
		ShareOptions: map[string]json.RawMessage{}, FileRequests: map[string]json.RawMessage{},
		FileRequestSubmissions: []json.RawMessage{}, Extra: map[string]json.RawMessage{},
	}
}

func (s *State) UnmarshalJSON(data []byte) error {
	var raw map[string]json.RawMessage
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}
	state := defaultState()
	decode := func(name string, target any) error {
		value, ok := raw[name]
		if !ok || string(value) == "null" {
			return nil
		}
		delete(raw, name)
		return json.Unmarshal(value, target)
	}
	for name, target := range map[string]any{
		"version": &state.Version, "stars": &state.Stars, "tags": &state.Tags,
		"recent": &state.Recent, "trash": &state.Trash, "versions": &state.Versions,
		"events": &state.Events, "shareOptions": &state.ShareOptions,
		"fileRequests": &state.FileRequests, "fileRequestSubmissions": &state.FileRequestSubmissions,
	} {
		if err := decode(name, target); err != nil {
			return fmt.Errorf("decode Private Drive state field %q: %w", name, err)
		}
	}
	state.normalize()
	state.Extra = raw
	*s = state
	return nil
}

func (s State) MarshalJSON() ([]byte, error) {
	values := make(map[string]json.RawMessage, len(s.Extra)+10)
	for key, value := range s.Extra {
		values[key] = value
	}
	state := s
	state.normalize()
	fields := map[string]any{
		"version": state.Version, "stars": state.Stars, "tags": state.Tags,
		"recent": state.Recent, "trash": state.Trash, "versions": state.Versions,
		"events": state.Events, "shareOptions": state.ShareOptions,
		"fileRequests": state.FileRequests, "fileRequestSubmissions": state.FileRequestSubmissions,
	}
	for key, value := range fields {
		encoded, err := json.Marshal(value)
		if err != nil {
			return nil, err
		}
		values[key] = encoded
	}
	return json.Marshal(values)
}

func (s *State) normalize() {
	if s.Version <= 0 {
		s.Version = 1
	}
	if s.Stars == nil {
		s.Stars = map[string][]string{}
	}
	if s.Tags == nil {
		s.Tags = map[string][]string{}
	}
	if s.Recent == nil {
		s.Recent = map[string][]json.RawMessage{}
	}
	if s.Trash == nil {
		s.Trash = []json.RawMessage{}
	}
	if s.Versions == nil {
		s.Versions = map[string][]Version{}
	}
	if s.Events == nil {
		s.Events = []Event{}
	}
	if s.ShareOptions == nil {
		s.ShareOptions = map[string]json.RawMessage{}
	}
	if s.FileRequests == nil {
		s.FileRequests = map[string]json.RawMessage{}
	}
	if s.FileRequestSubmissions == nil {
		s.FileRequestSubmissions = []json.RawMessage{}
	}
	if s.Extra == nil {
		s.Extra = map[string]json.RawMessage{}
	}
}

func (s *State) AppendEvent(event Event) {
	if event.Details == nil {
		event.Details = map[string]any{}
	}
	s.Events = append(s.Events, event)
	if len(s.Events) > maxEventItems {
		s.Events = append([]Event(nil), s.Events[len(s.Events)-maxEventItems:]...)
	}
}

func (s *State) PrependRecent(userID int64, identity, path, name, action string, directory bool) error {
	if identity == "" {
		return nil
	}
	entry, err := json.Marshal(map[string]any{
		"identity":  identity,
		"path":      path,
		"name":      name,
		"directory": directory,
		"action":    action,
		"at":        NowISO(),
	})
	if err != nil {
		return err
	}
	key := fmt.Sprintf("%d", userID)
	next := make([]json.RawMessage, 0, min(maxRecentItems, len(s.Recent[key])+1))
	next = append(next, entry)
	for _, raw := range s.Recent[key] {
		if len(next) >= maxRecentItems {
			break
		}
		var existing struct {
			Identity string `json:"identity"`
		}
		if json.Unmarshal(raw, &existing) == nil && existing.Identity == identity {
			continue
		}
		next = append(next, raw)
	}
	s.Recent[key] = next
	return nil
}

type stateFingerprint struct {
	exists     bool
	size       int64
	modifiedAt int64
	device     uint64
	inode      uint64
}

type Store struct {
	root *filesystem.Root

	storageMu sync.Mutex
	storage   string

	mu          sync.RWMutex
	state       State
	fingerprint stateFingerprint
	loaded      bool
}

func New(rootPath string) (*Store, error) {
	root, err := filesystem.OpenRoot(rootPath)
	if err != nil {
		return nil, err
	}
	return &Store{root: root}, nil
}

func (s *Store) Root() *filesystem.Root { return s.root }

func (s *Store) WithState(ctx context.Context, write bool, fn func(*State) error) error {
	if err := ctx.Err(); err != nil {
		return err
	}
	storage, err := s.storagePath()
	if err != nil {
		return err
	}
	statePath := filepath.Join(storage, "state.json")
	if write {
		return s.withStateWrite(ctx, storage, statePath, fn)
	}
	fingerprint, err := fingerprintState(statePath)
	if err != nil {
		return err
	}
	s.mu.RLock()
	if s.loaded && s.fingerprint == fingerprint {
		err := fn(&s.state)
		s.mu.RUnlock()
		return err
	}
	s.mu.RUnlock()
	return s.withStateReload(ctx, storage, statePath, fingerprint, fn)
}

func (s *Store) withStateReload(ctx context.Context, storage, statePath string, observed stateFingerprint, fn func(*State) error) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.loaded && s.fingerprint == observed {
		return fn(&s.state)
	}
	lock, err := acquireFileLock(ctx, filepath.Join(storage, "state.lock"))
	if err != nil {
		return err
	}
	defer lock.Close()
	fingerprint, err := fingerprintState(statePath)
	if err != nil {
		return err
	}
	if !s.loaded || s.fingerprint != fingerprint {
		state, err := readState(statePath)
		if err != nil {
			return err
		}
		s.state = state
		s.fingerprint = fingerprint
		s.loaded = true
	}
	return fn(&s.state)
}

func (s *Store) withStateWrite(ctx context.Context, storage, statePath string, fn func(*State) error) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	lock, err := acquireFileLock(ctx, filepath.Join(storage, "state.lock"))
	if err != nil {
		return err
	}
	defer lock.Close()
	fingerprint, err := fingerprintState(statePath)
	if err != nil {
		return err
	}
	if !s.loaded || s.fingerprint != fingerprint {
		state, err := readState(statePath)
		if err != nil {
			return err
		}
		s.state = state
		s.fingerprint = fingerprint
		s.loaded = true
	}
	working := cloneState(s.state)
	if err := fn(&working); err != nil {
		return err
	}
	if err := writeState(statePath, working); err != nil {
		return err
	}
	fingerprint, err = fingerprintState(statePath)
	if err != nil {
		return err
	}
	s.state = working
	s.fingerprint = fingerprint
	s.loaded = true
	return nil
}

func (s *Store) storagePath() (string, error) {
	s.storageMu.Lock()
	defer s.storageMu.Unlock()
	if s.storage != "" {
		return s.storage, nil
	}
	storage, err := s.ensureStorage()
	if err != nil {
		return "", err
	}
	s.storage = storage
	return storage, nil
}

func fingerprintState(path string) (stateFingerprint, error) {
	info, err := os.Lstat(path)
	if errors.Is(err, os.ErrNotExist) {
		return stateFingerprint{}, nil
	}
	if err != nil {
		return stateFingerprint{}, err
	}
	if info.Mode()&os.ModeSymlink != 0 || !info.Mode().IsRegular() {
		return stateFingerprint{}, fmt.Errorf("Private Drive state is not a regular file")
	}
	fingerprint := stateFingerprint{
		exists: true, size: info.Size(), modifiedAt: info.ModTime().UnixNano(),
	}
	if stat, ok := info.Sys().(*syscall.Stat_t); ok {
		fingerprint.device = uint64(stat.Dev)
		fingerprint.inode = stat.Ino
	}
	return fingerprint, nil
}

func cloneState(input State) State {
	output := State{
		Version: input.Version,
		Stars:   cloneStringSlices(input.Stars), Tags: cloneStringSlices(input.Tags),
		Recent: cloneRawMessageMap(input.Recent), Trash: cloneRawMessages(input.Trash),
		Versions:               make(map[string][]Version, len(input.Versions)),
		Events:                 make([]Event, len(input.Events)),
		ShareOptions:           cloneRawMessageValues(input.ShareOptions),
		FileRequests:           cloneRawMessageValues(input.FileRequests),
		FileRequestSubmissions: cloneRawMessages(input.FileRequestSubmissions),
		Extra:                  cloneRawMessageValues(input.Extra),
	}
	for key, versions := range input.Versions {
		output.Versions[key] = append([]Version(nil), versions...)
	}
	for index, event := range input.Events {
		output.Events[index] = event
		output.Events[index].Details = cloneAnyMap(event.Details)
	}
	output.normalize()
	return output
}

func cloneStringSlices(input map[string][]string) map[string][]string {
	output := make(map[string][]string, len(input))
	for key, values := range input {
		output[key] = append([]string(nil), values...)
	}
	return output
}

func cloneRawMessages(input []json.RawMessage) []json.RawMessage {
	output := make([]json.RawMessage, len(input))
	for index, value := range input {
		output[index] = append(json.RawMessage(nil), value...)
	}
	return output
}

func cloneRawMessageMap(input map[string][]json.RawMessage) map[string][]json.RawMessage {
	output := make(map[string][]json.RawMessage, len(input))
	for key, values := range input {
		output[key] = cloneRawMessages(values)
	}
	return output
}

func cloneRawMessageValues(input map[string]json.RawMessage) map[string]json.RawMessage {
	output := make(map[string]json.RawMessage, len(input))
	for key, value := range input {
		output[key] = append(json.RawMessage(nil), value...)
	}
	return output
}

func cloneAnyMap(input map[string]any) map[string]any {
	if input == nil {
		return nil
	}
	output := make(map[string]any, len(input))
	for key, value := range input {
		output[key] = cloneAny(value)
	}
	return output
}

func cloneAny(value any) any {
	switch current := value.(type) {
	case map[string]any:
		return cloneAnyMap(current)
	case []any:
		output := make([]any, len(current))
		for index, child := range current {
			output[index] = cloneAny(child)
		}
		return output
	case json.RawMessage:
		return append(json.RawMessage(nil), current...)
	case []byte:
		return append([]byte(nil), current...)
	default:
		return current
	}
}

func (s *Store) ensureStorage() (string, error) {
	storage, err := s.root.MkdirAllNoSymlinks(storageName, 0o700)
	if err != nil {
		return "", err
	}
	for _, directory := range []string{"trash", "versions", "previews", "requests", "staging"} {
		if _, err := s.root.MkdirAllNoSymlinks(filepath.ToSlash(filepath.Join(storageName, directory)), 0o700); err != nil {
			return "", err
		}
	}
	return storage, nil
}

type fileLock struct{ file *os.File }

func acquireFileLock(ctx context.Context, path string) (*fileLock, error) {
	if info, err := os.Lstat(path); err == nil && info.Mode()&os.ModeSymlink != 0 {
		return nil, fmt.Errorf("%w: lock path is a symlink", ErrStateLock)
	}
	file, err := os.OpenFile(path, os.O_CREATE|os.O_RDWR, 0o600)
	if err != nil {
		return nil, fmt.Errorf("%w: %v", ErrStateLock, err)
	}
	for {
		err = syscall.Flock(int(file.Fd()), syscall.LOCK_EX|syscall.LOCK_NB)
		if err == nil {
			return &fileLock{file: file}, nil
		}
		if !errors.Is(err, syscall.EWOULDBLOCK) && !errors.Is(err, syscall.EAGAIN) {
			_ = file.Close()
			return nil, fmt.Errorf("%w: %v", ErrStateLock, err)
		}
		select {
		case <-ctx.Done():
			_ = file.Close()
			return nil, ctx.Err()
		case <-time.After(20 * time.Millisecond):
		}
	}
}

func (l *fileLock) Close() error {
	if l == nil || l.file == nil {
		return nil
	}
	unlockErr := syscall.Flock(int(l.file.Fd()), syscall.LOCK_UN)
	closeErr := l.file.Close()
	return errors.Join(unlockErr, closeErr)
}

func readState(path string) (State, error) {
	data, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return defaultState(), nil
	}
	if err != nil {
		return State{}, err
	}
	if len(data) == 0 {
		return defaultState(), nil
	}
	var state State
	if err := json.Unmarshal(data, &state); err != nil {
		return State{}, fmt.Errorf("decode Private Drive state: %w", err)
	}
	state.normalize()
	return state, nil
}

func writeState(path string, state State) error {
	state.normalize()
	data, err := json.MarshalIndent(state, "", "  ")
	if err != nil {
		return err
	}
	data = append(data, '\n')
	directory := filepath.Dir(path)
	temporary, err := os.CreateTemp(directory, ".state-*.tmp")
	if err != nil {
		return err
	}
	temporaryPath := temporary.Name()
	defer os.Remove(temporaryPath)
	if err := temporary.Chmod(0o600); err != nil {
		_ = temporary.Close()
		return err
	}
	if _, err := temporary.Write(data); err != nil {
		_ = temporary.Close()
		return err
	}
	if err := temporary.Sync(); err != nil {
		_ = temporary.Close()
		return err
	}
	if err := temporary.Close(); err != nil {
		return err
	}
	if err := os.Rename(temporaryPath, path); err != nil {
		return err
	}
	directoryFile, err := os.Open(directory)
	if err != nil {
		return err
	}
	defer directoryFile.Close()
	return directoryFile.Sync()
}

func NowISO() string { return time.Now().UTC().Format("2006-01-02T15:04:05Z") }

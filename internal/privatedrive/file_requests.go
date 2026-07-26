package privatedrive

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"sort"
	"strings"
	"time"

	cryptox "github.com/qunv/server-manager/remotee/internal/platform/crypto"
)

type FileRequest struct {
	Token             string                     `json:"token"`
	DestinationPath   string                     `json:"destinationPath"`
	Title             string                     `json:"title"`
	Description       string                     `json:"description"`
	AllowedExtensions string                     `json:"allowedExtensions"`
	MaxFileSize       uint64                     `json:"maxFileSize"`
	MaxTotalSize      uint64                     `json:"maxTotalSize"`
	MaxFiles          int                        `json:"maxFiles"`
	RequireSender     bool                       `json:"requireSender"`
	PasswordProtected bool                       `json:"passwordProtected"`
	Active            bool                       `json:"active"`
	ExpiresAt         string                     `json:"expiresAt"`
	CreatedBy         int64                      `json:"createdBy"`
	CreatedAt         string                     `json:"createdAt"`
	Accent            string                     `json:"accent"`
	CompanyName       string                     `json:"companyName"`
	LogoURL           string                     `json:"logoUrl"`
	SubmissionCount   int                        `json:"submissionCount,omitempty"`
	ReceivedBytes     uint64                     `json:"receivedBytes,omitempty"`
	PasswordSalt      string                     `json:"-"`
	PasswordHash      string                     `json:"-"`
	Extra             map[string]json.RawMessage `json:"-"`
}

type fileRequestRecord struct {
	Token             string                     `json:"token"`
	DestinationPath   string                     `json:"destinationPath"`
	Title             string                     `json:"title"`
	Description       string                     `json:"description"`
	AllowedExtensions string                     `json:"allowedExtensions"`
	MaxFileSize       uint64                     `json:"maxFileSize"`
	MaxTotalSize      uint64                     `json:"maxTotalSize"`
	MaxFiles          int                        `json:"maxFiles"`
	RequireSender     bool                       `json:"requireSender"`
	Active            bool                       `json:"active"`
	ExpiresAt         string                     `json:"expiresAt"`
	CreatedBy         int64                      `json:"createdBy"`
	CreatedAt         string                     `json:"createdAt"`
	Accent            string                     `json:"accent"`
	CompanyName       string                     `json:"companyName"`
	LogoURL           string                     `json:"logoUrl"`
	PasswordSalt      string                     `json:"passwordSalt,omitempty"`
	PasswordHash      string                     `json:"passwordHash,omitempty"`
	Extra             map[string]json.RawMessage `json:"-"`
}

func (r *fileRequestRecord) UnmarshalJSON(data []byte) error {
	type alias fileRequestRecord
	var decoded alias
	if err := json.Unmarshal(data, &decoded); err != nil {
		return err
	}
	*r = fileRequestRecord(decoded)
	var raw map[string]json.RawMessage
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}
	for _, key := range []string{"token", "destinationPath", "title", "description", "allowedExtensions", "maxFileSize", "maxTotalSize", "maxFiles", "requireSender", "active", "expiresAt", "createdBy", "createdAt", "accent", "companyName", "logoUrl", "passwordSalt", "passwordHash"} {
		delete(raw, key)
	}
	r.Extra = raw
	return nil
}

func (r fileRequestRecord) MarshalJSON() ([]byte, error) {
	value := map[string]any{
		"token": r.Token, "destinationPath": r.DestinationPath, "title": r.Title,
		"description": r.Description, "allowedExtensions": r.AllowedExtensions,
		"maxFileSize": r.MaxFileSize, "maxTotalSize": r.MaxTotalSize, "maxFiles": r.MaxFiles,
		"requireSender": r.RequireSender, "active": r.Active, "expiresAt": r.ExpiresAt,
		"createdBy": r.CreatedBy, "createdAt": r.CreatedAt, "accent": r.Accent,
		"companyName": r.CompanyName, "logoUrl": r.LogoURL,
	}
	if r.PasswordSalt != "" {
		value["passwordSalt"] = r.PasswordSalt
	}
	if r.PasswordHash != "" {
		value["passwordHash"] = r.PasswordHash
	}
	for key, raw := range r.Extra {
		if _, exists := value[key]; !exists {
			value[key] = raw
		}
	}
	return json.Marshal(value)
}

type FileRequestSubmission struct {
	ID          string   `json:"id"`
	Token       string   `json:"token"`
	SenderName  string   `json:"senderName"`
	SenderEmail string   `json:"senderEmail"`
	Files       []string `json:"files"`
	TotalSize   uint64   `json:"totalSize"`
	CreatedAt   string   `json:"createdAt"`
}

func (s *Store) CreateFileRequest(ctx context.Context, request FileRequest, password string) (FileRequest, error) {
	request.Title = strings.TrimSpace(request.Title)
	request.DestinationPath = strings.TrimSpace(request.DestinationPath)
	if request.Title == "" || len(request.Title) > 120 {
		return FileRequest{}, fmt.Errorf("Tiêu đề File Request không hợp lệ.")
	}
	if len(request.DestinationPath) > 1024 || request.CreatedBy <= 0 {
		return FileRequest{}, fmt.Errorf("Thư mục nhận file không hợp lệ.")
	}
	if request.MaxFiles < 0 || request.MaxFiles > 1000 {
		return FileRequest{}, fmt.Errorf("Số lượng file tối đa không hợp lệ.")
	}
	if request.ExpiresAt != "" {
		expires, ok := parseFileRequestTime(request.ExpiresAt)
		if !ok || !expires.After(time.Now()) {
			return FileRequest{}, fmt.Errorf("Thời gian hết hạn không hợp lệ.")
		}
	}
	token, err := cryptox.UUIDString()
	if err != nil {
		return FileRequest{}, err
	}
	record := fileRequestRecord{
		Token: token, DestinationPath: request.DestinationPath, Title: request.Title,
		Description: truncateUTF8(request.Description, 2000), AllowedExtensions: truncateUTF8(request.AllowedExtensions, 1000),
		MaxFileSize: request.MaxFileSize, MaxTotalSize: request.MaxTotalSize, MaxFiles: request.MaxFiles,
		RequireSender: request.RequireSender, Active: true, ExpiresAt: request.ExpiresAt,
		CreatedBy: request.CreatedBy, CreatedAt: NowISO(), Accent: truncateUTF8(request.Accent, 16),
		CompanyName: truncateUTF8(request.CompanyName, 100), LogoURL: truncateUTF8(request.LogoURL, 500),
	}
	if password != "" {
		if len(password) < 4 || len(password) > 128 {
			return FileRequest{}, fmt.Errorf("Mật khẩu File Request phải có từ 4 đến 128 ký tự.")
		}
		salt := make([]byte, 16)
		if _, err := rand.Read(salt); err != nil {
			return FileRequest{}, err
		}
		record.PasswordSalt = hex.EncodeToString(salt)
		record.PasswordHash = hex.EncodeToString(pbkdf2SHA256([]byte(password), salt, sharePasswordIterations, 32))
	}
	encoded, err := json.Marshal(record)
	if err != nil {
		return FileRequest{}, err
	}
	if err := s.WithState(ctx, true, func(state *State) error { state.FileRequests[token] = encoded; return nil }); err != nil {
		return FileRequest{}, err
	}
	return record.public(0, 0), nil
}

func (s *Store) ListFileRequests(ctx context.Context, userID int64, admin bool) ([]FileRequest, error) {
	items := []FileRequest{}
	err := s.WithState(ctx, false, func(state *State) error {
		counts := map[string]int{}
		bytesByToken := map[string]uint64{}
		for _, raw := range state.FileRequestSubmissions {
			var submission FileRequestSubmission
			if json.Unmarshal(raw, &submission) == nil {
				counts[submission.Token]++
				bytesByToken[submission.Token] += submission.TotalSize
			}
		}
		for token, raw := range state.FileRequests {
			var record fileRequestRecord
			if err := json.Unmarshal(raw, &record); err != nil {
				return err
			}
			if record.Token == "" {
				record.Token = token
			}
			if !admin && record.CreatedBy != userID {
				continue
			}
			items = append(items, record.public(counts[token], bytesByToken[token]))
		}
		return nil
	})
	sort.Slice(items, func(i, j int) bool { return items[i].CreatedAt > items[j].CreatedAt })
	return items, err
}

func (s *Store) FindFileRequest(ctx context.Context, token string) (FileRequest, bool, error) {
	var record fileRequestRecord
	found := false
	err := s.WithState(ctx, false, func(state *State) error {
		raw, ok := state.FileRequests[token]
		if !ok {
			return nil
		}
		if err := json.Unmarshal(raw, &record); err != nil {
			return err
		}
		found = record.Active && fileRequestActive(record.ExpiresAt)
		return nil
	})
	return record.public(0, 0), found, err
}

func (s *Store) VerifyFileRequestPassword(ctx context.Context, token, password string) (bool, error) {
	var record fileRequestRecord
	if err := s.WithState(ctx, false, func(state *State) error {
		raw, ok := state.FileRequests[token]
		if !ok {
			return nil
		}
		return json.Unmarshal(raw, &record)
	}); err != nil {
		return false, err
	}
	if record.PasswordHash == "" {
		return true, nil
	}
	salt, err := hex.DecodeString(record.PasswordSalt)
	if err != nil {
		return false, nil
	}
	expected, err := hex.DecodeString(record.PasswordHash)
	if err != nil || len(expected) == 0 {
		return false, nil
	}
	actual := pbkdf2SHA256([]byte(password), salt, sharePasswordIterations, len(expected))
	return constantTimeEqual(actual, expected), nil
}

func (s *Store) DeactivateFileRequest(ctx context.Context, token string, userID int64, admin bool) (bool, error) {
	changed := false
	err := s.WithState(ctx, true, func(state *State) error {
		raw, ok := state.FileRequests[token]
		if !ok {
			return nil
		}
		var record fileRequestRecord
		if err := json.Unmarshal(raw, &record); err != nil {
			return err
		}
		if !admin && record.CreatedBy != userID {
			return nil
		}
		record.Active = false
		encoded, err := json.Marshal(record)
		if err != nil {
			return err
		}
		state.FileRequests[token] = encoded
		changed = true
		return nil
	})
	return changed, err
}

func (s *Store) RecordFileRequestSubmission(ctx context.Context, submission FileRequestSubmission) error {
	if submission.ID == "" {
		id, err := cryptox.UUIDString()
		if err != nil {
			return err
		}
		submission.ID = id
	}
	if submission.CreatedAt == "" {
		submission.CreatedAt = NowISO()
	}
	raw, err := json.Marshal(submission)
	if err != nil {
		return err
	}
	return s.WithState(ctx, true, func(state *State) error {
		if _, ok := state.FileRequests[submission.Token]; !ok {
			return fmt.Errorf("File Request không còn tồn tại.")
		}
		state.FileRequestSubmissions = append(state.FileRequestSubmissions, raw)
		return nil
	})
}

func (r fileRequestRecord) public(count int, received uint64) FileRequest {
	return FileRequest{Token: r.Token, DestinationPath: r.DestinationPath, Title: r.Title, Description: r.Description,
		AllowedExtensions: r.AllowedExtensions, MaxFileSize: r.MaxFileSize, MaxTotalSize: r.MaxTotalSize,
		MaxFiles: r.MaxFiles, RequireSender: r.RequireSender, PasswordProtected: r.PasswordHash != "", Active: r.Active,
		ExpiresAt: r.ExpiresAt, CreatedBy: r.CreatedBy, CreatedAt: r.CreatedAt, Accent: r.Accent,
		CompanyName: r.CompanyName, LogoURL: r.LogoURL, SubmissionCount: count, ReceivedBytes: received}
}

func fileRequestActive(value string) bool {
	if value == "" {
		return true
	}
	t, ok := parseFileRequestTime(value)
	return ok && t.After(time.Now())
}
func parseFileRequestTime(value string) (time.Time, bool) {
	value = strings.TrimSpace(strings.Replace(value, " ", "T", 1))
	for _, layout := range []string{time.RFC3339Nano, "2006-01-02T15:04:05Z07:00"} {
		if t, err := time.Parse(layout, value); err == nil {
			return t, true
		}
	}
	return time.Time{}, false
}
func constantTimeEqual(a, b []byte) bool {
	if len(a) != len(b) {
		return false
	}
	var v byte
	for i := range a {
		v |= a[i] ^ b[i]
	}
	return v == 0
}

package privatedrive

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"strings"
)

const sharePasswordIterations = 120000

type ShareOptions struct {
	MaxDownloads      int    `json:"maxDownloads"`
	AllowUpload       bool   `json:"allowUpload"`
	UploadOnly        bool   `json:"uploadOnly"`
	PasswordProtected bool   `json:"-"`
	Title             string `json:"title"`
	Message           string `json:"message"`
	Accent            string `json:"accent"`
	CompanyName       string `json:"companyName"`
	LogoURL           string `json:"logoUrl"`
}

type shareOptionRecord struct {
	MaxDownloads      int                        `json:"maxDownloads"`
	AllowUpload       bool                       `json:"allowUpload"`
	UploadOnly        bool                       `json:"uploadOnly"`
	Title             string                     `json:"title"`
	Message           string                     `json:"message"`
	Accent            string                     `json:"accent"`
	CompanyName       string                     `json:"companyName"`
	LogoURL           string                     `json:"logoUrl"`
	UpdatedAt         string                     `json:"updatedAt"`
	PasswordSalt      string                     `json:"passwordSalt,omitempty"`
	PasswordHash      string                     `json:"passwordHash,omitempty"`
	ReservedDownloads int64                      `json:"reservedDownloads,omitempty"`
	Extra             map[string]json.RawMessage `json:"-"`
}

func (r *shareOptionRecord) UnmarshalJSON(data []byte) error {
	type alias shareOptionRecord
	var decoded alias
	if err := json.Unmarshal(data, &decoded); err != nil {
		return err
	}
	*r = shareOptionRecord(decoded)
	var raw map[string]json.RawMessage
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}
	for _, key := range []string{"maxDownloads", "allowUpload", "uploadOnly", "title", "message", "accent", "companyName", "logoUrl", "updatedAt", "passwordSalt", "passwordHash", "reservedDownloads"} {
		delete(raw, key)
	}
	r.Extra = raw
	return nil
}

func (r shareOptionRecord) MarshalJSON() ([]byte, error) {
	value := map[string]any{
		"maxDownloads": r.MaxDownloads, "allowUpload": r.AllowUpload, "uploadOnly": r.UploadOnly,
		"title": r.Title, "message": r.Message, "accent": r.Accent,
		"companyName": r.CompanyName, "logoUrl": r.LogoURL, "updatedAt": r.UpdatedAt,
	}
	if r.PasswordSalt != "" {
		value["passwordSalt"] = r.PasswordSalt
	}
	if r.PasswordHash != "" {
		value["passwordHash"] = r.PasswordHash
	}
	if r.ReservedDownloads != 0 {
		value["reservedDownloads"] = r.ReservedDownloads
	}
	for key, raw := range r.Extra {
		if _, exists := value[key]; !exists {
			value[key] = raw
		}
	}
	return json.Marshal(value)
}

func (s *Store) ShareOptions(ctx context.Context, token string) (ShareOptions, error) {
	var record shareOptionRecord
	if err := s.WithState(ctx, false, func(state *State) error {
		raw, ok := state.ShareOptions[token]
		if !ok || len(raw) == 0 {
			return nil
		}
		return json.Unmarshal(raw, &record)
	}); err != nil {
		return ShareOptions{}, err
	}
	return ShareOptions{
		MaxDownloads: max(record.MaxDownloads, 0), AllowUpload: record.AllowUpload,
		UploadOnly: record.UploadOnly, PasswordProtected: record.PasswordHash != "",
		Title: record.Title, Message: record.Message, Accent: record.Accent,
		CompanyName: record.CompanyName, LogoURL: record.LogoURL,
	}, nil
}

func (s *Store) SaveShareOptions(ctx context.Context, token, password string, options ShareOptions) error {
	return s.WithState(ctx, true, func(state *State) error {
		var record shareOptionRecord
		if raw := state.ShareOptions[token]; len(raw) > 0 {
			if err := json.Unmarshal(raw, &record); err != nil {
				return err
			}
		}
		record.MaxDownloads = max(options.MaxDownloads, 0)
		record.AllowUpload = options.AllowUpload
		record.UploadOnly = options.UploadOnly
		record.Title = truncateUTF8(options.Title, 120)
		record.Message = truncateUTF8(options.Message, 1000)
		record.Accent = truncateUTF8(options.Accent, 16)
		record.CompanyName = truncateUTF8(options.CompanyName, 100)
		record.LogoURL = truncateUTF8(options.LogoURL, 500)
		record.UpdatedAt = NowISO()
		if password != "" {
			if len(password) < 4 || len(password) > 128 {
				return fmt.Errorf("Mật khẩu link phải có từ 4 đến 128 ký tự.")
			}
			salt := make([]byte, 16)
			if _, err := rand.Read(salt); err != nil {
				return fmt.Errorf("Không thể bảo vệ mật khẩu link: %w", err)
			}
			record.PasswordSalt = hex.EncodeToString(salt)
			record.PasswordHash = hex.EncodeToString(pbkdf2SHA256([]byte(password), salt, sharePasswordIterations, 32))
		} else if !options.PasswordProtected {
			record.PasswordSalt, record.PasswordHash = "", ""
		}
		encoded, err := json.Marshal(record)
		if err != nil {
			return err
		}
		state.ShareOptions[token] = encoded
		return nil
	})
}

func (s *Store) VerifySharePassword(ctx context.Context, token, password string) (bool, error) {
	var record shareOptionRecord
	if err := s.WithState(ctx, false, func(state *State) error {
		raw := state.ShareOptions[token]
		if len(raw) == 0 {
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
	derived := pbkdf2SHA256([]byte(password), salt, sharePasswordIterations, len(expected))
	return subtle.ConstantTimeCompare(derived, expected) == 1, nil
}

func (s *Store) ReserveShareDownload(ctx context.Context, token string, observedDownloads int64) error {
	return s.WithState(ctx, true, func(state *State) error {
		var record shareOptionRecord
		if raw := state.ShareOptions[token]; len(raw) > 0 {
			if err := json.Unmarshal(raw, &record); err != nil {
				return err
			}
		}
		reserved := max(record.ReservedDownloads, observedDownloads)
		if record.MaxDownloads > 0 && reserved >= int64(record.MaxDownloads) {
			return fmt.Errorf("Link đã đạt giới hạn lượt tải.")
		}
		record.ReservedDownloads = reserved + 1
		encoded, err := json.Marshal(record)
		if err != nil {
			return err
		}
		state.ShareOptions[token] = encoded
		return nil
	})
}

func (s *Store) RemoveShareOptions(ctx context.Context, token string) error {
	return s.WithState(ctx, true, func(state *State) error {
		delete(state.ShareOptions, token)
		return nil
	})
}

func pbkdf2SHA256(password, salt []byte, iterations, length int) []byte {
	const size = sha256.Size
	blocks := (length + size - 1) / size
	output := make([]byte, 0, blocks*size)
	for block := 1; block <= blocks; block++ {
		mac := hmac.New(sha256.New, password)
		_, _ = mac.Write(salt)
		_, _ = mac.Write([]byte{byte(block >> 24), byte(block >> 16), byte(block >> 8), byte(block)})
		u := mac.Sum(nil)
		t := append([]byte(nil), u...)
		for index := 1; index < iterations; index++ {
			mac = hmac.New(sha256.New, password)
			_, _ = mac.Write(u)
			u = mac.Sum(nil)
			for offset := range t {
				t[offset] ^= u[offset]
			}
		}
		output = append(output, t...)
	}
	return output[:length]
}

func truncateUTF8(value string, maximum int) string {
	if len(value) <= maximum {
		return value
	}
	value = value[:maximum]
	for len(value) > 0 && strings.ToValidUTF8(value, "") != value {
		value = value[:len(value)-1]
	}
	return value
}

package i18n

import (
	"net/http"
	"sort"
	"strconv"
	"strings"
)

type Language string

const (
	Vietnamese Language = "vi"
	English    Language = "en"
)

var messages = map[Language]map[string]string{
	Vietnamese: {
		"dashboard.daemonNoResponse": "Docker daemon không phản hồi.",
		"audit.adminOnly":            "Chức năng này chỉ dành cho quản trị viên.",
		"audit.readFailed":           "Không thể đọc nhật ký hoạt động.",
		"audit.integrityFailed":      "Không thể kiểm tra chuỗi audit.",
		"audit.deletedUser":          "Người dùng đã xoá",
	},
	English: {
		"dashboard.daemonNoResponse": "The Docker daemon is not responding.",
		"audit.adminOnly":            "This feature is available to administrators only.",
		"audit.readFailed":           "Unable to read the activity log.",
		"audit.integrityFailed":      "Unable to verify the audit chain.",
		"audit.deletedUser":          "Deleted user",
	},
}

type languagePreference struct {
	language Language
	quality  float64
	order    int
}

func Resolve(acceptLanguage string) Language {
	preferences := make([]languagePreference, 0, 4)
	for order, part := range strings.Split(acceptLanguage, ",") {
		fields := strings.Split(strings.TrimSpace(part), ";")
		language := normalize(fields[0])
		if language == "" {
			continue
		}
		quality := 1.0
		for _, parameter := range fields[1:] {
			name, value, found := strings.Cut(strings.TrimSpace(parameter), "=")
			if !found || !strings.EqualFold(name, "q") {
				continue
			}
			parsed, err := strconv.ParseFloat(value, 64)
			if err != nil || parsed < 0 || parsed > 1 {
				quality = 0
			} else {
				quality = parsed
			}
		}
		if quality > 0 {
			preferences = append(preferences, languagePreference{language: language, quality: quality, order: order})
		}
	}
	sort.SliceStable(preferences, func(i, j int) bool {
		if preferences[i].quality == preferences[j].quality {
			return preferences[i].order < preferences[j].order
		}
		return preferences[i].quality > preferences[j].quality
	})
	if len(preferences) > 0 {
		return preferences[0].language
	}
	return Vietnamese
}

func RequestLanguage(r *http.Request) Language {
	if r == nil {
		return Vietnamese
	}
	return Resolve(r.Header.Get("Accept-Language"))
}

func Text(r *http.Request, key string) string {
	return TextFor(RequestLanguage(r), key)
}

func TextFor(language Language, key string) string {
	if translated := messages[language][key]; translated != "" {
		return translated
	}
	if translated := messages[Vietnamese][key]; translated != "" {
		return translated
	}
	return key
}

func normalize(value string) Language {
	value = strings.ToLower(strings.TrimSpace(value))
	if separator := strings.IndexAny(value, "-_"); separator >= 0 {
		value = value[:separator]
	}
	switch value {
	case string(English):
		return English
	case string(Vietnamese):
		return Vietnamese
	default:
		return ""
	}
}

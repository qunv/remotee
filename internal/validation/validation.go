package validation

import (
	"net/url"
	"regexp"
	"strings"
	"time"
)

var usernamePattern = regexp.MustCompile(`^[a-zA-Z0-9_.-]{3,32}$`)
var siteKeyPattern = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{1,63}$`)
var containerPattern = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,127}$`)
var containerNamePattern = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_.-]{1,127}$`)
var envPattern = regexp.MustCompile(`^[a-zA-Z_][a-zA-Z0-9_]*=.*$`)
var imagePattern = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9._/:@-]{0,254}$`)
var imageTagPattern = regexp.MustCompile(`^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,127}$`)

func Username(v string) bool { return usernamePattern.MatchString(v) }
func SiteKey(v string) bool  { return siteKeyPattern.MatchString(v) }
func SiteURL(v string) bool {
	if v == "" {
		return true
	}
	if len(v) > 255 || strings.ContainsAny(v, " \t\r\n") {
		return false
	}
	u, err := url.Parse(v)
	return err == nil && (u.Scheme == "http" || u.Scheme == "https") && u.Host != ""
}
func ContainerReference(v string) bool { return containerPattern.MatchString(v) }
func ContainerName(v string) bool      { return containerNamePattern.MatchString(v) }
func Environment(v string) bool {
	return len(v) <= 4096 && !strings.ContainsAny(v, "\r\n") && envPattern.MatchString(v)
}
func ImageReference(v string) bool { return imagePattern.MatchString(v) }
func ImageRepository(v string) bool {
	if !ImageReference(v) || strings.Contains(v, "@") {
		return false
	}
	slash := strings.LastIndex(v, "/")
	colon := strings.LastIndex(v, ":")
	return colon < 0 || (slash >= 0 && colon < slash)
}
func ImageTag(v string) bool { return imageTagPattern.MatchString(v) }
func DateOfBirth(v string) bool {
	if v == "" {
		return true
	}
	t, err := time.Parse("2006-01-02", v)
	if err != nil {
		return false
	}
	earliest := time.Date(1900, 1, 1, 0, 0, 0, 0, time.UTC)
	today := time.Now().UTC().Truncate(24 * time.Hour)
	return !t.Before(earliest) && !t.After(today)
}

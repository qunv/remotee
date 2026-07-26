package buildinfo

import (
	"runtime"
	"strings"
)

var (
	Version   = "dev"
	Commit    = "unknown"
	BuildTime = "unknown"
	Dirty     = "true"
)

type Info struct {
	Version   string `json:"version"`
	Commit    string `json:"commit"`
	BuildTime string `json:"buildTime"`
	Dirty     bool   `json:"dirty"`
	GoVersion string `json:"goVersion"`
}

func Current() Info {
	return Info{
		Version: normalized(Version, "dev"), Commit: normalized(Commit, "unknown"),
		BuildTime: normalized(BuildTime, "unknown"), Dirty: parseDirty(Dirty), GoVersion: runtime.Version(),
	}
}

func normalized(value, fallback string) string {
	value = strings.TrimSpace(value)
	if value == "" {
		return fallback
	}
	return value
}

func parseDirty(value string) bool {
	switch strings.ToLower(strings.TrimSpace(value)) {
	case "false", "0", "no", "clean":
		return false
	default:
		return true
	}
}

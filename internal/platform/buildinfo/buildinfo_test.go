package buildinfo

import "testing"

func TestCurrentNormalizesInjectedValues(t *testing.T) {
	previousVersion, previousCommit, previousBuildTime, previousDirty := Version, Commit, BuildTime, Dirty
	t.Cleanup(func() {
		Version, Commit, BuildTime, Dirty = previousVersion, previousCommit, previousBuildTime, previousDirty
	})
	Version, Commit, BuildTime, Dirty = " v1.2.3 ", " abc123 ", "2026-07-26T00:00:00Z", "false"
	info := Current()
	if info.Version != "v1.2.3" || info.Commit != "abc123" || info.BuildTime != "2026-07-26T00:00:00Z" || info.Dirty || info.GoVersion == "" {
		t.Fatalf("info = %#v", info)
	}
}

func TestCurrentDefaultsDirtyForUnknownValue(t *testing.T) {
	previous := Dirty
	t.Cleanup(func() { Dirty = previous })
	Dirty = "unknown"
	if !Current().Dirty {
		t.Fatal("unknown dirty state must fail closed")
	}
}

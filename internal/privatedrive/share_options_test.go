package privatedrive

import (
	"encoding/json"
	"testing"
)

func TestShareOptionRecordDropsLegacyReservedDownloads(t *testing.T) {
	var record shareOptionRecord
	if err := json.Unmarshal([]byte(`{
		"maxDownloads": 5,
		"reservedDownloads": 4,
		"futureOption": {"enabled": true}
	}`), &record); err != nil {
		t.Fatal(err)
	}
	encoded, err := json.Marshal(record)
	if err != nil {
		t.Fatal(err)
	}
	var raw map[string]json.RawMessage
	if err := json.Unmarshal(encoded, &raw); err != nil {
		t.Fatal(err)
	}
	if _, exists := raw["reservedDownloads"]; exists {
		t.Fatalf("legacy reservation state was preserved: %s", encoded)
	}
	if _, exists := raw["futureOption"]; !exists {
		t.Fatalf("unknown share option was discarded: %s", encoded)
	}
}

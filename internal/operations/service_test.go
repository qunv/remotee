package operations

import (
	"encoding/json"
	"net/http/httptest"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/qunv/server-manager/remotee/internal/platform/observability"
)

func TestSnapshotIncludesBuildProcessAndDatabase(t *testing.T) {
	pool, err := pgxpool.New(t.Context(), "postgres://user:password@127.0.0.1:1/database?sslmode=disable")
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	service := New(pool, observability.New())
	response := httptest.NewRecorder()
	if err := service.snapshot(response, nil); err != nil {
		t.Fatal(err)
	}
	var body map[string]any
	if err := json.Unmarshal(response.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if body["build"] == nil || body["process"] == nil || body["database"] == nil {
		t.Fatalf("body = %#v", body)
	}
}

package dockerproxy

import (
	"net/http"
	"testing"
)

func TestPolicyAllowsOnlyRequiredDockerSurface(t *testing.T) {
	policy := Policy{}
	allowed := []struct{ method, path string }{
		{http.MethodGet, "/_ping"},
		{http.MethodGet, "/v1.45/info"},
		{http.MethodGet, "/v1.45/containers/json"},
		{http.MethodPost, "/v1.45/containers/create"},
		{http.MethodGet, "/v1.45/containers/abc/json"},
		{http.MethodPost, "/v1.45/containers/abc/start"},
		{http.MethodDelete, "/v1.45/containers/abc"},
		{http.MethodPost, "/v1.45/images/create"},
		{http.MethodGet, "/v1.45/images/library/busybox/json"},
		{http.MethodPost, "/v1.45/images/library/busybox/tag"},
		{http.MethodDelete, "/v1.45/images/library/busybox"},
		{http.MethodPost, "/v1.45/networks/create"},
		{http.MethodPost, "/v1.45/networks/abc/connect"},
		{http.MethodPost, "/v1.45/volumes/create"},
		{http.MethodDelete, "/v1.45/volumes/data"},
		{http.MethodPost, "/v1.45/build"},
	}
	for _, item := range allowed {
		if !policy.Allowed(item.method, item.path) {
			t.Errorf("expected allowed: %s %s", item.method, item.path)
		}
	}
	denied := []struct{ method, path string }{
		{http.MethodPost, "/v1.45/containers/abc/exec"},
		{http.MethodPut, "/v1.45/containers/abc/archive"},
		{http.MethodGet, "/v1.45/containers/abc/archive"},
		{http.MethodPost, "/v1.45/exec/abc/start"},
		{http.MethodGet, "/v1.45/plugins"},
		{http.MethodPost, "/v1.45/swarm/init"},
		{http.MethodGet, "/v1.45/secrets"},
		{http.MethodGet, "/v1.45/services"},
		{http.MethodPost, "/v1.45/containers/prune"},
		{http.MethodPost, "/v1.45/images/prune"},
		{http.MethodPost, "/v1.45/session"},
		{http.MethodPost, "/grpc"},
		{http.MethodGet, "/v1.45/../info"},
	}
	for _, item := range denied {
		if policy.Allowed(item.method, item.path) {
			t.Errorf("expected denied: %s %s", item.method, item.path)
		}
	}
}

func TestReadOnlyPolicyRejectsMutations(t *testing.T) {
	policy := Policy{ReadOnly: true}
	if !policy.Allowed(http.MethodGet, "/v1.45/containers/json") {
		t.Fatal("read endpoint denied")
	}
	if policy.Allowed(http.MethodPost, "/v1.45/containers/create") {
		t.Fatal("mutation allowed in read-only mode")
	}
}

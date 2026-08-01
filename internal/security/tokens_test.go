package security

import (
	"reflect"
	"testing"

	"github.com/qunv/remotee/internal/access"
)

func TestValidateScopesSupportsExternalLeastPrivilege(t *testing.T) {
	scopes, ok := validateScopes(access.RoleViewer, []string{"projects:read", "stacks:read", "deployments:read", "mcp:invoke", "projects:read"})
	if !ok {
		t.Fatal("viewer external read scopes rejected")
	}
	want := []string{"deployments:read", "mcp:invoke", "projects:read", "stacks:read"}
	if !reflect.DeepEqual(scopes, want) {
		t.Fatalf("scopes=%v want=%v", scopes, want)
	}
	if _, ok := validateScopes(access.RoleViewer, []string{"deployments:write"}); !ok {
		t.Fatal("resource role, not global viewer role, should bound external write at resource validation")
	}
	if _, ok := validateScopes(access.RoleViewer, []string{"docker:write"}); ok {
		t.Fatal("global Docker write accepted for viewer")
	}
	if _, ok := validateScopes(access.RoleOperator, []string{"integrations:manage"}); !ok {
		t.Fatal("integration action scope should be validated against resource admin later")
	}
	if _, ok := validateScopes(access.RoleViewer, []string{"terminal:write"}); ok {
		t.Fatal("unknown/dangerous scope accepted")
	}
}

func TestValidateTokenResourceInputs(t *testing.T) {
	values, ok := validateTokenResourceInputs([]tokenResourceInput{{ID: 7, Role: access.RoleViewer}, {ID: 7, Role: access.RoleViewer}, {ID: 9, Role: access.RoleOperator}})
	if !ok || len(values) != 2 || values[7] != access.RoleViewer || values[9] != access.RoleOperator {
		t.Fatalf("values=%v ok=%v", values, ok)
	}
	for _, invalid := range [][]tokenResourceInput{
		{{ID: 0, Role: access.RoleViewer}},
		{{ID: 1, Role: access.Role("owner")}},
		{{ID: 1, Role: access.RoleViewer}, {ID: 1, Role: access.RoleOperator}},
	} {
		if _, ok := validateTokenResourceInputs(invalid); ok {
			t.Fatalf("invalid resource scope accepted: %+v", invalid)
		}
	}
}

func TestRequestedExternalScope(t *testing.T) {
	if !requestedExternalScope([]string{"read", "deployments:read"}) {
		t.Fatal("external scope not detected")
	}
	if requestedExternalScope([]string{"read", "docker:read"}) {
		t.Fatal("legacy-only token marked external")
	}
}

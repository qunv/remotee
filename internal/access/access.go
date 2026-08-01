package access

import "context"

type Role string

const (
	RoleAdmin    Role = "admin"
	RoleOperator Role = "operator"
	RoleViewer   Role = "viewer"
)

func ParseRole(value string) (Role, bool) {
	role := Role(value)
	switch role {
	case RoleAdmin, RoleOperator, RoleViewer:
		return role, true
	}
	return "", false
}
func (r Role) ManageUsers() bool   { return r == RoleAdmin }
func (r Role) OperateDocker() bool { return r == RoleAdmin || r == RoleOperator }
func (r Role) ManageFiles() bool   { return r == RoleAdmin || r == RoleOperator }

func (r Role) Allows(required Role) bool {
	rank := map[Role]int{RoleViewer: 1, RoleOperator: 2, RoleAdmin: 3}
	return rank[r] >= rank[required]
}

type Principal struct {
	ID             int64           `json:"id"`
	Username       string          `json:"username"`
	DisplayName    string          `json:"displayName"`
	Role           Role            `json:"role"`
	SessionID      string          `json:"-"`
	APIToken       bool            `json:"-"`
	TokenID        int64           `json:"-"`
	TokenScopes    map[string]bool `json:"-"`
	ProjectScopes  map[int64]Role  `json:"-"`
	StackScopes    map[int64]Role  `json:"-"`
	ResourceScoped bool            `json:"-"`
}

func (p Principal) HasScope(scope string) bool {
	return p.TokenScopes["all"] || p.TokenScopes[scope]
}

func (p Principal) ResourceRole(stackID, projectID int64) (Role, bool) {
	if role, ok := p.StackScopes[stackID]; ok {
		return role, true
	}
	role, ok := p.ProjectScopes[projectID]
	return role, ok
}

func (p Principal) AllowsResource(stackID, projectID int64, required Role) bool {
	if !p.APIToken || !p.ResourceScoped {
		return true
	}
	role, ok := p.ResourceRole(stackID, projectID)
	return ok && role.Allows(required)
}

type key struct{}

func WithPrincipal(ctx context.Context, p Principal) context.Context {
	return context.WithValue(ctx, key{}, p)
}
func PrincipalFrom(ctx context.Context) (Principal, bool) {
	p, ok := ctx.Value(key{}).(Principal)
	return p, ok
}

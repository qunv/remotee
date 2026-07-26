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

type Principal struct {
	ID          int64  `json:"id"`
	Username    string `json:"username"`
	DisplayName string `json:"displayName"`
	Role        Role   `json:"role"`
	SessionKey  string `json:"-"`
	APIToken    bool   `json:"-"`
}
type key struct{}

func WithPrincipal(ctx context.Context, p Principal) context.Context {
	return context.WithValue(ctx, key{}, p)
}
func PrincipalFrom(ctx context.Context) (Principal, bool) {
	p, ok := ctx.Value(key{}).(Principal)
	return p, ok
}

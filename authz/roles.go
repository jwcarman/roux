package authz

import "slices"

// SuperAdmin is the id of the role that holds every permission the app declares. Every app.json
// declares it (it needs a display name); it never grants or includes, and nothing includes it.
const SuperAdmin = "superadmin"

// Role is a role as app.json declares it, its includes already followed: Permissions is everything
// it holds, sorted. Start is the path a holder opens on after signing in.
type Role struct {
	ID          string
	Name        string
	Permissions []string
	Start       string
}

// Roles is the app's roles, in app.json's order: what a held role id means. It is built once at
// startup and never changes while the app runs.
type Roles struct {
	all  []Role
	byID map[string]Role
}

// NewRoles indexes roles already checked (internal/appfile checks app.json before it gets here).
func NewRoles(roles []Role) Roles {
	r := Roles{all: slices.Clone(roles), byID: make(map[string]Role, len(roles))}
	for _, role := range roles {
		r.byID[role.ID] = role
	}
	return r
}

// All is every role, in app.json's order: the order pickers offer them.
func (r Roles) All() []Role { return slices.Clone(r.all) }

// Find is the role with the id.
func (r Roles) Find(id string) (Role, bool) {
	role, ok := r.byID[id]
	return role, ok
}

// Permissions is what the role holds; nil for an id app.json does not declare.
func (r Roles) Permissions(id string) []string {
	role, ok := r.byID[id]
	if !ok {
		return nil
	}
	return slices.Clone(role.Permissions)
}

// Holding is the ids of the roles holding the permission, in app.json's order.
func (r Roles) Holding(permission string) []string {
	var ids []string
	for _, role := range r.all {
		if slices.Contains(role.Permissions, permission) {
			ids = append(ids, role.ID)
		}
	}
	return ids
}

// Name is the role's display name, what a person reads; the id itself for one app.json does not
// declare.
func (r Roles) Name(id string) string {
	if role, ok := r.byID[id]; ok {
		return role.Name
	}
	return id
}

// Package authz is roles and permissions. The app declares its roles in app.json (each role's
// grants, and the roles it includes); roux holds them in memory (Roles). The database holds only
// who has which role: one role a person, in roux_identity_role.
//
// Permissions are plain strings ("users.read"), declared as constants by the module that checks
// them. superadmin holds every permission the app declares.
package authz

import (
	"context"
	"embed"
	"errors"
	"fmt"
	"slices"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/jwcarman/roux/authn"
	"github.com/jwcarman/roux/pgdb"
	"github.com/jwcarman/roux/problem"
)

//go:embed migrations/*.sql
var migrations embed.FS

// Migration is who holds which role.
var Migration = pgdb.Migration{Name: "roux-authz", FS: migrations, Dir: "migrations", After: []string{"roux-authn"}}

// Service answers what a person may do: their role from the database, its permissions from Roles.
type Service struct {
	Pool  *pgxpool.Pool
	Roles Roles
}

// AccessOf is authn.Config.Access: the identity's role and its permissions, each sorted and never
// nil. A role app.json no longer declares holds nothing (startup refuses to run with one held).
func (s Service) AccessOf(ctx context.Context, identityID uuid.UUID) (authn.Access, error) {
	role, held, err := RoleOf(ctx, s.Pool, identityID)
	if err != nil || !held {
		return authn.Access{Roles: []string{}, Permissions: []string{}}, err
	}
	perms := s.Roles.Permissions(role)
	if perms == nil {
		perms = []string{}
	}
	slices.Sort(perms)
	return authn.Access{Roles: []string{role}, Permissions: perms}, nil
}

var _ authn.AccessFunc = Service{}.AccessOf

// RoleOf is the id of the role the identity holds, if any.
func RoleOf(ctx context.Context, db authn.DBTX, identityID uuid.UUID) (string, bool, error) {
	var role string
	err := db.QueryRow(ctx, `select role from roux_identity_role where identity_id = $1`, identityID).Scan(&role)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", false, nil
	}
	return role, err == nil, err
}

// Give gives the identity the role, in place of the one it held: a person holds one role. The
// caller checks the role is declared.
func Give(ctx context.Context, db authn.DBTX, identityID uuid.UUID, role string) error {
	_, err := db.Exec(ctx, `
		insert into roux_identity_role (identity_id, role) values ($1, $2)
		on conflict (identity_id) do update set role = excluded.role`, identityID, role)
	return err
}

// Holder is someone holding a role.
type Holder struct {
	IdentityID uuid.UUID
	Role       string
}

// HoldersOfUndeclared is everyone, active or deactivated, holding a role roles does not declare:
// startup refuses to run while there is one, since they would hold nothing.
func HoldersOfUndeclared(ctx context.Context, db interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
}, roles Roles) ([]Holder, error) {
	declared := make([]string, 0, len(roles.all))
	for _, r := range roles.all {
		declared = append(declared, r.ID)
	}
	rows, err := db.Query(ctx, `
		select identity_id, role from roux_identity_role
		 where not (role = any($1)) order by role, identity_id`, declared)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (Holder, error) {
		var h Holder
		return h, row.Scan(&h.IdentityID, &h.Role)
	})
}

// ErrLastSuperAdmin means a change would leave no active superadmin.
var ErrLastSuperAdmin = errors.New("authz: the change would leave no active superadmin")

// LastSuperAdminProblem is how the API answers ErrLastSuperAdmin, naming the role as people read
// it (its app.json name). The code stays last-admin.
func LastSuperAdminProblem(roleName string) *problem.Problem {
	p := problem.Conflict(fmt.Sprintf("The last %s can't be removed", roleName))
	p.Type = "urn:roux:error:last-admin"
	p.Code = "last-admin"
	return p
}

// EnsureSuperAdmin returns ErrLastSuperAdmin unless some active identity holds superadmin. Call it
// inside the transaction that deactivates someone or changes a role, after the change, while
// holding a lock that serializes such changes: when it fails, roll the transaction back.
func EnsureSuperAdmin(ctx context.Context, db authn.DBTX) error {
	var exists bool
	err := db.QueryRow(ctx, `
		select exists (
		  select 1 from roux_identity i join roux_identity_role ir on ir.identity_id = i.id
		   where i.status = $1 and ir.role = $2)`, authn.StatusActive, SuperAdmin).Scan(&exists)
	if err != nil {
		return err
	}
	if !exists {
		return ErrLastSuperAdmin
	}
	return nil
}

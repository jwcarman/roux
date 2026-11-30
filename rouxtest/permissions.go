package rouxtest

import (
	"context"
	"slices"

	"github.com/jackc/pgx/v5"

	"github.com/jwcarman/roux/authz"
	"github.com/jwcarman/roux/page"
)

// T is what the checks need of a test: *testing.T is one.
type T interface {
	Helper()
	Errorf(format string, args ...any)
	Fatalf(format string, args ...any)
}

// CheckGrants is the check an application's roles test runs after all its migrations: OWNER holds
// exactly the permissions there are, and no role grants one nobody declares. A forgotten grant or
// a typo in a migration fails it, naming the permission.
func CheckGrants(t T, db page.Querier, permissions ...string) {
	t.Helper()
	ctx := context.Background()
	rows, err := db.Query(ctx, `
		select r.name as role, rp.permission
		  from roux_role_permission rp join roux_role r on r.id = rp.role_id
		 order by r.name, rp.permission`)
	if err != nil {
		t.Fatalf("rouxtest: reading the grants: %v", err)
	}
	type grant struct {
		Role       string `db:"role"`
		Permission string `db:"permission"`
	}
	grants, err := pgx.CollectRows(rows, pgx.RowToStructByName[grant])
	if err != nil {
		t.Fatalf("rouxtest: reading the grants: %v", err)
	}
	owner := map[string]bool{}
	for _, g := range grants {
		if !slices.Contains(permissions, g.Permission) {
			t.Errorf("rouxtest: %s is granted %q, which no permission declares", g.Role, g.Permission)
		}
		if g.Role == authz.RoleOwner {
			owner[g.Permission] = true
		}
	}
	for _, p := range permissions {
		if !owner[p] {
			t.Errorf("rouxtest: %s does not hold %q: grant it in the migration that adds it", authz.RoleOwner, p)
		}
	}
}

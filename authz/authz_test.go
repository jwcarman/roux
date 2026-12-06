package authz_test

import (
	"context"
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/jwcarman/roux/authn"
	"github.com/jwcarman/roux/authz"
	"github.com/jwcarman/roux/pgtest"
)

var testRoles = authz.NewRoles([]authz.Role{
	{ID: authz.SuperAdmin, Name: "Owner", Permissions: []string{"jobs.work", "users.read"}, Start: "/"},
	{ID: "plumber", Name: "Plumber", Permissions: []string{"jobs.work", "users.read"}, Start: "/today"},
})

func setup(t *testing.T) (*pgxpool.Pool, authz.Service) {
	t.Helper()
	pool := pgtest.Pool(t, authn.Migration, authz.Migration)
	return pool, authz.Service{Pool: pool, Roles: testRoles}
}

func identity(t *testing.T, pool *pgxpool.Pool) uuid.UUID {
	t.Helper()
	id, err := authn.CreateIdentity(context.Background(), pool, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	return id
}

func give(t *testing.T, pool *pgxpool.Pool, id uuid.UUID, role string) {
	t.Helper()
	if err := authz.Give(context.Background(), pool, id, role); err != nil {
		t.Fatal(err)
	}
}

func deactivate(t *testing.T, pool *pgxpool.Pool, id uuid.UUID) {
	t.Helper()
	if _, err := pool.Exec(context.Background(), `update roux_identity set status = 'DEACTIVATED' where id = $1`, id); err != nil {
		t.Fatal(err)
	}
}

func TestAccessOfAnswersTheRolesFlattenedPermissions(t *testing.T) {
	pool, svc := setup(t)
	id := identity(t, pool)
	if got, err := svc.AccessOf(context.Background(), id); err != nil || got.Roles == nil || got.Permissions == nil ||
		len(got.Roles)+len(got.Permissions) != 0 {
		t.Fatalf("no role: %+v %v (want empty, not nil)", got, err)
	}
	give(t, pool, id, "plumber")
	got, err := svc.AccessOf(context.Background(), id)
	if err != nil || !slices.Equal(got.Roles, []string{"plumber"}) || !slices.Equal(got.Permissions, []string{"jobs.work", "users.read"}) {
		t.Fatalf("plumber: %+v %v", got, err)
	}
}

func TestAccessOfAnUndeclaredRoleIsEmpty(t *testing.T) {
	pool, svc := setup(t)
	id := identity(t, pool)
	give(t, pool, id, "gone")
	got, err := svc.AccessOf(context.Background(), id)
	if err != nil || !slices.Equal(got.Roles, []string{"gone"}) || got.Permissions == nil || len(got.Permissions) != 0 {
		t.Fatalf("undeclared role: %+v %v", got, err)
	}
}

func TestGiveReplacesTheRoleHeld(t *testing.T) {
	pool, _ := setup(t)
	ctx := context.Background()
	id := identity(t, pool)
	if _, held, err := authz.RoleOf(ctx, pool, id); err != nil || held {
		t.Fatalf("before: %v %v", held, err)
	}
	give(t, pool, id, "plumber")
	give(t, pool, id, authz.SuperAdmin)
	if role, held, err := authz.RoleOf(ctx, pool, id); err != nil || !held || role != authz.SuperAdmin {
		t.Fatalf("after: %q %v %v", role, held, err)
	}
}

func TestEnsureSuperAdminIgnoresDeactivatedHolders(t *testing.T) {
	pool, _ := setup(t)
	ctx := context.Background()
	if err := authz.EnsureSuperAdmin(ctx, pool); !errors.Is(err, authz.ErrLastSuperAdmin) {
		t.Fatalf("nobody: %v", err)
	}
	first := identity(t, pool)
	give(t, pool, first, authz.SuperAdmin)
	if err := authz.EnsureSuperAdmin(ctx, pool); err != nil {
		t.Fatalf("one active: %v", err)
	}
	deactivate(t, pool, first)
	if err := authz.EnsureSuperAdmin(ctx, pool); !errors.Is(err, authz.ErrLastSuperAdmin) {
		t.Fatalf("only a deactivated one: %v", err)
	}
}

func TestHoldersOfUndeclaredFindsDeactivatedToo(t *testing.T) {
	pool, _ := setup(t)
	active, gone, fine := identity(t, pool), identity(t, pool), identity(t, pool)
	give(t, pool, active, "manager")
	give(t, pool, gone, "manager")
	give(t, pool, fine, "plumber")
	deactivate(t, pool, gone)
	holders, err := authz.HoldersOfUndeclared(context.Background(), pool, testRoles)
	if err != nil || len(holders) != 2 {
		t.Fatalf("holders: %+v %v", holders, err)
	}
	for _, h := range holders {
		if h.Role != "manager" || (h.IdentityID != active && h.IdentityID != gone) {
			t.Fatalf("holder: %+v", h)
		}
	}
}

func TestLastSuperAdminProblemNamesTheRole(t *testing.T) {
	p := authz.LastSuperAdminProblem("Owner")
	if p.Detail != "The last Owner can't be removed" || p.Code != "last-admin" || p.Status != 409 {
		t.Fatalf("problem: %+v", p)
	}
}

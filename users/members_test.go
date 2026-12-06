package users_test

import (
	"context"
	"errors"
	"slices"
	"testing"

	"github.com/google/uuid"

	"github.com/jwcarman/roux/problem"
	"github.com/jwcarman/roux/users"
)

func TestOnlyActiveMembersPassTheCheck(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	ada := f.person("Ada", "ada@example.test", "")
	grace := f.person("Grace", "grace@example.test", "")
	if err := users.MustBeActive(ctx, f.Pool, "assigneeIds", []uuid.UUID{ada, grace, ada}); err != nil {
		t.Fatalf("active members, one twice: %v", err)
	}
	if err := users.MustBeActive(ctx, f.Pool, "assigneeIds", nil); err != nil {
		t.Fatalf("nobody: %v", err)
	}
	if _, err := f.Pool.Exec(ctx, `update roux_identity set status = 'DEACTIVATED' where id = $1`, grace); err != nil {
		t.Fatal(err)
	}
	for name, ids := range map[string][]uuid.UUID{"deactivated": {ada, grace}, "a stranger": {uuid.New()}} {
		err := users.MustBeActive(ctx, f.Pool, "assigneeIds", ids)
		var p *problem.Problem
		if !errors.As(err, &p) || p.Status != 400 || len(p.Errors) != 1 ||
			p.Errors[0].Field != "assigneeIds" || p.Errors[0].Message != users.MustBeActiveMembers {
			t.Errorf("%s: %v", name, err)
		}
	}
}

func TestMembersAreNamedInOrderWithWhetherTheyAreActive(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	grace := f.person("grace Hopper", "grace@example.test", "")
	ada := f.person("Ada Lovelace", "ada@example.test", "")
	if _, err := f.Pool.Exec(ctx, `update roux_identity set status = 'DEACTIVATED' where id = $1`, grace); err != nil {
		t.Fatal(err)
	}
	got, err := users.Members(ctx, f.Pool, []uuid.UUID{grace, ada, uuid.New()})
	if err != nil {
		t.Fatal(err)
	}
	want := []users.Member{{ID: ada, Name: "Ada Lovelace", Active: true}, {ID: grace, Name: "grace Hopper", Active: false}}
	if len(got) != 2 || got[0] != want[0] || got[1] != want[1] {
		t.Fatalf("got %+v, want %+v", got, want)
	}
}

func TestActiveMembersAreEveryoneWhoMayBeAssignedNow(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	grace := f.person("Grace Hopper", "grace@example.test", "")
	lin := f.person("lin Chen", "lin@example.test", "")
	ada := f.person("Ada Lovelace", "ada@example.test", "")
	if _, err := f.Pool.Exec(ctx, `update roux_identity set status = 'DEACTIVATED' where id = $1`, grace); err != nil {
		t.Fatal(err)
	}
	got, err := users.ActiveMembers(ctx, f.Pool)
	if err != nil {
		t.Fatal(err)
	}
	// setup's owner, Olive, is a member too.
	want := []users.Member{{ID: ada, Name: "Ada Lovelace", Active: true}, {ID: lin, Name: "lin Chen", Active: true}, {ID: f.owner, Name: "Olive Owner", Active: true}}
	if len(got) != 3 || got[0] != want[0] || got[1] != want[1] || got[2] != want[2] {
		t.Fatalf("got %+v, want %+v", got, want)
	}
}

func TestActiveMembersWithAPermissionAreThoseWhoMayDoTheWork(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	ada := f.person("Ada Lovelace", "ada@example.test", "plumber")
	bo := f.person("bo Diaz", "bo@example.test", "apprentice")
	lin := f.person("Lin Chen", "lin@example.test", "plumber")
	f.person("Grace Hopper", "grace@example.test", "user")
	if _, err := f.Pool.Exec(ctx, `update roux_identity set status = 'DEACTIVATED' where id = $1`, lin); err != nil {
		t.Fatal(err)
	}
	got, err := users.ActiveMembersWith(ctx, f.Pool, testRoles, "jobs.work")
	if err != nil {
		t.Fatal(err)
	}
	// superadmin holds every permission, so the owner may do the work too.
	want := []users.Member{{ID: ada, Name: "Ada Lovelace", Active: true}, {ID: bo, Name: "bo Diaz", Active: true}, {ID: f.owner, Name: "Olive Owner", Active: true}}
	if !slices.Equal(got, want) {
		t.Fatalf("got %+v, want %+v", got, want)
	}
	if got, err := users.ActiveMembersWith(ctx, f.Pool, testRoles, "jobs.nobody"); err != nil || len(got) != 0 {
		t.Fatalf("a permission nobody holds: %+v %v", got, err)
	}
}

func TestOnlyActiveMembersWithThePermissionPassItsCheck(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	ada := f.person("Ada", "ada@example.test", "plumber")
	lin := f.person("Lin", "lin@example.test", "plumber")
	grace := f.person("Grace", "grace@example.test", "user")
	if err := users.MustBeActiveWith(ctx, f.Pool, testRoles, "plumberId", "jobs.work", []uuid.UUID{ada, lin, ada}); err != nil {
		t.Fatalf("active plumbers, one twice: %v", err)
	}
	if err := users.MustBeActiveWith(ctx, f.Pool, testRoles, "plumberId", "jobs.work", nil); err != nil {
		t.Fatalf("nobody: %v", err)
	}
	if _, err := f.Pool.Exec(ctx, `update roux_identity set status = 'DEACTIVATED' where id = $1`, lin); err != nil {
		t.Fatal(err)
	}
	for name, ids := range map[string][]uuid.UUID{
		"deactivated":            {ada, lin},
		"without the permission": {grace},
		"a stranger":             {uuid.New()},
	} {
		err := users.MustBeActiveWith(ctx, f.Pool, testRoles, "plumberId", "jobs.work", ids)
		var p *problem.Problem
		if !errors.As(err, &p) || p.Status != 400 || len(p.Errors) != 1 ||
			p.Errors[0].Field != "plumberId" || p.Errors[0].Message != users.MustBeActiveMembersWith {
			t.Errorf("%s: %v", name, err)
		}
	}
}

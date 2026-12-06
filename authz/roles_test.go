package authz

import (
	"slices"
	"testing"
)

func roles() Roles {
	return NewRoles([]Role{
		{ID: SuperAdmin, Name: "Owner", Permissions: []string{"jobs.read", "jobs.work", "users.read"}, Start: "/"},
		{ID: "plumber", Name: "Plumber", Permissions: []string{"jobs.work", "users.read"}, Start: "/today"},
		{ID: "user", Name: "Team member", Permissions: []string{"users.read"}, Start: "/"},
	})
}

func TestHoldingListsRolesInFileOrder(t *testing.T) {
	if got := roles().Holding("jobs.work"); !slices.Equal(got, []string{SuperAdmin, "plumber"}) {
		t.Fatalf("Holding(jobs.work) = %v", got)
	}
	if got := roles().Holding("users.read"); !slices.Equal(got, []string{SuperAdmin, "plumber", "user"}) {
		t.Fatalf("Holding(users.read) = %v", got)
	}
}

func TestUnknownRoleHasNoPermissionsAndItsIdAsName(t *testing.T) {
	r := roles()
	if got := r.Permissions("nobody"); got != nil {
		t.Fatalf("Permissions(nobody) = %v", got)
	}
	if got := r.Name("nobody"); got != "nobody" {
		t.Fatalf("Name(nobody) = %q", got)
	}
	if got := r.Name("plumber"); got != "Plumber" {
		t.Fatalf("Name(plumber) = %q", got)
	}
	if _, ok := r.Find("nobody"); ok {
		t.Fatal("found nobody")
	}
	if all := r.All(); len(all) != 3 || all[1].ID != "plumber" {
		t.Fatalf("All() = %v", all)
	}
}

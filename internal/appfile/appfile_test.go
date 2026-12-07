package appfile

import (
	"slices"
	"strings"
	"testing"

	"github.com/jwcarman/roux/authz"
)

var declared = []string{"customers.read", "jobs.read", "jobs.work", "theme.manage", "users.read", "users.superadmins"}

var routes = []string{"/", "/dashboard", "/jobs", "/jobs/$jobId", "/today", "/users"}

// plumbing is a valid app.json: manager includes plumber and user, plumber includes user.
const plumbing = `{
  "name": "Northside Plumbing",
  "roles": [
    { "id": "superadmin", "name": "Owner", "start": "/dashboard" },
    { "id": "manager", "name": "Office manager", "includes": ["plumber", "user"], "grants": ["customers.read", "jobs.read"], "start": "/dashboard" },
    { "id": "plumber", "name": "Plumber", "includes": ["user"], "grants": ["jobs.work"], "start": "/today" },
    { "id": "user", "name": "Team member", "grants": ["users.read"], "start": "/" }
  ],
  "nav": [
    { "label": "Home", "to": "/", "icon": "house", "description": "A welcome page." },
    { "label": "Dashboard", "to": "/dashboard", "icon": "layout-dashboard", "permission": "customers.read", "description": "At a glance." },
    { "label": "Today", "to": "/today", "icon": "sun", "permission": "jobs.work", "description": "Your jobs today." },
    { "label": "Jobs", "to": "/jobs", "icon": "wrench", "permission": "jobs.read", "description": "The work." },
    { "label": "Users", "to": "/users", "icon": "users", "permission": "users.read", "description": "The team." }
  ]
}`

func parse(t *testing.T, doc string) File {
	t.Helper()
	f, findings := Parse([]byte(doc))
	if len(findings) > 0 {
		t.Fatalf("Parse: %v", findings)
	}
	return f
}

func TestFlattenIncludesTransitivelyWithoutDuplicates(t *testing.T) {
	f := parse(t, plumbing)
	if findings := Check(f, declared, routes); len(findings) > 0 {
		t.Fatalf("Check: %v", findings)
	}
	roles := authz.NewRoles(Flatten(f, declared))
	want := []string{"customers.read", "jobs.read", "jobs.work", "users.read"}
	if got := roles.Permissions("manager"); !slices.Equal(got, want) {
		t.Fatalf("manager = %v, want %v", got, want)
	}
	if got := roles.Permissions("plumber"); !slices.Equal(got, []string{"jobs.work", "users.read"}) {
		t.Fatalf("plumber = %v", got)
	}
	if r, _ := roles.Find("plumber"); r.Name != "Plumber" || r.Start != "/today" {
		t.Fatalf("plumber = %+v", r)
	}
}

func TestSuperAdminHoldsEveryDeclaredPermission(t *testing.T) {
	f := parse(t, plumbing)
	roles := authz.NewRoles(Flatten(f, declared))
	if got := roles.Permissions(authz.SuperAdmin); !slices.Equal(got, declared) {
		t.Fatalf("superadmin = %v, want %v (theme.manage too, which no role grants)", got, declared)
	}
	if roles.All()[0].ID != authz.SuperAdmin {
		t.Fatal("roles lost the file's order")
	}
}

// edit replaces old with new in the plumbing document, failing if old is not there.
func edit(t *testing.T, pairs ...string) string {
	t.Helper()
	doc := plumbing
	for i := 0; i < len(pairs); i += 2 {
		if !strings.Contains(doc, pairs[i]) {
			t.Fatalf("edit: %q not in the document", pairs[i])
		}
		doc = strings.Replace(doc, pairs[i], pairs[i+1], 1)
	}
	return doc
}

func TestRefusals(t *testing.T) {
	cases := []struct {
		name, code, path, says string
		doc                    func(t *testing.T) string
	}{
		{"unknown key", "unknownKey", "", "name, roles, nav",
			func(t *testing.T) string {
				return edit(t, `"name": "Northside Plumbing",`, `"name": "Northside Plumbing", "colour": 1,`)
			}},
		{"unknown role key", "unknownKey", "roles[3]", "id, name, includes, grants, start",
			func(t *testing.T) string { return edit(t, `"grants": ["users.read"]`, `"grant": ["users.read"]`) }},
		{"unknown nav key", "unknownKey", "nav[0]", "label, to, icon, permission, description",
			func(t *testing.T) string { return edit(t, `"icon": "house"`, `"icon": "house", "start": true`) }},
		{"superadmin missing", "superadminMissing", "roles", `"superadmin"`,
			func(t *testing.T) string {
				return edit(t, `{ "id": "superadmin", "name": "Owner", "start": "/dashboard" },`, ``)
			}},
		{"superadmin grants", "superadminGrants", "roles[0]", "every permission",
			func(t *testing.T) string {
				return edit(t, `"name": "Owner",`, `"name": "Owner", "grants": ["jobs.read"],`)
			}},
		{"superadmin included", "superadminIncluded", "roles[2].includes[1]", "holds every",
			func(t *testing.T) string {
				return edit(t, `"includes": ["user"]`, `"includes": ["user", "superadmin"]`)
			}},
		{"duplicate role", "duplicateRole", "roles[3].id", `"plumber"`,
			func(t *testing.T) string {
				return edit(t, `{ "id": "user", "name": "Team member"`, `{ "id": "plumber", "name": "Team member"`)
			}},
		{"bad role id", "badRoleId", "roles[3].id", "lowercase letters, digits and hyphens",
			func(t *testing.T) string {
				return edit(t, `{ "id": "user",`, `{ "id": "Team Member",`, `["plumber", "user"]`, `["plumber", "Team Member"]`, `"includes": ["user"]`, `"includes": ["Team Member"]`)
			}},
		{"unknown permission", "unknownPermission", "roles[2].grants[0]", "jobs.read, jobs.work",
			func(t *testing.T) string { return edit(t, `"grants": ["jobs.work"]`, `"grants": ["jobs.wrk"]`) }},
		{"unknown include", "unknownInclude", "roles[2].includes[0]", "manager, plumber, user",
			func(t *testing.T) string { return edit(t, `"includes": ["user"]`, `"includes": ["usr"]`) }},
		{"include cycle", "includeCycle", "roles[2].includes", "plumber → user → plumber",
			func(t *testing.T) string {
				return edit(t, `"grants": ["users.read"]`, `"includes": ["plumber"], "grants": ["users.read"]`)
			}},
		{"superadmin-only permission granted", "superadminOnly", "roles[3].grants[1]", "users.superadmins",
			func(t *testing.T) string {
				return edit(t, `"grants": ["users.read"]`, `"grants": ["users.read", "users.superadmins"]`)
			}},
		{"no app name", "badAppName", "name", "1 to 60 characters",
			func(t *testing.T) string { return edit(t, `"name": "Northside Plumbing",`, `"name": "  ",`) }},
		{"app name too long", "badAppName", "name", "1 to 60 characters",
			func(t *testing.T) string {
				return edit(t, `"name": "Northside Plumbing",`, `"name": "`+strings.Repeat("N", 61)+`",`)
			}},
		{"empty role", "emptyRole", "roles[3]", "grants",
			func(t *testing.T) string { return edit(t, `"grants": ["users.read"], `, ``) }},
		{"missing start", "missingStart", "roles[3].start", "start",
			func(t *testing.T) string {
				return edit(t, `"grants": ["users.read"], "start": "/"`, `"grants": ["users.read"]`)
			}},
		{"start not in the sidebar", "badStart", "roles[3].start", "sidebar",
			func(t *testing.T) string {
				return edit(t, `"grants": ["users.read"], "start": "/"`, `"grants": ["users.read"], "start": "/elsewhere"`)
			}},
		{"start the role cannot see", "badStart", "roles[2].start", `"jobs.read"`,
			func(t *testing.T) string { return edit(t, `"start": "/today"`, `"start": "/jobs"`) }},
		{"nav to unknown route", "navUnknownRoute", "nav[3].to", "/dashboard, /jobs",
			func(t *testing.T) string { return edit(t, `"to": "/jobs"`, `"to": "/jbos"`) }},
		{"nav to a page the route tree does not list yet", "navUnknownRoute", "nav[3].to", "npm run build",
			func(t *testing.T) string { return edit(t, `"to": "/jobs"`, `"to": "/jbos"`) }},
		{"nav to a record page", "navRecordPage", "nav[3].to", "record",
			func(t *testing.T) string { return edit(t, `"to": "/jobs"`, `"to": "/jobs/$jobId"`) }},
		{"nav unknown permission", "navUnknownPermission", "nav[3].permission", "jobs.read, jobs.work",
			func(t *testing.T) string { return edit(t, `"permission": "jobs.read"`, `"permission": "jobs.rd"`) }},
		{"nav duplicate label", "navDuplicate", "nav[3].label", `"Today"`,
			func(t *testing.T) string { return edit(t, `"label": "Jobs"`, `"label": "Today"`) }},
		{"nav duplicate to", "navDuplicate", "nav[3].to", `"/today"`,
			func(t *testing.T) string { return edit(t, `"to": "/jobs"`, `"to": "/today"`) }},
		{"nav bad icon", "navBadIcon", "nav[3].icon", "Lucide",
			func(t *testing.T) string { return edit(t, `"icon": "wrench"`, `"icon": "LuWrench"`) }},
		{"nav no description", "navNoDescription", "nav[3].description", "one sentence",
			func(t *testing.T) string { return edit(t, `"description": "The work."`, `"description": ""`) }},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			f, findings := Parse([]byte(c.doc(t)))
			if len(findings) == 0 {
				findings = Check(f, declared, routes)
			}
			i := slices.IndexFunc(findings, func(f Finding) bool { return f.Code == c.code })
			if i < 0 {
				t.Fatalf("no %s finding in %v", c.code, findings)
			}
			if findings[i].File != "app.json" || findings[i].Field != c.path {
				t.Errorf("at %s %q, want app.json %q", findings[i].File, findings[i].Field, c.path)
			}
			if !strings.Contains(findings[i].Message, c.says) {
				t.Errorf("message %q does not say %q", findings[i].Message, c.says)
			}
		})
	}
}

func TestStartReachedThroughIncludesPasses(t *testing.T) {
	// manager holds users.read only through user, and starts on Users.
	f := parse(t, edit(t, `"jobs.read"], "start": "/dashboard"`, `"jobs.read"], "start": "/users"`))
	if findings := Check(f, declared, routes); len(findings) > 0 {
		t.Fatalf("Check: %v", findings)
	}
}

func TestRouteChecksSkippedWithoutRoutes(t *testing.T) {
	f := parse(t, edit(t, `"to": "/jobs"`, `"to": "/jbos"`, `"start": "/today"`, `"start": "/today"`))
	for _, finding := range Check(f, declared, nil) {
		if finding.Code == "navUnknownRoute" {
			t.Fatalf("route checked without routes: %v", finding)
		}
	}
}

func TestResolveErrorListsEveryFinding(t *testing.T) {
	doc := edit(t, `"grants": ["jobs.work"]`, `"grants": ["jobs.wrk"]`, `"includes": ["user"]`, `"includes": ["usr"]`)
	_, _, err := Resolve([]byte(doc), declared)
	if err == nil {
		t.Fatal("Resolve accepted a bad app.json")
	}
	for _, want := range []string{"roles[2].grants[0]: ", "roles[2].includes[0]: ", "app.gen.go is stale: run go tool roux generate"} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("error %q does not name %q", err, want)
		}
	}
	f, roles, err := Resolve([]byte(plumbing), declared)
	if err != nil || f.Name != "Northside Plumbing" || len(roles.All()) != 4 {
		t.Fatalf("Resolve(plumbing) = %v, %v, %v", f.Name, roles.All(), err)
	}
}

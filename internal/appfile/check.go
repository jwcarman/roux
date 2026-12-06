package appfile

import (
	"fmt"
	"regexp"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/jwcarman/roux/authz"
)

// superAdminOnly is the permission no role may be granted: whoever holds it can make themselves a
// superadmin, so granting it to a role would hand that role every permission.
const superAdminOnly = "users.superadmins"

var (
	roleID   = regexp.MustCompile(`^[a-z][a-z0-9-]*$`)
	iconName = regexp.MustCompile(`^[a-z0-9]+(-[a-z0-9]+)*$`)
)

// Check is every rule app.json must keep, given the permissions the app declares (roux's and its
// contracts') and its routes (FileRoutesByTo). routes == nil skips the checks that need them.
func Check(f File, permissions, routes []string) []Finding {
	c := checker{f: f, permissions: permissions, routes: routes, byID: map[string]RoleDecl{}}
	if n := utf8.RuneCountInString(strings.TrimSpace(f.Name)); n < 1 || n > 60 {
		c.add("bad-app-name", "name", "the app's name must be 1 to 60 characters: name it what people see (\"Northside Plumbing\")")
	}
	c.roles()
	c.nav()
	c.starts()
	return c.findings
}

type checker struct {
	f                   File
	permissions, routes []string
	byID                map[string]RoleDecl
	findings            []Finding
}

func (c *checker) add(code, path, format string, args ...any) {
	c.findings = append(c.findings, Finding{code, path, fmt.Sprintf(format, args...)})
}

func (c *checker) roles() {
	hasSuper := false
	for i, r := range c.f.Roles {
		at := fmt.Sprintf("roles[%d]", i)
		c.identity(at, r)
		if r.ID == authz.SuperAdmin {
			hasSuper = true
			if len(r.Grants) > 0 || len(r.Includes) > 0 {
				c.add("superadmin-grants", at, "superadmin holds every permission the app declares: remove its grants and includes")
			}
			continue
		}
		c.grants(at, r)
	}
	if !hasSuper {
		c.add("superadmin-missing", "roles", `there is no "superadmin" role: declare { "id": "superadmin", "name": "Owner", "start": "/" }, with the name and start you want`)
	}
	c.includes()
	c.cycles()
}

// identity checks a role's id, name and start, and records it by id.
func (c *checker) identity(at string, r RoleDecl) {
	switch {
	case !roleID.MatchString(r.ID):
		c.add("bad-role-id", at+".id", "%q is not a role id: use lowercase letters, digits and hyphens, starting with a letter (office-manager)", r.ID)
	case c.byID[r.ID].ID != "":
		c.add("duplicate-role", at+".id", "%q is declared twice: give each role its own id", r.ID)
	default:
		c.byID[r.ID] = r
	}
	if strings.TrimSpace(r.Name) == "" {
		c.add("missing-name", at+".name", "%s has no name: give it the name people read (\"Office manager\")", r.ID)
	}
	if r.Start == "" {
		c.add("missing-start", at+".start", "%s has no start: name the sidebar entry its holders open on after signing in", r.ID)
	}
}

// grants checks what a role other than superadmin holds: something, and only declared permissions
// superadmin need not keep to itself.
func (c *checker) grants(at string, r RoleDecl) {
	if len(r.Grants) == 0 && len(r.Includes) == 0 {
		c.add("empty-role", at, "%s holds nothing: give it grants, or includes naming roles it holds everything of", r.ID)
	}
	for j, p := range r.Grants {
		path := fmt.Sprintf("%s.grants[%d]", at, j)
		switch {
		case p == superAdminOnly:
			c.add("superadmin-only", path,
				"%s makes superadmins, who hold every permission, so only superadmin holds it: remove it from %s's grants", p, r.ID)
		case !slices.Contains(c.permissions, p):
			c.add("unknown-permission", path,
				"%q is not a declared permission: grant one of %s", p, strings.Join(c.permissions, ", "))
		}
	}
}

// includes checks every role's includes name a declared role other than superadmin.
func (c *checker) includes() {
	others := c.otherIDs()
	for i, r := range c.f.Roles {
		for j, inc := range r.Includes {
			at := fmt.Sprintf("roles[%d].includes[%d]", i, j)
			switch {
			case inc == authz.SuperAdmin:
				c.add("superadmin-included", at, "superadmin holds every permission; no role may include it")
			case c.byID[inc].ID == "":
				c.add("unknown-include", at, "%q is not a role: include one of %s", inc, strings.Join(others, ", "))
			}
		}
	}
}

// otherIDs is the declared ids but superadmin, sorted.
func (c *checker) otherIDs() []string {
	var ids []string
	for id := range c.byID {
		if id != authz.SuperAdmin {
			ids = append(ids, id)
		}
	}
	slices.Sort(ids)
	return ids
}

// cycles reports each includes cycle once, at the first role of it in the file.
func (c *checker) cycles() {
	reported := map[string]bool{}
	for i, r := range c.f.Roles {
		if path := c.cycleFrom(r.ID, []string{r.ID}); path != nil {
			members := slices.Clone(path[:len(path)-1])
			slices.Sort(members)
			key := strings.Join(members, ",")
			if !reported[key] {
				reported[key] = true
				c.add("include-cycle", fmt.Sprintf("roles[%d].includes", i),
					"the includes go round: %s; a role cannot hold itself, so take one of them out", strings.Join(path, " → "))
			}
		}
	}
}

// cycleFrom is the path from start back to start through includes, or nil.
func (c *checker) cycleFrom(start string, path []string) []string {
	for _, inc := range c.byID[path[len(path)-1]].Includes {
		if inc == start {
			return append(slices.Clone(path), inc)
		}
		if slices.Contains(path, inc) {
			continue
		}
		if found := c.cycleFrom(start, append(path, inc)); found != nil {
			return found
		}
	}
	return nil
}

func (c *checker) nav() {
	labels, tos := map[string]bool{}, map[string]bool{}
	for i, e := range c.f.Nav {
		at := fmt.Sprintf("nav[%d]", i)
		if strings.TrimSpace(e.Label) == "" {
			c.add("nav-no-label", at+".label", "the entry has no label: give it the text the sidebar shows")
		} else if labels[e.Label] {
			c.add("nav-duplicate", at+".label", "%q labels two entries: give each its own", e.Label)
		}
		labels[e.Label] = true
		switch {
		case tos[e.To]:
			c.add("nav-duplicate", at+".to", "%q is the place of two entries: keep one", e.To)
		case strings.Contains(e.To, "$"):
			c.add("nav-record-page", at+".to", "%q is a record page (it has a path parameter): the sidebar lists pages, such as the list the record is in", e.To)
		case c.routes != nil && !slices.Contains(c.routes, e.To):
			c.add("nav-unknown-route", at+".to", "%q is not a page of the app: use one of %s, or make the page first (go tool roux new surface), then cd frontend && npm run build, so TanStack Router lists it in routeTree.gen.ts", e.To, strings.Join(c.pages(), ", "))
		}
		tos[e.To] = true
		if !iconName.MatchString(e.Icon) {
			c.add("nav-bad-icon", at+".icon", "%q is not a Lucide icon name: use Lucide's own name, lowercase with hyphens (layout-dashboard, wrench)", e.Icon)
		}
		if e.Permission != "" && !slices.Contains(c.permissions, e.Permission) {
			c.add("nav-unknown-permission", at+".permission", "%q is not a declared permission: use one of %s, or leave it out for a page everyone signed in may open", e.Permission, strings.Join(c.permissions, ", "))
		}
		if strings.TrimSpace(e.Description) == "" {
			c.add("nav-no-description", at+".description", "the %s entry has no description: say what the page is for, in one sentence", e.Label)
		}
	}
}

// pages is the routes a sidebar entry may name: no path parameter.
func (c *checker) pages() []string {
	var out []string
	for _, r := range c.routes {
		if !strings.Contains(r, "$") {
			out = append(out, r)
		}
	}
	return out
}

func (c *checker) starts() {
	for i, r := range c.f.Roles {
		if r.Start == "" {
			continue
		}
		at := fmt.Sprintf("roles[%d].start", i)
		j := slices.IndexFunc(c.f.Nav, func(e NavEntry) bool { return e.To == r.Start })
		if j < 0 {
			c.add("bad-start", at, "%q is not in the sidebar: a role starts on a sidebar entry it may see", r.Start)
			continue
		}
		need := c.f.Nav[j].Permission
		if need == "" || r.ID == authz.SuperAdmin {
			continue
		}
		if !slices.Contains(holds(c.byID, r.ID), need) {
			c.add("bad-start", at, "%s cannot see %s (%q needs %q): start it on an entry it may see, or grant it %q",
				r.ID, c.f.Nav[j].Label, r.Start, need, need)
		}
	}
}

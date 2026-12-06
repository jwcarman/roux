package appfile

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"

	"github.com/jwcarman/roux/authz"
)

// Loaded is an app's app.json, read from its module root and checked: what roux generate and roux
// check work from.
type Loaded struct {
	File        File
	Findings    []Finding
	Permissions []string     // every permission the app declares: roux's, then its contracts'
	Routes      []string     // the route tree's paths (FileRoutesByTo); nil without one
	Roles       []authz.Role // flattened, in the file's order
}

// Load reads root/app.json and checks it against the permissions and the front end's route tree
// (frontend/src/routeTree.gen.ts; without one, the routes are not checked). Only a file it cannot
// read is an error; what is wrong in it is Findings.
func Load(root string, permissions []string) (Loaded, error) {
	data, err := os.ReadFile(filepath.Join(root, "app.json"))
	if errors.Is(err, os.ErrNotExist) {
		return Loaded{}, fmt.Errorf("no app.json at the module root (%s): every roux app declares its roles and sidebar there", root)
	}
	if err != nil {
		return Loaded{}, err
	}
	l := Loaded{Permissions: permissions}
	if tree, err := os.ReadFile(filepath.Join(root, "frontend", "src", "routeTree.gen.ts")); err == nil {
		if l.Routes, err = Routes(tree); err != nil {
			return Loaded{}, err
		}
	} else if !errors.Is(err, os.ErrNotExist) {
		return Loaded{}, err
	}
	l.File, l.Findings = Parse(data)
	if len(l.Findings) == 0 {
		l.Findings = Check(l.File, permissions, l.Routes)
	}
	l.Roles = Flatten(l.File, permissions)
	return l, nil
}

var (
	byTo     = regexp.MustCompile(`(?s)export interface FileRoutesByTo \{(.*?)\n\}`)
	routeKey = regexp.MustCompile(`(?m)^\s*'([^']*)':`)
)

// Routes is the paths of TanStack Router's route tree (routeTree.gen.ts): the keys of
// FileRoutesByTo, which are what a link's to takes ("/users", not "/users/").
func Routes(tree []byte) ([]string, error) {
	m := byTo.FindSubmatch(tree)
	if m == nil {
		return nil, errors.New("frontend/src/routeTree.gen.ts has no FileRoutesByTo: build the front end (npm run build) so TanStack Router writes it")
	}
	var routes []string
	for _, k := range routeKey.FindAllSubmatch(m[1], -1) {
		routes = append(routes, string(k[1]))
	}
	return routes, nil
}

// Report is what roux check --json answers (version 1): what is wrong, and the facts Fabio reads
// instead of copying.
type Report struct {
	Version     int                `json:"version"`
	Findings    []Finding          `json:"findings"`
	Roles       []ReportRole       `json:"roles"`
	Permissions []ReportPermission `json:"permissions"`
	Pages       []ReportPage       `json:"pages"`
	Sidebar     []NavEntry         `json:"sidebar"`
}

// ReportRole is a role with everything it holds.
type ReportRole struct {
	ID          string   `json:"id"`
	Name        string   `json:"name"`
	Start       string   `json:"start"`
	Permissions []string `json:"permissions"`
}

// ReportPermission is a permission and the roles holding it, in the file's order.
type ReportPermission struct {
	Name  string   `json:"name"`
	Roles []string `json:"roles"`
}

// ReportPage is one page of the app: a record page has a path parameter.
type ReportPage struct {
	Path       string `json:"path"`
	Record     bool   `json:"record"`
	InSidebar  bool   `json:"inSidebar"`
	Permission string `json:"permission,omitempty"`
}

// Report is the loaded app as roux check reports it.
func (l Loaded) Report() Report {
	r := Report{Version: 1, Findings: nonNil(l.Findings), Roles: []ReportRole{}, Permissions: []ReportPermission{},
		Pages: []ReportPage{}, Sidebar: nonNil(l.File.Nav)}
	roles := authz.NewRoles(l.Roles)
	for _, role := range l.Roles {
		r.Roles = append(r.Roles, ReportRole{ID: role.ID, Name: role.Name, Start: role.Start, Permissions: nonNil(role.Permissions)})
	}
	for _, p := range l.Permissions {
		r.Permissions = append(r.Permissions, ReportPermission{Name: p, Roles: nonNil(roles.Holding(p))})
	}
	routes := slices.Sorted(slices.Values(l.Routes))
	for _, path := range routes {
		page := ReportPage{Path: path, Record: strings.Contains(path, "$")}
		if i := slices.IndexFunc(l.File.Nav, func(e NavEntry) bool { return e.To == path }); i >= 0 {
			page.InSidebar, page.Permission = true, l.File.Nav[i].Permission
		}
		r.Pages = append(r.Pages, page)
	}
	return r
}

func nonNil[T any](s []T) []T {
	if s == nil {
		return []T{}
	}
	return s
}

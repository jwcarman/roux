// Package appfile reads and checks app.json, the app's roles, their grants, their start pages and
// its sidebar. It is the one place those rules live: roux check, roux generate, the server's
// startup and rouxtest all call it.
package appfile

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"

	"github.com/jwcarman/roux/authz"
)

// File is app.json as written.
type File struct {
	Name  string     `json:"name"`
	Roles []RoleDecl `json:"roles"`
	Nav   []NavEntry `json:"nav"`
}

// RoleDecl is one role as app.json declares it.
type RoleDecl struct {
	ID       string   `json:"id"`
	Name     string   `json:"name"`
	Includes []string `json:"includes,omitempty"`
	Grants   []string `json:"grants,omitempty"`
	Start    string   `json:"start"`
}

// NavEntry is one sidebar entry. Icon is Lucide's own name for the icon ("layout-dashboard").
type NavEntry struct {
	Label       string `json:"label"`
	To          string `json:"to"`
	Icon        string `json:"icon"`
	Permission  string `json:"permission,omitempty"`
	Description string `json:"description"`
}

// Finding is one thing wrong with the app, as roux check reports it: File is the file it is in
// (app.json, or a surface under frontend/), Code is stable and names the kind of problem (a tool
// counts them), Message says what is wrong and what to do. Where in the file: Field for app.json
// (roles[2].includes[0]); Component, Prop and the bound data Path for a surface.
type Finding struct {
	File      string `json:"file"`
	Code      string `json:"code"`
	Field     string `json:"field,omitempty"`
	Component string `json:"component,omitempty"`
	Prop      string `json:"prop,omitempty"`
	Path      string `json:"path,omitempty"`
	Message   string `json:"message"`
}

// appJSON is the file an app.json finding is in.
const appJSON = "app.json"

// appFinding is a finding in app.json at field.
func appFinding(code, field, message string) Finding {
	return Finding{File: appJSON, Code: code, Field: field, Message: message}
}

// badJSON is the finding for an app.json that is not the shape of one.
const badJSON = "badJson"

// String is the finding for a person: where it is, then the message. An app.json finding is at
// its field; a surface's names its component and prop.
func (f Finding) String() string {
	where := f.File
	switch {
	case f.Field != "":
		where = f.Field
	case f.Component != "" && f.Prop != "":
		where += ": " + f.Component + "'s " + f.Prop
	case f.Component != "":
		where += ": " + f.Component
	}
	return where + ": " + f.Message
}

var (
	fileKeys = []string{"name", "roles", "nav"}
	roleKeys = []string{"id", "name", "includes", "grants", "start"}
	navKeys  = []string{"label", "to", "icon", "permission", "description"}
)

// Parse reads app.json strictly: a key it does not know is a finding naming the keys there are.
func Parse(data []byte) (File, []Finding) {
	var top map[string]json.RawMessage
	if err := json.Unmarshal(data, &top); err != nil {
		return File{}, []Finding{appFinding(badJSON, "", "app.json is not a JSON object: "+err.Error())}
	}
	findings := unknownKeys("", top, fileKeys)
	var raw struct {
		Roles []map[string]json.RawMessage `json:"roles"`
		Nav   []map[string]json.RawMessage `json:"nav"`
	}
	if err := json.Unmarshal(data, &raw); err != nil {
		return File{}, append(findings, appFinding(badJSON, "", "roles and nav must be arrays of objects: "+err.Error()))
	}
	for i, r := range raw.Roles {
		findings = append(findings, unknownKeys(fmt.Sprintf("roles[%d]", i), r, roleKeys)...)
	}
	for i, n := range raw.Nav {
		findings = append(findings, unknownKeys(fmt.Sprintf("nav[%d]", i), n, navKeys)...)
	}
	var f File
	if err := json.Unmarshal(data, &f); err != nil {
		var typeErr *json.UnmarshalTypeError
		if errors.As(err, &typeErr) {
			return File{}, append(findings, appFinding(badJSON, typeErr.Field, fmt.Sprintf("must be a %s", typeErr.Type)))
		}
		return File{}, append(findings, appFinding(badJSON, "", err.Error()))
	}
	return f, findings
}

func unknownKeys(path string, object map[string]json.RawMessage, allowed []string) []Finding {
	var unknown []string
	for key := range object {
		if !slices.Contains(allowed, key) {
			unknown = append(unknown, key)
		}
	}
	slices.Sort(unknown)
	var findings []Finding
	for _, key := range unknown {
		findings = append(findings, appFinding("unknownKey", path,
			fmt.Sprintf("%q is not a key here: the keys are %s", key, strings.Join(allowed, ", "))))
	}
	return findings
}

// Flatten is the roles with their includes followed, in the file's order: superadmin holds every
// declared permission. Call it only on a file Check found nothing wrong with.
func Flatten(f File, permissions []string) []authz.Role {
	byID := map[string]RoleDecl{}
	for _, r := range f.Roles {
		byID[r.ID] = r
	}
	roles := make([]authz.Role, 0, len(f.Roles))
	for _, r := range f.Roles {
		held := slices.Clone(permissions)
		if r.ID != authz.SuperAdmin {
			held = holds(byID, r.ID)
		}
		slices.Sort(held)
		roles = append(roles, authz.Role{ID: r.ID, Name: r.Name, Permissions: slices.Compact(held), Start: r.Start})
	}
	return roles
}

// holds is what the role grants and everything its includes hold; a cycle or an unknown role
// adds nothing more (Check reports them).
func holds(byID map[string]RoleDecl, id string) []string {
	seen := map[string]bool{}
	var out []string
	var visit func(string)
	visit = func(id string) {
		r, ok := byID[id]
		if !ok || seen[id] {
			return
		}
		seen[id] = true
		out = append(out, r.Grants...)
		for _, inc := range r.Includes {
			visit(inc)
		}
	}
	visit(id)
	slices.Sort(out)
	return slices.Compact(out)
}

// Resolve is Parse, Check without the routes (the server has no route tree), and Flatten: what the
// server and rouxtest run. The error lists every finding, one a line.
func Resolve(data []byte, permissions []string) (File, authz.Roles, error) {
	f, findings := Parse(data)
	if len(findings) == 0 {
		findings = Check(f, permissions, nil)
	}
	if len(findings) > 0 {
		var b bytes.Buffer
		b.WriteString("app.json is wrong (go tool roux check says the same):")
		for _, finding := range findings {
			b.WriteString("\n  " + finding.String())
		}
		b.WriteString("\nIf go tool roux check passes, app.gen.go is stale: run go tool roux generate.")
		return File{}, authz.Roles{}, errors.New(b.String())
	}
	return f, authz.NewRoles(Flatten(f, permissions)), nil
}

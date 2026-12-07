package main

import (
	"encoding/json"
	"fmt"
	"io"
	"path/filepath"
	"slices"
	"strings"

	rouxapp "github.com/jwcarman/roux/app"
	"github.com/jwcarman/roux/internal/appfile"
	"github.com/jwcarman/roux/internal/contract"
)

// requiredField is one field a requirement must supply: its path within it (* a list's items),
// the kinds the surfaces read, and whether every surface gets along without it.
type requiredField struct {
	Path     string   `json:"path"`
	Types    []string `json:"types"`
	Optional bool     `json:"optional,omitempty"`
}

// requirement is what the surfaces require of one query, lookup, query's args or command; roux
// requires adds what the contracts declare for it and which of its fields they lack.
type requirement struct {
	Kind   string          `json:"kind"`
	Name   string          `json:"name"`
	Files  []string        `json:"files"`
	Fields []requiredField `json:"fields"`
	// Sorts are a query's: each sort its tables' columns name.
	Sorts    []string              `json:"sorts,omitempty"`
	Declared *contract.Declaration `json:"declared"`
	Missing  []string              `json:"missing"`
	// MissingSorts are the sorts the declared query lacks.
	MissingSorts []string `json:"missingSorts,omitempty"`
	// UntakenParams are a query's or lookup's: each route param of a page that reads it which
	// none of its args reads there. On a record's page that is usually a list of every record's rows.
	UntakenParams []string `json:"untakenParams,omitempty"`
}

// surfaceParams is a surface that declares route params, and the routes that render it (none
// for a surface drawn before its route).
type surfaceParams struct {
	File   string   `json:"file"`
	Params []string `json:"params"`
	Routes []string `json:"routes"`
}

// surfaceRequires is the front end's roux-surface-types --requires report.
type surfaceRequires struct {
	Findings []appfile.Finding `json:"findings"`
	Requires []requirement     `json:"requires"`
	Surfaces []surfaceParams   `json:"surfaces,omitempty"`
}

// SurfaceRequirer reads every surface in the front end at frontend (each file named from the
// module root): its own problems, and what the surfaces require of the contracts.
type SurfaceRequirer func(frontend string) (surfaceRequires, error)

// requireSurfaces runs the front end's roux-surface-types --requires.
func requireSurfaces(frontend string) (surfaceRequires, error) {
	var report surfaceRequires
	if f := frontendReport(frontend, "--requires", &report); f != nil {
		return surfaceRequires{Findings: []appfile.Finding{*f}}, nil
	}
	report.Findings = inFrontend(report.Findings)
	inModule(&report)
	return report, nil
}

// inModule names each requirement's and surface's file from the module root, as findings are.
func inModule(report *surfaceRequires) {
	for i := range report.Requires {
		for j, file := range report.Requires[i].Files {
			report.Requires[i].Files[j] = filepath.ToSlash(filepath.Join("frontend", file))
		}
	}
	for i := range report.Surfaces {
		report.Surfaces[i].File = filepath.ToSlash(filepath.Join("frontend", report.Surfaces[i].File))
	}
}

// requiresReport is roux requires --json: version 1.
type requiresReport struct {
	Version  int               `json:"version"`
	Findings []appfile.Finding `json:"findings"`
	Requires []requirement     `json:"requires"`
	// Surfaces are those that declare route params, with the routes that render them.
	Surfaces []surfaceParams `json:"surfaces"`
	App      requiresApp     `json:"app"`
}

// requiresApp is what the architect names permissions from: app.json's roles as it writes them,
// and every permission declared, with its contract file (none for roux's own).
type requiresApp struct {
	Roles       []requiresRole       `json:"roles"`
	Permissions []requiresPermission `json:"permissions"`
}

type requiresRole struct {
	ID       string   `json:"id"`
	Name     string   `json:"name"`
	Includes []string `json:"includes,omitempty"`
	Grants   []string `json:"grants"`
}

type requiresPermission struct {
	Name string `json:"name"`
	File string `json:"file,omitempty"`
}

// requires is roux requires [--json]: 1 when a surface is wrong on its own terms, or (the surfaces
// right) the contracts don't load, or the app cannot be read; else 0 with what the surfaces require
// of the contracts.
func requires(asJSON bool, dir string, stdout, stderr io.Writer, require SurfaceRequirer) int {
	report, err := readRequires(dir, require)
	if err != nil {
		_, _ = fmt.Fprintln(stderr, err)
		return 1
	}
	if asJSON {
		out, err := json.MarshalIndent(report, "", "  ")
		if err != nil {
			_, _ = fmt.Fprintln(stderr, err)
			return 1
		}
		_, _ = fmt.Fprintln(stdout, string(out))
	} else {
		writeRequires(stdout, report)
	}
	if len(report.Findings) > 0 {
		return 1
	}
	return 0
}

func readRequires(dir string, require SurfaceRequirer) (requiresReport, error) {
	root, err := contract.ModuleRoot(dir)
	if err != nil {
		return requiresReport{}, err
	}
	// The surfaces are checked without the contracts: their own problems come first, whatever the
	// contracts' state.
	surfaces, err := require(filepath.Join(root, "frontend"))
	if err != nil {
		return requiresReport{}, err
	}
	set, problems, err := loadContracts(root)
	if err != nil {
		return requiresReport{}, err
	}
	empty := requiresReport{Version: 1, Requires: []requirement{}, Surfaces: []surfaceParams{},
		App: requiresApp{Roles: []requiresRole{}, Permissions: []requiresPermission{}}}
	if len(surfaces.Findings) > 0 {
		empty.Findings = surfaces.Findings
		return empty, nil
	}
	if len(problems) > 0 {
		// Without the contracts nothing is known to be declared: listing requirements would say all is to do.
		empty.Findings = contractFindings(problems)
		return empty, nil
	}
	l, err := appfile.Load(root, contract.DeclaredPermissions(set))
	if err != nil {
		return requiresReport{}, err
	}
	report := requiresReport{Version: 1, Findings: []appfile.Finding{}, Requires: surfaces.Requires,
		Surfaces: surfaces.Surfaces, App: appOf(l.File, set)}
	if report.Requires == nil {
		report.Requires = []requirement{}
	}
	if report.Surfaces == nil {
		report.Surfaces = []surfaceParams{}
	}
	for i := range report.Requires {
		r := &report.Requires[i]
		if r.Declared, err = contract.Declared(root, set, r.Kind, r.Name); err != nil {
			return requiresReport{}, err
		}
		// An optional field is one the contract may leave out: never missing.
		paths := make([]string, 0, len(r.Fields))
		for _, f := range r.Fields {
			if !f.Optional {
				paths = append(paths, f.Path)
			}
		}
		r.Missing = contract.Missing(set, r.Kind, r.Name, paths)
		r.MissingSorts = contract.MissingSorts(set, r.Name, r.Sorts)
		if r.Missing == nil {
			r.Missing = []string{}
		}
	}
	return report, nil
}

// appOf is app.json's roles and every declared permission: roux's (no file), then each contract's.
func appOf(f appfile.File, set contract.Set) requiresApp {
	a := requiresApp{Roles: []requiresRole{}, Permissions: []requiresPermission{}}
	for _, r := range f.Roles {
		grants := r.Grants
		if grants == nil {
			grants = []string{}
		}
		a.Roles = append(a.Roles, requiresRole{ID: r.ID, Name: r.Name, Includes: r.Includes, Grants: grants})
	}
	for _, p := range rouxapp.RouxPermissions() {
		a.Permissions = append(a.Permissions, requiresPermission{Name: p})
	}
	for _, feature := range set.Features {
		for _, p := range feature.Permissions {
			a.Permissions = append(a.Permissions, requiresPermission{Name: p.Name, File: filepath.ToSlash(feature.Path)})
		}
	}
	slices.SortFunc(a.Permissions, func(x, y requiresPermission) int { return strings.Compare(x.Name, y.Name) })
	return a
}

// writeRequires is the report for people: the surfaces' findings, or the contracts' to-do list.
func writeRequires(w io.Writer, report requiresReport) {
	if len(report.Findings) > 0 {
		writeFindings(w, report.Findings)
		return
	}
	_, _ = fmt.Fprintln(w, "surfaces are right. The contracts must supply:")
	for _, r := range report.Requires {
		_, _ = fmt.Fprintf(w, "  %s %s %s%s\n", r.Kind, r.Name, owed(r), untaken(r.UntakenParams))
	}
	var unrouted []surfaceParams
	for _, s := range report.Surfaces {
		if len(s.Routes) == 0 {
			unrouted = append(unrouted, s)
		}
	}
	if len(unrouted) == 0 {
		return
	}
	_, _ = fmt.Fprintln(w, "Each route must give its surface's params:")
	for _, s := range unrouted {
		_, _ = fmt.Fprintf(w, "  %s: its route must have $%s (no route file imports it yet)\n", s.File, strings.Join(s.Params, ", $"))
	}
}

// untaken is what a requirement's line adds for the page params it takes nothing from: none, or
// "; takes nothing from the page's $clientId".
func untaken(params []string) string {
	if len(params) == 0 {
		return ""
	}
	return "; takes nothing from the page's $" + strings.Join(params, ", $")
}

// owed is one requirement's line: what its contract lacks, or that it supplies it all.
func owed(r requirement) string {
	if r.Declared == nil {
		return "(not declared): " + withSorts(fieldsIn(r.Fields, nil), r.Sorts)
	}
	where := "(" + r.Declared.File + "): "
	if len(r.Missing) == 0 && len(r.MissingSorts) == 0 {
		return where + "supplied"
	}
	fields := ""
	if len(r.Missing) > 0 {
		fields = fieldsIn(r.Fields, r.Missing)
	}
	return where + "add " + withSorts(fields, r.MissingSorts)
}

// withSorts is fields, then the sorts when there are any.
func withSorts(fields string, sorts []string) string {
	if len(sorts) == 0 {
		return fields
	}
	words := "sorts " + strings.Join(sorts, ", ")
	if fields == "" {
		return words
	}
	return fields + "; " + words
}

// fieldsIn is each field (only those in only, when it is not nil) with its kinds.
func fieldsIn(fields []requiredField, only []string) string {
	var words []string
	for _, f := range fields {
		if only != nil && !slices.Contains(only, f.Path) {
			continue
		}
		kinds := "any"
		if len(f.Types) > 0 {
			kinds = strings.Join(f.Types, " or ")
		}
		word := f.Path + " (" + kinds + ")"
		if f.Optional {
			word += " optional"
		}
		words = append(words, word)
	}
	return strings.Join(words, ", ")
}

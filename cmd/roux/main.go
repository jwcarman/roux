// Command roux generates an app's code from its contract files: in the app's module,
// `go tool roux generate` writes each feature's contract.gen.go and the front end's
// contract.gen.ts and permissions.gen.ts, and removes a contract.gen.go whose contract is gone;
// `go tool roux generate -check` writes nothing and fails, naming each file that is out of date.
// `go tool roux check [--json]` checks app.json (roles, grants, start pages, the sidebar) against
// the contracts and the route tree, and every surface under frontend/src against the catalog and
// the contracts (through the front end's roux-surface-types), and reports the roles, permissions
// and pages; --json for tools.
// `go tool roux requires [--json]` checks every surface on its own terms and reports what the
// surfaces require of the contracts: the designer's verdict and the contract's to-do list.
// `go tool roux new surface` writes a page from the contracts (a list, or one record's page): its
// surface, binding, route and the route's test, once; the app's own code from then on.
package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"

	"github.com/jwcarman/roux/authz"
	"github.com/jwcarman/roux/internal/appfile"
	"github.com/jwcarman/roux/internal/contract"
	"github.com/jwcarman/roux/internal/scaffold"
)

func main() {
	dir, err := os.Getwd()
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	os.Exit(run(os.Args[1:], dir, os.Stdout, os.Stderr))
}

const usage = `usage:
  roux generate [-check]                                         write the code the contract files and app.json make (-check: only say what is stale)
  roux check [--json]                                            check app.json and every surface, and report the roles, permissions and pages (--json: version 2, for tools)
  roux requires [--json]                                         check every surface on its own terms, and say what they require of the contracts (--json: for tools)
  roux new surface <route> --query <query> [--command <command>]   a list page: /labels
  roux new surface <route> --lookup <lookup> [--command <command>] a record's page: /labels/$labelId`

// run is the command, from dir: 0 when done, 1 when a contract or a page is refused or something is
// stale, 2 for a command it doesn't know.
func run(args []string, dir string, stdout, stderr io.Writer) int {
	return runWith(args, dir, stdout, stderr, scaffold.Prettier, frontEnd{check: checkSurfaces, require: requireSurfaces})
}

// frontEnd is what reads the front end's surfaces: for roux check, and for roux requires.
type frontEnd struct {
	check   SurfaceChecker
	require SurfaceRequirer
}

// runWith is run with the formatter a new page's files go through and what checks the surfaces.
func runWith(args []string, dir string, stdout, stderr io.Writer, format scaffold.Formatter, fe frontEnd) int {
	if len(args) >= 2 && args[0] == "new" && args[1] == "surface" {
		return newSurface(args[2:], dir, stdout, stderr, format)
	}
	if len(args) >= 1 && (args[0] == "check" || args[0] == "requires") {
		if len(args) > 2 || (len(args) == 2 && args[1] != jsonFlag) {
			_, _ = fmt.Fprintln(stderr, usage)
			return 2
		}
		if args[0] == "check" {
			return check(len(args) == 2, dir, stdout, stderr, fe.check)
		}
		return requires(len(args) == 2, dir, stdout, stderr, fe.require)
	}
	return generate(args, dir, stdout, stderr)
}

// jsonFlag asks roux check and roux requires, and the front end's roux-surface-types, for their report as data.
const jsonFlag = "--json"

// generate is roux generate [-check]: write the generated files, or with -check say which are stale.
func generate(args []string, dir string, stdout, stderr io.Writer) int {
	check := len(args) == 2 && args[1] == "-check"
	if len(args) == 0 || args[0] != "generate" || len(args) > 2 || (len(args) == 2 && !check) {
		_, _ = fmt.Fprintln(stderr, usage)
		return 2
	}
	root, err := contract.ModuleRoot(dir)
	if err != nil {
		_, _ = fmt.Fprintln(stderr, err)
		return 1
	}
	if check {
		msg, err := contract.StaleMessage(root)
		if err != nil {
			_, _ = fmt.Fprintln(stderr, err)
			return 1
		}
		if msg != "" {
			_, _ = fmt.Fprintln(stderr, msg)
			return 1
		}
		return 0
	}
	written, err := contract.Write(root)
	if err != nil {
		_, _ = fmt.Fprintln(stderr, err)
		return 1
	}
	for _, line := range written {
		_, _ = fmt.Fprintln(stdout, line)
	}
	return 0
}

// newSurface is roux new surface <route> (--query q | --lookup l) [--command c].
func newSurface(args []string, dir string, stdout, stderr io.Writer, format scaffold.Formatter) int {
	if len(args) == 0 || strings.HasPrefix(args[0], "-") {
		_, _ = fmt.Fprintln(stderr, usage)
		return 2
	}
	req := scaffold.Request{Route: args[0]}
	flags := flag.NewFlagSet("new surface", flag.ContinueOnError)
	flags.SetOutput(io.Discard)
	flags.StringVar(&req.Query, "query", "", "")
	flags.StringVar(&req.Lookup, "lookup", "", "")
	flags.StringVar(&req.Command, "command", "", "")
	if err := flags.Parse(args[1:]); err != nil || flags.NArg() > 0 {
		_, _ = fmt.Fprintln(stderr, usage)
		return 2
	}
	root, err := contract.ModuleRoot(dir)
	if err != nil {
		_, _ = fmt.Fprintln(stderr, err)
		return 1
	}
	set, err := contract.Load(root)
	if err != nil {
		_, _ = fmt.Fprintln(stderr, err)
		return 1
	}
	req.Existing = func(path string) ([]byte, bool) {
		content, err := os.ReadFile(filepath.Join(root, path))
		return content, err == nil
	}
	page, err := scaffold.New(set, req)
	if err == nil {
		err = scaffold.Write(root, page, format)
	}
	if err != nil {
		_, _ = fmt.Fprintln(stderr, err)
		return 1
	}
	if page.Kept != "" {
		_, _ = fmt.Fprintln(stdout, "kept "+page.Kept+": the rest is written from it")
	}
	for _, f := range page.Files {
		_, _ = fmt.Fprintln(stdout, "wrote "+f.Path)
	}
	for _, line := range page.Next {
		_, _ = fmt.Fprintln(stdout, "next: "+line)
	}
	return 0
}

// SurfaceChecker checks every surface of the front end at frontend: each problem a finding, its
// File relative to the module. An error is a checker that could not say.
type SurfaceChecker func(frontend string) ([]appfile.Finding, error)

// surfaceTypesBin is the front end's roux-surface-types, as npm ci installs it with roux-web.
var surfaceTypesBin = filepath.Join("node_modules", ".bin", "roux-surface-types")

// checkSurfaces runs the front end's roux-surface-types --json, which checks each surface against
// the catalog and the contracts (the catalog is defined in TypeScript, so it is checked there).
func checkSurfaces(frontend string) ([]appfile.Finding, error) {
	var report struct {
		Findings []appfile.Finding `json:"findings"`
	}
	if f := frontendReport(frontend, jsonFlag, &report); f != nil {
		return []appfile.Finding{*f}, nil
	}
	return inFrontend(report.Findings), nil
}

// frontendReport runs the front end's roux-surface-types with flag and reads its report into
// report; a front end without roux-web, or one that can't report, is the finding saying so.
func frontendReport(frontend, flag string, report any) *appfile.Finding {
	bin := filepath.Join(frontend, surfaceTypesBin)
	if _, err := os.Stat(bin); err != nil {
		return &appfile.Finding{File: "frontend", Code: "noRouxWeb",
			Message: "frontend has no roux-web installed, so its surfaces were not checked: run npm ci in frontend, then go tool roux check again"}
	}
	cmd := exec.Command(bin, flag)
	cmd.Dir = frontend
	var stdout, stderr bytes.Buffer
	cmd.Stdout, cmd.Stderr = &stdout, &stderr
	runErr := cmd.Run()
	if err := json.Unmarshal(stdout.Bytes(), report); err != nil {
		// An older roux-web (or no node) prints no report: a finding, so the rest still prints.
		said := strings.TrimSpace(stdout.String() + stderr.String())
		return &appfile.Finding{File: "frontend", Code: "surfaceCheckFailed",
			Message: fmt.Sprintf("frontend's roux-surface-types did not report on the surfaces (%v: %s): "+
				"install the roux-web that matches this roux (npm ci in frontend), then go tool roux check again", runErr, said)}
	}
	return nil
}

// inFrontend is findings with each file named from the module root.
func inFrontend(findings []appfile.Finding) []appfile.Finding {
	for i := range findings {
		findings[i].File = filepath.ToSlash(filepath.Join("frontend", findings[i].File))
	}
	return findings
}

// check is roux check [--json]: 1 when the app has a finding (or cannot be read), else 0. The
// surfaces are checked against contract.gen.json, so a stale one is a finding and they are not.
func check(asJSON bool, dir string, stdout, stderr io.Writer, surfaces SurfaceChecker) int {
	report, err := checkReport(dir, surfaces)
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
		writeReport(stdout, report)
	}
	if len(report.Findings) > 0 {
		return 1
	}
	return 0
}

// checkReport is roux check's report: the contracts' problems alone when they don't load (nothing
// else can be checked against them), else app.json's and the surfaces'.
func checkReport(dir string, surfaces SurfaceChecker) (appfile.Report, error) {
	root, err := contract.ModuleRoot(dir)
	if err != nil {
		return appfile.Report{}, err
	}
	set, problems, err := loadContracts(root)
	if err != nil {
		return appfile.Report{}, err
	}
	if len(problems) > 0 {
		return appfile.Report{Version: 2, Findings: contractFindings(problems), Roles: []appfile.ReportRole{},
			Permissions: []appfile.ReportPermission{}, Pages: []appfile.ReportPage{}, Sidebar: []appfile.NavEntry{}}, nil
	}
	l, err := appfile.Load(root, contract.DeclaredPermissions(set))
	if err != nil {
		return appfile.Report{}, err
	}
	report := l.Report()
	more, err := surfaceFindings(root, len(report.Findings) == 0, surfaces)
	if err != nil {
		return appfile.Report{}, err
	}
	report.Findings = append(report.Findings, more...)
	return report, nil
}

// loadContracts is the contracts under root, or what is wrong with them: whatever stops them loading
// and, in an app with a front end, two features with a type of one name (the front end's contract has
// one namespace). err is anything else (a file that can't be read).
func loadContracts(root string) (contract.Set, contract.Problems, error) {
	set, err := contract.Load(root)
	if info, statErr := os.Stat(filepath.Join(root, "frontend", "src")); err == nil && statErr == nil && info.IsDir() {
		_, err = contract.TypeScriptFile(set)
	}
	var problems contract.Problems
	if errors.As(err, &problems) {
		return contract.Set{}, problems, nil
	}
	return set, nil, err
}

// contractInvalid is the code of a finding in a contract file: the contracts don't load, or can't
// make the front end's contract.
const contractInvalid = "contractInvalid"

// contractFindings is each of the contracts' problems as a finding in its file.
func contractFindings(problems contract.Problems) []appfile.Finding {
	findings := make([]appfile.Finding, len(problems))
	for i, p := range problems {
		findings[i] = appfile.Finding{File: p.File, Code: contractInvalid, Message: p.Message}
	}
	return findings
}

// surfaceFindings is what is wrong with the surfaces, or the one finding saying the generated files
// are stale, so the surfaces were not checked. Staleness is known only when app.json is right
// (generate refuses a wrong one).
func surfaceFindings(root string, appRight bool, surfaces SurfaceChecker) ([]appfile.Finding, error) {
	if appRight {
		msg, err := contract.StaleMessage(root)
		if err != nil {
			return nil, err
		}
		if msg != "" {
			return []appfile.Finding{{Code: "stale", Message: "the surfaces were not checked: the generated files are stale:\n" + msg}}, nil
		}
	}
	return surfaces(filepath.Join(root, "frontend"))
}

// writeFindings is each finding under its heading: app.json's, then the surfaces' (with the
// findings that say why they were not checked).
func writeFindings(w io.Writer, findings []appfile.Finding) {
	contracts, app, surfaces := "contracts are wrong:\n", "app.json is wrong:\n", "surfaces are wrong:\n"
	for _, f := range findings {
		switch {
		case f.Code == contractInvalid:
			contracts += "  " + f.String() + "\n"
		case f.File == "app.json":
			app += "  " + f.String() + "\n"
		default:
			surfaces += "  " + f.String() + "\n"
		}
	}
	for _, section := range []string{contracts, app, surfaces} {
		if strings.Count(section, "\n") > 1 {
			_, _ = fmt.Fprint(w, section)
		}
	}
}

// writeReport is the report for a person: what is wrong first, then the roles and what only
// superadmin holds.
func writeReport(w io.Writer, r appfile.Report) {
	if len(r.Findings) > 0 {
		writeFindings(w, r.Findings)
		return
	}
	_, _ = fmt.Fprintln(w, "app.json is right. Roles:")
	for _, role := range r.Roles {
		_, _ = fmt.Fprintf(w, "  %s (%s) starts on %s, holds %s\n", role.ID, role.Name, role.Start, strings.Join(role.Permissions, ", "))
	}
	var only []string
	for _, p := range r.Permissions {
		if len(p.Roles) == 1 && p.Roles[0] == authz.SuperAdmin {
			only = append(only, p.Name)
		}
	}
	if len(only) > 0 {
		_, _ = fmt.Fprintf(w, "Only superadmin holds: %s\n", strings.Join(only, ", "))
	}
}

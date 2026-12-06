// Command roux generates an app's code from its contract files: in the app's module,
// `go tool roux generate` writes each feature's contract.gen.go and the front end's
// contract.gen.ts and permissions.gen.ts, and removes a contract.gen.go whose contract is gone;
// `go tool roux generate -check` writes nothing and fails, naming each file that is out of date.
// `go tool roux check [--json]` checks app.json (roles, grants, start pages, the sidebar) against
// the contracts and the route tree, and reports the roles, permissions and pages; --json for tools.
// `go tool roux new surface` writes a page from the contracts (a list, or one record's page): its
// surface, binding, route and the route's test, once; the app's own code from then on.
package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"os"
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
  roux check [--json]                                            check app.json and report its roles, permissions and pages (--json: version 1, for tools)
  roux new surface <route> --query <query> [--command <command>]   a list page: /labels
  roux new surface <route> --lookup <lookup> [--command <command>] a record's page: /labels/$labelId`

// run is the command, from dir: 0 when done, 1 when a contract or a page is refused or something is
// stale, 2 for a command it doesn't know.
func run(args []string, dir string, stdout, stderr io.Writer) int {
	return runWith(args, dir, stdout, stderr, scaffold.Prettier)
}

// runWith is run with the formatter a new page's files go through.
func runWith(args []string, dir string, stdout, stderr io.Writer, format scaffold.Formatter) int {
	if len(args) >= 2 && args[0] == "new" && args[1] == "surface" {
		return newSurface(args[2:], dir, stdout, stderr, format)
	}
	if len(args) >= 1 && args[0] == "check" {
		if len(args) > 2 || (len(args) == 2 && args[1] != "--json") {
			_, _ = fmt.Fprintln(stderr, usage)
			return 2
		}
		return check(len(args) == 2, dir, stdout, stderr)
	}
	return generate(args, dir, stdout, stderr)
}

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

// check is roux check [--json]: 1 when app.json has a finding (or cannot be read), else 0.
func check(asJSON bool, dir string, stdout, stderr io.Writer) int {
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
	l, err := appfile.Load(root, contract.DeclaredPermissions(set))
	if err != nil {
		_, _ = fmt.Fprintln(stderr, err)
		return 1
	}
	report := l.Report()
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

// writeReport is the report for a person: what is wrong first, then the roles and what only
// superadmin holds.
func writeReport(w io.Writer, r appfile.Report) {
	if len(r.Findings) > 0 {
		_, _ = fmt.Fprintf(w, "app.json is wrong:\n")
		for _, f := range r.Findings {
			_, _ = fmt.Fprintf(w, "  %s\n", f)
		}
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

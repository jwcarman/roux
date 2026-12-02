// Command roux generates an app's code from its contract files: in the app's module,
// `go tool roux generate` writes each feature's contract.gen.go and the front end's
// contract.gen.ts and permissions.gen.ts, and removes a contract.gen.go whose contract is gone;
// `go tool roux generate -check` writes nothing and fails, naming each file that is out of date.
// `go tool roux new surface` writes a page from the contracts (a list, or one record's page): its
// surface, binding, route and the route's test, once; the app's own code from then on.
package main

import (
	"flag"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"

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
  roux generate [-check]                                         write the code the contract files make (-check: only say what is stale)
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

// Command roux generates an app's code from its contract files: in the app's module,
// `go tool roux generate` writes each feature's contract.gen.go and the front end's
// contract.gen.ts and permissions.gen.ts, and removes a contract.gen.go whose contract is gone;
// `go tool roux generate -check` writes nothing and fails, naming each file that is out of date.
package main

import (
	"fmt"
	"io"
	"os"

	"github.com/jwcarman/roux/internal/contract"
)

func main() {
	dir, err := os.Getwd()
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	os.Exit(run(os.Args[1:], dir, os.Stdout, os.Stderr))
}

const usage = "usage: roux generate [-check]: write the code the contract files make (-check: only say what is stale)"

// run is the command, from dir: 0 when done, 1 when a contract is refused or something is stale,
// 2 for a command it doesn't know.
func run(args []string, dir string, stdout, stderr io.Writer) int {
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
	for _, path := range written {
		_, _ = fmt.Fprintln(stdout, "wrote "+path)
	}
	return 0
}

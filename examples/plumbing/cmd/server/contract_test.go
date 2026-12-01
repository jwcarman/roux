package main

import (
	"testing"

	"github.com/jwcarman/roux/rouxtest"
)

// What the contract files make is committed and current: each feature's contract.gen.go, and the
// front end's contract.gen.ts and permissions.gen.ts. After a contract changes, make generate.
func TestTheGeneratedFilesAreCurrent(t *testing.T) {
	rouxtest.Generated(t, "../..")
}

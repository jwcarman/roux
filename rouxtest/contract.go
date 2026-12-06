package rouxtest

import (
	"github.com/jwcarman/roux/internal/contract"
)

// Generated fails unless every file the contracts under root generate is up to date (each
// feature's contract.gen.go, the front end's contract.gen.ts and permissions.gen.ts), naming each
// stale one and `make generate`. An app's cmd/server test calls it with the module's root ("../..").
func Generated(t T, root string) {
	t.Helper()
	msg, err := contract.StaleMessage(root)
	switch {
	case err != nil:
		t.Errorf("rouxtest: %v", err)
	case msg != "":
		t.Errorf("rouxtest: %s", msg)
	}
}

// T is what the checks need of a test: *testing.T is one.
type T interface {
	Helper()
	Errorf(format string, args ...any)
	Fatalf(format string, args ...any)
}

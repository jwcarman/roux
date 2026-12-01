package scaffold

import (
	"testing"

	"github.com/jwcarman/roux/internal/contract"
)

// labels is the testdata app's contracts: the recipe's labels, with a record and the cases a page refuses.
func labels(t *testing.T) contract.Set {
	t.Helper()
	set, err := contract.Load("testdata/app")
	if err != nil {
		t.Fatal(err)
	}
	return set
}

func TestTheTestdataLoads(t *testing.T) {
	if got := len(labels(t).Features); got != 1 {
		t.Fatalf("%d features", got)
	}
}

package scaffold

import (
	"errors"

	"github.com/jwcarman/roux/internal/contract"
)

// record is a record's page.
func record(_ contract.Set, _ Request, _, _ string) (Page, error) {
	return Page{}, errors.New("not yet")
}

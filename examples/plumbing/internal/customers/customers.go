// Package customers is the business's customers and their properties (the addresses work is done
// at). Only the owner sees or changes them. Its endpoints are customers.contract.json's.
package customers

import (
	"context"
	"embed"
	"time"

	"github.com/jwcarman/roux/app"
	"github.com/jwcarman/roux/cqrs"
	"github.com/jwcarman/roux/page"
	"github.com/jwcarman/roux/pgdb"
)

//go:embed migrations/*.sql
var migrations embed.FS

// Module is the customers feature: its tables and its endpoints.
type Module struct {
	// Clock is the time changes are stamped with; time.Now when nil.
	Clock func() time.Time
}

func (Module) Name() string { return "customers" }

func (Module) Migrations() []pgdb.Migration {
	return []pgdb.Migration{{Name: "customers", FS: migrations, Dir: "migrations", After: []string{"roux-users", "app-roles"}}}
}

func (m Module) Mount(_ context.Context, k *app.Kit) error {
	now := m.Clock
	if now == nil {
		now = time.Now
	}
	cqrs.Mount(k, Endpoints(Service{Clock: now})...)
	return nil
}

// list is the customers query's paginator over customer_list, by name.
var list = page.New(page.ListConfig[CustomersSort, CustomerRow]{
	From:        "customer_list",
	Sorts:       map[CustomersSort][]page.Term{CustomersSortName: {page.By("lower(name)"), page.By("id")}},
	DefaultSort: CustomersSortName,
	Search: []page.Field{page.Contains("name"), page.Contains("email"), page.Contains("phone"),
		page.Contains("first_address")},
})

// propertyList is the properties query's paginator over property_list, by address.
var propertyList = page.New(page.ListConfig[PropertiesSort, PropertyRow]{
	From:        "property_list",
	Sorts:       map[PropertiesSort][]page.Term{PropertiesSortAddress: {page.By("lower(address)"), page.By("id")}},
	DefaultSort: PropertiesSortAddress,
})

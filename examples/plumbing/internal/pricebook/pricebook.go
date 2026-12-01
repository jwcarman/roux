// Package pricebook is the services the business offers at a fixed price. An estimate's line copies
// an item's name, price and taxable flag as they are then, so an item is retired, never deleted, and
// a price changed later leaves old documents as they were. Its endpoints are pricebook.contract.json's.
package pricebook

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

// Module is the price book feature: its table and its endpoints.
type Module struct {
	// Clock is the time changes are stamped with; time.Now when nil.
	Clock func() time.Time
}

func (Module) Name() string { return "pricebook" }

func (Module) Migrations() []pgdb.Migration {
	return []pgdb.Migration{{Name: "pricebook", FS: migrations, Dir: "migrations", After: []string{"roux-users", "app-roles"}}}
}

func (m Module) Mount(_ context.Context, k *app.Kit) error {
	now := m.Clock
	if now == nil {
		now = time.Now
	}
	cqrs.Mount(k, Endpoints(Service{Clock: now, Locale: func() string { return k.Organization().Locale }})...)
	return nil
}

// list is the priceItems query's paginator over price_item_list, by name.
var list = page.New(page.ListConfig[PriceItemsSort, PriceItemRow]{
	From: "price_item_list",
	Sorts: map[PriceItemsSort][]page.Term{
		PriceItemsSortName:  {page.By("lower(name)"), page.By("id")},
		PriceItemsSortPrice: {page.By("price_minor_units"), page.By("lower(name)"), page.By("id")},
	},
	DefaultSort: PriceItemsSortName,
	Search:      []page.Field{page.Contains("name"), page.Contains("description")},
})

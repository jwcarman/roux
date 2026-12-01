package pricebook

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/jwcarman/roux/authn"
	"github.com/jwcarman/roux/page"
)

// The price book's endpoints (pricebook.contract.json): each is thin; the work is the service's.

func (Service) PriceItems(ctx context.Context, db page.Querier, _ *authn.Principal, req page.Request, search string, args PriceItemsArgs) (page.Page[PriceItemRow], error) {
	status := ""
	if args.Status != nil {
		status = map[PriceItemsArgsStatus]string{PriceItemsArgsStatusActive: "Active", PriceItemsArgsStatusRetired: "Retired"}[*args.Status]
	}
	return list.Page(ctx, db, req, search, page.WhereIf(status != "", "status = ?", status))
}

func (s Service) PriceChoices(ctx context.Context, db page.Querier, _ *authn.Principal) (PriceChoices, error) {
	items, err := s.choices(ctx, db)
	return PriceChoices{Items: items}, err
}

// Validate is addPriceItem's own rules, after the contract's (an amount in the organization's
// currency, not negative): none.
func (a AddPriceItem) Validate() (AddPriceItem, error) { return a, nil }

func (s Service) AddPriceItem(ctx context.Context, tx pgx.Tx, caller *authn.Principal, in AddPriceItem) (PriceItemAdded, error) {
	description := ""
	if in.Description != nil {
		description = *in.Description
	}
	id, err := s.Add(ctx, tx, caller, in.Name, description, in.Price, in.Taxable != nil && *in.Taxable)
	return PriceItemAdded{ID: id}, err
}

// Validate is retirePriceItem's own rules: none.
func (a RetirePriceItem) Validate() (RetirePriceItem, error) { return a, nil }

func (s Service) RetirePriceItem(ctx context.Context, tx pgx.Tx, caller *authn.Principal, in RetirePriceItem) (PriceItemChanged, error) {
	return PriceItemChanged(in), s.SetRetired(ctx, tx, caller, in.ID, true)
}

// Validate is restorePriceItem's own rules: none.
func (a RestorePriceItem) Validate() (RestorePriceItem, error) { return a, nil }

func (s Service) RestorePriceItem(ctx context.Context, tx pgx.Tx, caller *authn.Principal, in RestorePriceItem) (PriceItemChanged, error) {
	return PriceItemChanged(in), s.SetRetired(ctx, tx, caller, in.ID, false)
}

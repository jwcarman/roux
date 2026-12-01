package estimates

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/jwcarman/roux/authn"
	"github.com/jwcarman/roux/page"
)

// The estimates' endpoints (estimates.contract.json): each is thin; the work is the service's.

func (Service) Estimates(ctx context.Context, db page.Querier, _ *authn.Principal, req page.Request, search string, args EstimatesArgs) (page.Page[EstimateRow], error) {
	status := ""
	if args.Status != nil {
		status = string(*args.Status)
	}
	return list.Page(ctx, db, req, search,
		page.WhereIf(status != "", "lower(status) = ?", status),
		page.WhereIf(args.CustomerID != nil, "customer_id = ?", args.CustomerID))
}

func (s Service) EstimateLines(ctx context.Context, db page.Querier, _ *authn.Principal, req page.Request, args EstimateLinesArgs) (page.Page[EstimateLineRow], error) {
	if _, err := s.Get(ctx, db, args.EstimateID); err != nil {
		return page.Page[EstimateLineRow]{}, err
	}
	return lines.Page(ctx, db, req, "", page.Where("estimate_id = ?", args.EstimateID))
}

func (s Service) Estimate(ctx context.Context, db page.Querier, _ *authn.Principal, args EstimateArgs) (Estimate, error) {
	return s.Get(ctx, db, args.ID)
}

func (s Service) EstimateSummary(ctx context.Context, db page.Querier, _ *authn.Principal) (EstimateSummary, error) {
	return s.Summary(ctx, db)
}

// Validate is createEstimate's own rules, after the contract's: none.
func (a CreateEstimate) Validate() (CreateEstimate, error) { return a, nil }

func (s Service) CreateEstimate(ctx context.Context, tx pgx.Tx, caller *authn.Principal, in CreateEstimate) (EstimateCreated, error) {
	id, err := s.Create(ctx, tx, caller, in.CustomerID, in.PropertyID)
	return EstimateCreated{ID: id}, err
}

// Validate is addPriceBookLine's own rules, after the contract's (a quantity of 1 to 999): none.
func (a AddPriceBookLine) Validate() (AddPriceBookLine, error) { return a, nil }

func (s Service) AddPriceBookLine(ctx context.Context, tx pgx.Tx, caller *authn.Principal, in AddPriceBookLine) (EstimateChanged, error) {
	return EstimateChanged{ID: in.EstimateID}, s.AddFromPriceBook(ctx, tx, caller, in.EstimateID, in.PriceItemID, in.Quantity)
}

// Validate is addCustomLine's own rules, after the contract's (an amount in the organization's
// currency, not negative; a quantity of 1 to 999): none.
func (a AddCustomLine) Validate() (AddCustomLine, error) { return a, nil }

func (s Service) AddCustomLine(ctx context.Context, tx pgx.Tx, caller *authn.Principal, in AddCustomLine) (EstimateChanged, error) {
	description := ""
	if in.Description != nil {
		description = *in.Description
	}
	return EstimateChanged{ID: in.EstimateID}, s.AddLine(ctx, tx, caller, in.EstimateID, Line{Name: in.Name,
		Description: description, UnitPrice: in.UnitPrice, Quantity: in.Quantity, Taxable: in.Taxable != nil && *in.Taxable})
}

// Validate is removeLine's own rules: none.
func (a RemoveLine) Validate() (RemoveLine, error) { return a, nil }

func (s Service) RemoveLine(ctx context.Context, tx pgx.Tx, caller *authn.Principal, in RemoveLine) (EstimateChanged, error) {
	id, err := s.RemoveLineOf(ctx, tx, caller, in.ID)
	return EstimateChanged{ID: id}, err
}

// Validate is sendEstimate's own rules: none.
func (a SendEstimate) Validate() (SendEstimate, error) { return a, nil }

func (s Service) SendEstimate(ctx context.Context, tx pgx.Tx, caller *authn.Principal, in SendEstimate) (EstimateChanged, error) {
	return EstimateChanged(in), s.Send(ctx, tx, caller, in.ID)
}

// Validate is acceptEstimate's own rules: none.
func (a AcceptEstimate) Validate() (AcceptEstimate, error) { return a, nil }

func (s Service) AcceptEstimate(ctx context.Context, tx pgx.Tx, caller *authn.Principal, in AcceptEstimate) (EstimateChanged, error) {
	return EstimateChanged(in), s.Decide(ctx, tx, caller, in.ID, Decision{Accepted: true})
}

// Validate is resendEstimate's own rules: none.
func (a ResendEstimate) Validate() (ResendEstimate, error) { return a, nil }

func (s Service) ResendEstimate(ctx context.Context, tx pgx.Tx, caller *authn.Principal, in ResendEstimate) (EstimateChanged, error) {
	return EstimateChanged(in), s.Resend(ctx, tx, caller, in.ID)
}

// Validate is declineEstimate's own rules: none.
func (a DeclineEstimate) Validate() (DeclineEstimate, error) { return a, nil }

func (s Service) DeclineEstimate(ctx context.Context, tx pgx.Tx, caller *authn.Principal, in DeclineEstimate) (EstimateChanged, error) {
	return EstimateChanged{ID: in.ID}, s.Decide(ctx, tx, caller, in.ID, Decision{Reason: in.Reason})
}

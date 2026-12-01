package invoices

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/jwcarman/roux/authn"
	"github.com/jwcarman/roux/money"
	"github.com/jwcarman/roux/page"
	"github.com/jwcarman/roux/problem"
)

// The invoices' endpoints (invoices.contract.json): each is thin; the work is the service's.

// Invoices lists invoices. The view says Sent for an unpaid sent invoice; past its due day it is Overdue, so the
// status filter and each row's status read today.
func (s Service) Invoices(ctx context.Context, db page.Querier, _ *authn.Principal, req page.Request, search string, args InvoicesArgs) (page.Page[InvoiceRow], error) {
	today := s.Organization().Today
	filters := []page.Filter{page.WhereIf(args.CustomerID != nil, "customer_id = ?", args.CustomerID)}
	if args.Status != nil {
		switch *args.Status {
		case InvoicesArgsStatusSent:
			filters = append(filters, page.Where("status = ? and due_date >= ?::date", string(InvoiceRowStatusSent), today))
		case InvoicesArgsStatusOverdue:
			filters = append(filters, page.Where("status = ? and due_date < ?::date", string(InvoiceRowStatusSent), today))
		default:
			filters = append(filters, page.Where("lower(status) = ?", string(*args.Status)))
		}
	}
	p, err := list.Page(ctx, db, req, search, filters...)
	if err != nil {
		return p, err
	}
	for i, row := range p.Data {
		if row.Status == InvoiceRowStatusSent && row.DueOn != nil && *row.DueOn < today {
			p.Data[i].Status = InvoiceRowStatusOverdue
		}
	}
	return p, nil
}

func (s Service) InvoiceLines(ctx context.Context, db page.Querier, _ *authn.Principal, req page.Request, args InvoiceLinesArgs) (page.Page[InvoiceLineRow], error) {
	if _, err := s.Get(ctx, db, args.InvoiceID); err != nil {
		return page.Page[InvoiceLineRow]{}, err
	}
	return lines.Page(ctx, db, req, "", page.Where("invoice_id = ?", args.InvoiceID))
}

func (s Service) Payments(ctx context.Context, db page.Querier, _ *authn.Principal, req page.Request, args PaymentsArgs) (page.Page[PaymentRow], error) {
	if _, err := s.Get(ctx, db, args.InvoiceID); err != nil {
		return page.Page[PaymentRow]{}, err
	}
	return payments.Page(ctx, db, req, "", page.Where("invoice_id = ?", args.InvoiceID))
}

func (Service) ReadyToInvoice(ctx context.Context, db page.Querier, _ *authn.Principal, req page.Request) (page.Page[ReadyJobRow], error) {
	return ready.Page(ctx, db, req, "")
}

func (s Service) Invoice(ctx context.Context, db page.Querier, _ *authn.Principal, args InvoiceArgs) (Invoice, error) {
	return s.Get(ctx, db, args.ID)
}

func (s Service) InvoiceSummary(ctx context.Context, db page.Querier, _ *authn.Principal) (InvoiceSummary, error) {
	return s.Summary(ctx, db)
}

// Validate is createInvoice's own rules: none.
func (a CreateInvoice) Validate() (CreateInvoice, error) { return a, nil }

func (s Service) CreateInvoice(ctx context.Context, tx pgx.Tx, caller *authn.Principal, in CreateInvoice) (InvoiceCreated, error) {
	id, err := s.Create(ctx, tx, caller, in.JobID)
	return InvoiceCreated{ID: id}, err
}

// Validate is addInvoicePriceBookLine's own rules, after the contract's (a quantity of 1 to 999): none.
func (a AddInvoicePriceBookLine) Validate() (AddInvoicePriceBookLine, error) { return a, nil }

func (s Service) AddInvoicePriceBookLine(ctx context.Context, tx pgx.Tx, caller *authn.Principal, in AddInvoicePriceBookLine) (InvoiceChanged, error) {
	return InvoiceChanged{ID: in.InvoiceID}, s.AddFromPriceBook(ctx, tx, caller, in.InvoiceID, in.PriceItemID, in.Quantity)
}

// Validate is addInvoiceCustomLine's own rules, after the contract's (an amount in the organization's currency, not
// negative; a quantity of 1 to 999): none.
func (a AddInvoiceCustomLine) Validate() (AddInvoiceCustomLine, error) { return a, nil }

func (s Service) AddInvoiceCustomLine(ctx context.Context, tx pgx.Tx, caller *authn.Principal, in AddInvoiceCustomLine) (InvoiceChanged, error) {
	description := ""
	if in.Description != nil {
		description = *in.Description
	}
	return InvoiceChanged{ID: in.InvoiceID}, s.AddLine(ctx, tx, caller, in.InvoiceID, Line{Name: in.Name,
		Description: description, UnitPrice: in.UnitPrice, Quantity: in.Quantity, Taxable: in.Taxable != nil && *in.Taxable})
}

// Validate is removeInvoiceLine's own rules: none.
func (a RemoveInvoiceLine) Validate() (RemoveInvoiceLine, error) { return a, nil }

func (s Service) RemoveInvoiceLine(ctx context.Context, tx pgx.Tx, caller *authn.Principal, in RemoveInvoiceLine) (InvoiceChanged, error) {
	id, err := s.RemoveLineOf(ctx, tx, caller, in.ID)
	return InvoiceChanged{ID: id}, err
}

// Validate is sendInvoice's own rules: none.
func (a SendInvoice) Validate() (SendInvoice, error) { return a, nil }

func (s Service) SendInvoice(ctx context.Context, tx pgx.Tx, caller *authn.Principal, in SendInvoice) (InvoiceChanged, error) {
	return InvoiceChanged(in), s.Send(ctx, tx, caller, in.ID)
}

// Validate is voidInvoice's own rules: none.
func (a VoidInvoice) Validate() (VoidInvoice, error) { return a, nil }

func (s Service) VoidInvoice(ctx context.Context, tx pgx.Tx, caller *authn.Principal, in VoidInvoice) (InvoiceChanged, error) {
	return InvoiceChanged(in), s.Void(ctx, tx, caller, in.ID)
}

// Validate is reissueInvoice's own rules: none.
func (a ReissueInvoice) Validate() (ReissueInvoice, error) { return a, nil }

func (s Service) ReissueInvoice(ctx context.Context, tx pgx.Tx, caller *authn.Principal, in ReissueInvoice) (InvoiceCreated, error) {
	id, err := s.Reissue(ctx, tx, caller, in.ID)
	return InvoiceCreated{ID: id}, err
}

// Validate is recordPayment's own rules, after the contract's (an amount in the organization's currency, not
// negative): a payment is more than zero.
func (a RecordPayment) Validate() (RecordPayment, error) {
	if v := money.Check("amount", a.Amount, money.Positive); len(v) > 0 {
		return a, problem.Validation(v...)
	}
	return a, nil
}

func (s Service) RecordPayment(ctx context.Context, tx pgx.Tx, caller *authn.Principal, in RecordPayment) (InvoiceChanged, error) {
	return InvoiceChanged{ID: in.InvoiceID}, s.Pay(ctx, tx, caller, in)
}

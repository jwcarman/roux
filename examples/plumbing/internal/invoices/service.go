package invoices

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/jwcarman/roux/authn"
	"github.com/jwcarman/roux/links"
	"github.com/jwcarman/roux/mail"
	"github.com/jwcarman/roux/money"
	"github.com/jwcarman/roux/page"
	"github.com/jwcarman/roux/problem"
	"github.com/jwcarman/roux/sms"

	"plumbing/internal/pricebook"
)

// What the invoices' refusals say.
const (
	NotFound            = "No such invoice"
	LineNotFound        = "No such line"
	JobNotFound         = "No such job"
	JobNotDone          = "Only a done job is invoiced"
	JobInvoiced         = "This job has an invoice already"
	OnlyADraft          = "Only a draft invoice's lines change"
	NeedsALine          = "An invoice needs a line before it is sent"
	SentAlready         = "This invoice is sent already"
	OnlySentIsVoided    = "Only a sent invoice is voided"
	HasPayments         = "This invoice has payments recorded: it can't be voided"
	OnlyVoidReissued    = "Only a void invoice is reissued"
	ReissuedAlready     = "This invoice is reissued already"
	OnlySentIsPaid      = "Payments are recorded only on a sent invoice"
	PaidInFull          = "This invoice is paid in full"
	MoreThanBalance     = "Must be no more than the balance, "
	NotInTheFuture      = "Must not be in the future"
	NotBeforeSentPrefix = "Must be on or after the day it was sent, "
)

// Service is the invoices' operations; it implements the contract's Handlers (handlers.go).
type Service struct {
	Clock        func() time.Time
	Organization orgContext
	// Mail sends the invoice to its customer (Kit.Mail).
	Mail *mail.Mailer
	// SMS texts the invoice's link to a customer who takes texts (Kit.SMS).
	SMS *sms.Texter
}

// header is what the rules need to know of an invoice, read under a lock.
type header struct {
	state      string
	jobID      uuid.UUID
	sentOn     *time.Time
	reissuedAs *uuid.UUID
}

func lock(ctx context.Context, tx pgx.Tx, id uuid.UUID) (header, error) {
	var h header
	err := tx.QueryRow(ctx, `select state, job_id, sent_on, reissued_as_id from invoice where id = $1 for update`, id).
		Scan(&h.state, &h.jobID, &h.sentOn, &h.reissuedAs)
	if errors.Is(err, pgx.ErrNoRows) {
		return header{}, problem.NotFound(NotFound)
	}
	return h, err
}

func (s Service) today() (time.Time, error) {
	return time.Parse(time.DateOnly, s.Organization().Today)
}

// Create makes a done job's draft invoice, its lines copied from the job's estimate.
func (s Service) Create(ctx context.Context, tx pgx.Tx, caller *authn.Principal, job uuid.UUID) (uuid.UUID, error) {
	var state string
	var estimate uuid.UUID
	err := tx.QueryRow(ctx, `select state, estimate_id from job where id = $1 for update`, job).Scan(&state, &estimate)
	if errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, problem.NotFound(JobNotFound)
	}
	if err != nil {
		return uuid.Nil, err
	}
	if state != "done" {
		return uuid.Nil, problem.Conflict(JobNotDone)
	}
	id, err := s.draft(ctx, tx, caller, job, `select currency, tax_rate from estimate where id = $1`, estimate)
	if err != nil {
		return uuid.Nil, err
	}
	_, err = tx.Exec(ctx, `
		insert into invoice_line (invoice_id, position, price_item_id, name, description, unit_price_minor_units, quantity, taxable)
		select $1, position, price_item_id, name, description, unit_price_minor_units, quantity, taxable
		  from estimate_line where estimate_id = $2`, id, estimate)
	return id, err
}

// draft inserts a draft for job, its currency and tax rate read by from with arg; a job with an invoice standing is
// refused.
func (s Service) draft(ctx context.Context, tx pgx.Tx, caller *authn.Principal, job uuid.UUID, from string, arg uuid.UUID) (uuid.UUID, error) {
	var standing bool
	if err := tx.QueryRow(ctx, `select exists (select 1 from invoice where job_id = $1 and state <> 'void')`, job).
		Scan(&standing); err != nil {
		return uuid.Nil, err
	}
	if standing {
		return uuid.Nil, problem.Conflict(JobInvoiced)
	}
	var currency, rate string
	if err := tx.QueryRow(ctx, from, arg).Scan(&currency, &rate); err != nil {
		return uuid.Nil, err
	}
	var id uuid.UUID
	err := tx.QueryRow(ctx, `
		insert into invoice (job_id, currency, tax_rate, created_at, created_by, modified_at, modified_by)
		values ($1, $2, $3::numeric, $4, $5, $4, $5) returning id`,
		job, currency, rate, s.Clock(), caller.IdentityID).Scan(&id)
	return id, err
}

// Line is a line as it is added: copied from the price book or typed.
type Line struct {
	PriceItem   *uuid.UUID
	Name        string
	Description string
	UnitPrice   money.Money
	Quantity    int64
	Taxable     bool
}

// AddLine adds a line at the end of a draft.
func (s Service) AddLine(ctx context.Context, tx pgx.Tx, caller *authn.Principal, invoice uuid.UUID, l Line) error {
	h, err := lock(ctx, tx, invoice)
	if err != nil {
		return err
	}
	if h.state != "draft" {
		return problem.Conflict(OnlyADraft)
	}
	if _, err := tx.Exec(ctx, `
		insert into invoice_line (invoice_id, position, price_item_id, name, description, unit_price_minor_units, quantity, taxable)
		values ($1, (select coalesce(max(position), 0) + 1 from invoice_line where invoice_id = $1), $2, $3, $4, $5, $6, $7)`,
		invoice, l.PriceItem, l.Name, l.Description, l.UnitPrice.MinorUnits, l.Quantity, l.Taxable); err != nil {
		return err
	}
	return s.touch(ctx, tx, caller, invoice)
}

// AddFromPriceBook adds a line copied from an active price book item.
func (s Service) AddFromPriceBook(ctx context.Context, tx pgx.Tx, caller *authn.Principal, invoice, item uuid.UUID, quantity int64) error {
	it, err := pricebook.Offered(ctx, tx, "priceItemId", item)
	if err != nil {
		return err
	}
	return s.AddLine(ctx, tx, caller, invoice, Line{PriceItem: &it.ID, Name: it.Name, Description: it.Description,
		UnitPrice: it.Price, Quantity: quantity, Taxable: it.Taxable})
}

// RemoveLineOf removes a draft's line, answering its invoice.
func (s Service) RemoveLineOf(ctx context.Context, tx pgx.Tx, caller *authn.Principal, line uuid.UUID) (uuid.UUID, error) {
	var invoice uuid.UUID
	err := tx.QueryRow(ctx, `select invoice_id from invoice_line where id = $1`, line).Scan(&invoice)
	if errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, problem.NotFound(LineNotFound)
	}
	if err != nil {
		return uuid.Nil, err
	}
	h, err := lock(ctx, tx, invoice)
	if err != nil {
		return uuid.Nil, err
	}
	if h.state != "draft" {
		return uuid.Nil, problem.Conflict(OnlyADraft)
	}
	if _, err := tx.Exec(ctx, `delete from invoice_line where id = $1`, line); err != nil {
		return uuid.Nil, err
	}
	return invoice, s.touch(ctx, tx, caller, invoice)
}

// Send fixes a draft that has a line, gives it the next number, makes it due DueAfterDays after today and emails
// the customer its link. A customer with no email address is refused.
func (s Service) Send(ctx context.Context, tx pgx.Tx, caller *authn.Principal, id uuid.UUID) error {
	h, err := lock(ctx, tx, id)
	if err != nil {
		return err
	}
	if h.state != "draft" {
		return problem.Conflict(SentAlready)
	}
	var count int
	if err := tx.QueryRow(ctx, `select count(*) from invoice_line where invoice_id = $1`, id).Scan(&count); err != nil {
		return err
	}
	if count == 0 {
		return problem.Conflict(NeedsALine)
	}
	today, err := s.today()
	if err != nil {
		return err
	}
	// The counter's row lock holds other sendings until this one commits or rolls back: no number is skipped.
	var number int
	if err := tx.QueryRow(ctx, `update invoice_counter set last = last + 1 returning last`).Scan(&number); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `update invoice set state = 'sent', number = $2, sent_on = $3, due_on = $4 where id = $1`,
		id, number, today, today.AddDate(0, 0, DueAfterDays)); err != nil {
		return err
	}
	if err := s.email(ctx, tx, id); err != nil {
		return err
	}
	return s.touch(ctx, tx, caller, id)
}

// Void marks a sent invoice with no payments void; it keeps its number, its job may be invoiced again, and its
// emailed link stops working.
func (s Service) Void(ctx context.Context, tx pgx.Tx, caller *authn.Principal, id uuid.UUID) error {
	h, err := lock(ctx, tx, id)
	if err != nil {
		return err
	}
	if h.state != "sent" {
		return problem.Conflict(OnlySentIsVoided)
	}
	var paid bool
	if err := tx.QueryRow(ctx, `select exists (select 1 from payment where invoice_id = $1)`, id).Scan(&paid); err != nil {
		return err
	}
	if paid {
		return problem.Conflict(HasPayments)
	}
	if _, err := tx.Exec(ctx, `update invoice set state = 'void', voided_at = $2 where id = $1`, id, s.Clock()); err != nil {
		return err
	}
	if err := links.Revoke(ctx, tx, s.Clock(), LinkKind, id); err != nil {
		return err
	}
	return s.touch(ctx, tx, caller, id)
}

// Reissue makes a new draft for a void invoice's job, its lines and tax rate copied from the void one.
func (s Service) Reissue(ctx context.Context, tx pgx.Tx, caller *authn.Principal, id uuid.UUID) (uuid.UUID, error) {
	h, err := lock(ctx, tx, id)
	if err != nil {
		return uuid.Nil, err
	}
	if h.state != "void" {
		return uuid.Nil, problem.Conflict(OnlyVoidReissued)
	}
	if h.reissuedAs != nil {
		return uuid.Nil, problem.Conflict(ReissuedAlready)
	}
	reissue, err := s.draft(ctx, tx, caller, h.jobID, `select currency, tax_rate from invoice where id = $1`, id)
	if err != nil {
		return uuid.Nil, err
	}
	if _, err := tx.Exec(ctx, `
		insert into invoice_line (invoice_id, position, price_item_id, name, description, unit_price_minor_units, quantity, taxable)
		select $1, position, price_item_id, name, description, unit_price_minor_units, quantity, taxable
		  from invoice_line where invoice_id = $2`, reissue, id); err != nil {
		return uuid.Nil, err
	}
	if _, err := tx.Exec(ctx, `update invoice set reissued_as_id = $2 where id = $1`, id, reissue); err != nil {
		return uuid.Nil, err
	}
	return reissue, s.touch(ctx, tx, caller, id)
}

// Pay records a payment on a sent invoice: more than zero, no more than the balance, paid on a day from the one it
// was sent through today.
func (s Service) Pay(ctx context.Context, tx pgx.Tx, caller *authn.Principal, in RecordPayment) error {
	h, err := lock(ctx, tx, in.InvoiceID)
	if err != nil {
		return err
	}
	if h.state != "sent" {
		return problem.Conflict(OnlySentIsPaid)
	}
	today, err := s.today()
	if err != nil {
		return err
	}
	if in.PaidOn.After(today) {
		return problem.InvalidField("paidOn", NotInTheFuture)
	}
	if in.PaidOn.Before(*h.sentOn) {
		return problem.InvalidField("paidOn", NotBeforeSentPrefix+h.sentOn.Format(time.DateOnly))
	}
	var balance money.Money
	if err := tx.QueryRow(ctx, `select balance from invoice_list where id = $1`, in.InvoiceID).Scan(&balance); err != nil {
		return err
	}
	if balance.MinorUnits == 0 {
		return problem.Conflict(PaidInFull)
	}
	if in.Amount.MinorUnits > balance.MinorUnits {
		return problem.InvalidField("amount", MoreThanBalance+balance.Format(s.Organization().Locale))
	}
	if _, err := tx.Exec(ctx, `
		insert into payment (invoice_id, amount_minor_units, paid_on, method, created_at, created_by)
		values ($1, $2, $3, $4, $5, $6)`,
		in.InvoiceID, in.Amount.MinorUnits, in.PaidOn, string(in.Method), s.Clock(), caller.IdentityID); err != nil {
		return err
	}
	return s.touch(ctx, tx, caller, in.InvoiceID)
}

func (s Service) touch(ctx context.Context, tx pgx.Tx, caller *authn.Principal, id uuid.UUID) error {
	_, err := tx.Exec(ctx, `update invoice set version = version + 1, modified_at = $2, modified_by = $3 where id = $1`,
		id, s.Clock(), caller.IdentityID)
	return err
}

// overdue is whether a sent invoice due on dueOn is overdue today.
func overdue(dueOn *time.Time, today time.Time) bool {
	return dueOn != nil && today.After(*dueOn)
}

// detailRow is invoice_list's row as the invoice lookup reads it.
type detailRow struct {
	ID              uuid.UUID        `db:"id"`
	Reference       string           `db:"reference"`
	JobID           uuid.UUID        `db:"job_id"`
	JobNumber       int64            `db:"job_number"`
	JobReference    string           `db:"job_reference"`
	CustomerID      uuid.UUID        `db:"customer_id"`
	CustomerName    string           `db:"customer_name"`
	PropertyLabel   string           `db:"property_label"`
	Status          string           `db:"status"`
	Subtotal        money.Money      `db:"subtotal"`
	Tax             money.Money      `db:"tax"`
	Total           money.Money      `db:"total"`
	Paid            money.Money      `db:"paid"`
	Balance         money.Money      `db:"balance"`
	LineCount       int64            `db:"line_count"`
	SentOn          *string          `db:"sent_on"`
	DueDate         *time.Time       `db:"due_date"`
	DueOn           *string          `db:"due_on"`
	ReissuedAsID    *uuid.UUID       `db:"reissued_as_id"`
	ViewedAt        *time.Time       `db:"viewed_at"`
	Delivery        *InvoiceDelivery `db:"delivery"`
	DeliveryWarning *string          `db:"delivery_warning"`
	DeliveryFailure *string          `db:"delivery_failure"`
	Version         int64            `db:"version"`
}

// Get is one invoice, with what may be done with it today.
func (s Service) Get(ctx context.Context, db page.Querier, id uuid.UUID) (Invoice, error) {
	rows, err := db.Query(ctx, `
		select id, reference, job_id, job_number, job_reference, customer_id, customer_name, property_label, status, subtotal, tax, total,
		       paid, balance, line_count, sent_on, due_date, due_on, reissued_as_id, viewed_at,
		       delivery, delivery_warning, delivery_failure, version
		  from invoice_list where id = $1`, id)
	if err != nil {
		return Invoice{}, err
	}
	r, err := pgx.CollectExactlyOneRow(rows, pgx.RowToStructByName[detailRow])
	if errors.Is(err, pgx.ErrNoRows) {
		return Invoice{}, problem.NotFound(NotFound)
	}
	if err != nil {
		return Invoice{}, err
	}
	today, err := s.today()
	if err != nil {
		return Invoice{}, err
	}
	status := InvoiceStatus(r.Status)
	if status == InvoiceStatusSent && overdue(r.DueDate, today) {
		status = InvoiceStatusOverdue
	}
	draft := status == InvoiceStatusDraft
	open := status == InvoiceStatusSent || status == InvoiceStatusOverdue
	title := fmt.Sprintf("Invoice %s", r.Reference)
	if draft {
		title = "Draft invoice for job " + r.JobReference
	}
	return Invoice{ID: r.ID, Title: title, Reference: r.Reference, JobID: r.JobID, JobReference: r.JobReference,
		CustomerID: r.CustomerID, CustomerName: r.CustomerName, PropertyLabel: r.PropertyLabel, Status: status,
		Subtotal: r.Subtotal, Tax: r.Tax, Total: r.Total, Paid: r.Paid, Balance: r.Balance, LineCount: r.LineCount,
		SentOn: r.SentOn, DueOn: r.DueOn, ReissuedAsID: r.ReissuedAsID, ViewedAt: r.ViewedAt,
		Delivery: r.Delivery, DeliveryWarning: r.DeliveryWarning, DeliveryFailure: r.DeliveryFailure,
		CanEdit: draft, CanSend: draft && r.LineCount > 0, CanResend: open || status == InvoiceStatusPaid, CanVoid: open && r.Paid.MinorUnits == 0,
		CanReissue: status == InvoiceStatusVoid && r.ReissuedAsID == nil, CanPay: open, Version: r.Version}, nil
}

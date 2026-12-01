package estimates

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/jwcarman/roux/authn"
	"github.com/jwcarman/roux/mail"
	"github.com/jwcarman/roux/money"
	"github.com/jwcarman/roux/page"
	"github.com/jwcarman/roux/problem"
	"github.com/jwcarman/roux/sms"

	"plumbing/internal/customers"
	"plumbing/internal/jobs"
	"plumbing/internal/pricebook"
)

// What the estimates' refusals say.
const (
	NotFound        = "No such estimate"
	LineNotFound    = "No such line"
	NotTheirs       = "Not one of this customer's properties"
	OnlyADraft      = "Only a draft estimate's lines change"
	NeedsALine      = "An estimate needs a line before it is sent"
	OnlySent        = "Only a sent estimate is accepted or declined"
	ExpiredOnPrefix = "This estimate expired on "
)

// Service is the estimates' operations; it implements the contract's Handlers (handlers.go).
type Service struct {
	Clock        func() time.Time
	Organization orgContext
	// TaxRate is the percentage a new estimate copies ("7.25").
	TaxRate string
	// Mail sends the estimate to its customer (Kit.Mail).
	Mail *mail.Mailer
	// SMS texts the estimate's link to a customer who takes texts (Kit.SMS).
	SMS *sms.Texter
}

// header is what the rules need to know of an estimate, read under a lock.
type header struct {
	state     string
	expiresOn *time.Time
}

func lock(ctx context.Context, tx pgx.Tx, id uuid.UUID) (header, error) {
	var h header
	err := tx.QueryRow(ctx, `select state, expires_on from estimate where id = $1 for update`, id).Scan(&h.state, &h.expiresOn)
	if errors.Is(err, pgx.ErrNoRows) {
		return header{}, problem.NotFound(NotFound)
	}
	return h, err
}

func (s Service) today() (time.Time, error) {
	return time.Parse(time.DateOnly, s.Organization().Today)
}

// Create makes a draft estimate for a customer at one of their properties.
func (s Service) Create(ctx context.Context, tx pgx.Tx, caller *authn.Principal, customer, property uuid.UUID) (uuid.UUID, error) {
	if _, err := customers.Get(ctx, tx, customer); err != nil {
		return uuid.Nil, err
	}
	var theirs bool
	if err := tx.QueryRow(ctx, `select exists (select 1 from property where id = $1 and customer_id = $2)`, property, customer).
		Scan(&theirs); err != nil {
		return uuid.Nil, err
	}
	if !theirs {
		return uuid.Nil, problem.InvalidField("propertyId", NotTheirs)
	}
	var id uuid.UUID
	err := tx.QueryRow(ctx, `
		insert into estimate (customer_id, property_id, currency, tax_rate, created_at, created_by, modified_at, modified_by)
		values ($1, $2, $3, $4::numeric, $5, $6, $5, $6) returning id`,
		customer, property, *s.Organization().Currency, s.TaxRate, s.Clock(), caller.IdentityID).Scan(&id)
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
func (s Service) AddLine(ctx context.Context, tx pgx.Tx, caller *authn.Principal, estimate uuid.UUID, l Line) error {
	h, err := lock(ctx, tx, estimate)
	if err != nil {
		return err
	}
	if h.state != "draft" {
		return problem.Conflict(OnlyADraft)
	}
	if _, err := tx.Exec(ctx, `
		insert into estimate_line (estimate_id, position, price_item_id, name, description, unit_price_minor_units, quantity, taxable)
		values ($1, (select coalesce(max(position), 0) + 1 from estimate_line where estimate_id = $1), $2, $3, $4, $5, $6, $7)`,
		estimate, l.PriceItem, l.Name, l.Description, l.UnitPrice.MinorUnits, l.Quantity, l.Taxable); err != nil {
		return err
	}
	return s.touch(ctx, tx, caller, estimate)
}

// AddFromPriceBook adds a line copied from an active price book item.
func (s Service) AddFromPriceBook(ctx context.Context, tx pgx.Tx, caller *authn.Principal, estimate, item uuid.UUID, quantity int64) error {
	it, err := pricebook.Offered(ctx, tx, "priceItemId", item)
	if err != nil {
		return err
	}
	return s.AddLine(ctx, tx, caller, estimate, Line{PriceItem: &it.ID, Name: it.Name, Description: it.Description,
		UnitPrice: it.Price, Quantity: quantity, Taxable: it.Taxable})
}

// RemoveLineOf removes a draft's line, answering its estimate.
func (s Service) RemoveLineOf(ctx context.Context, tx pgx.Tx, caller *authn.Principal, line uuid.UUID) (uuid.UUID, error) {
	var estimate uuid.UUID
	err := tx.QueryRow(ctx, `select estimate_id from estimate_line where id = $1`, line).Scan(&estimate)
	if errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, problem.NotFound(LineNotFound)
	}
	if err != nil {
		return uuid.Nil, err
	}
	h, err := lock(ctx, tx, estimate)
	if err != nil {
		return uuid.Nil, err
	}
	if h.state != "draft" {
		return uuid.Nil, problem.Conflict(OnlyADraft)
	}
	if _, err := tx.Exec(ctx, `delete from estimate_line where id = $1`, line); err != nil {
		return uuid.Nil, err
	}
	return estimate, s.touch(ctx, tx, caller, estimate)
}

// Send fixes a draft that has a line, and emails the customer its link; it stands through ExpiresAfterDays after
// today. A customer with no email address is refused.
func (s Service) Send(ctx context.Context, tx pgx.Tx, caller *authn.Principal, id uuid.UUID) error {
	h, err := lock(ctx, tx, id)
	if err != nil {
		return err
	}
	if h.state != "draft" {
		return problem.Conflict("This estimate is sent already")
	}
	var count int
	if err := tx.QueryRow(ctx, `select count(*) from estimate_line where estimate_id = $1`, id).Scan(&count); err != nil {
		return err
	}
	if count == 0 {
		return problem.Conflict(NeedsALine)
	}
	today, err := s.today()
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `update estimate set state = 'sent', sent_at = $2, expires_on = $3 where id = $1`,
		id, s.Clock(), today.AddDate(0, 0, ExpiresAfterDays))
	if err != nil {
		return err
	}
	if err := s.email(ctx, tx, id); err != nil {
		return err
	}
	return s.touch(ctx, tx, caller, id)
}

// Decision is how a sent estimate is settled: accepted, signed by the customer's typed name when they accept
// it by its link, or declined, with their reason if they give one.
type Decision struct {
	Accepted bool
	SignedBy *string
	Reason   *string
}

// Decide accepts or declines a sent estimate that has not expired. Accepting makes its job. caller is nil when the
// customer decides by the estimate's emailed link.
func (s Service) Decide(ctx context.Context, tx pgx.Tx, caller *authn.Principal, id uuid.UUID, d Decision) error {
	h, err := lock(ctx, tx, id)
	if err != nil {
		return err
	}
	if h.state != "sent" {
		return problem.Conflict(OnlySent)
	}
	today, err := s.today()
	if err != nil {
		return err
	}
	if expired(h.expiresOn, today) {
		return problem.Conflict(ExpiredOnPrefix + h.expiresOn.Format(time.DateOnly))
	}
	state := "declined"
	if d.Accepted {
		state = "accepted"
	}
	if _, err := tx.Exec(ctx, `update estimate set state = $2, decided_at = $3, decline_reason = $4, signed_by = $5 where id = $1`,
		id, state, s.Clock(), d.Reason, d.SignedBy); err != nil {
		return err
	}
	if d.Accepted {
		// Accepting sells the work: its job waits to be scheduled.
		if _, err := jobs.FromEstimate(ctx, tx, caller, id, s.Clock()); err != nil {
			return err
		}
	}
	return s.touch(ctx, tx, caller, id)
}

func expired(expiresOn *time.Time, today time.Time) bool {
	return expiresOn != nil && today.After(*expiresOn)
}

func (s Service) touch(ctx context.Context, tx pgx.Tx, caller *authn.Principal, id uuid.UUID) error {
	_, err := tx.Exec(ctx, `update estimate set version = version + 1, modified_at = $2, modified_by = $3 where id = $1`,
		id, s.Clock(), jobs.By(caller))
	return err
}

// detailRow is estimate_list's row as the estimate lookup reads it.
type detailRow struct {
	ID              uuid.UUID         `db:"id"`
	Number          int64             `db:"number"`
	CustomerID      uuid.UUID         `db:"customer_id"`
	CustomerName    string            `db:"customer_name"`
	PropertyLabel   string            `db:"property_label"`
	Status          string            `db:"status"`
	Subtotal        money.Money       `db:"subtotal"`
	Tax             money.Money       `db:"tax"`
	Total           money.Money       `db:"total"`
	TaxRate         float64           `db:"tax_rate"`
	LineCount       int64             `db:"line_count"`
	ExpiresDate     *time.Time        `db:"expires_date"`
	ExpiresOn       *string           `db:"expires_on"`
	DeclineReason   *string           `db:"decline_reason"`
	SignedBy        *string           `db:"signed_by"`
	ViewedAt        *time.Time        `db:"viewed_at"`
	Delivery        *EstimateDelivery `db:"delivery"`
	DeliveryWarning *string           `db:"delivery_warning"`
	DeliveryFailure *string           `db:"delivery_failure"`
	Version         int64             `db:"version"`
}

// Get is one estimate, with what may be done with it today.
func (s Service) Get(ctx context.Context, db page.Querier, id uuid.UUID) (Estimate, error) {
	rows, err := db.Query(ctx, `
		select id, number, customer_id, customer_name, property_label, status, subtotal, tax, total, tax_rate::float8 as tax_rate,
		       line_count, expires_date, expires_on, decline_reason, signed_by, viewed_at,
		       delivery, delivery_warning, delivery_failure, version
		  from estimate_list where id = $1`, id)
	if err != nil {
		return Estimate{}, err
	}
	r, err := pgx.CollectExactlyOneRow(rows, pgx.RowToStructByName[detailRow])
	if errors.Is(err, pgx.ErrNoRows) {
		return Estimate{}, problem.NotFound(NotFound)
	}
	if err != nil {
		return Estimate{}, err
	}
	today, err := s.today()
	if err != nil {
		return Estimate{}, err
	}
	status := EstimateStatus(r.Status)
	if status == EstimateStatusSent && expired(r.ExpiresDate, today) {
		status = EstimateStatusExpired
	}
	draft := status == EstimateStatusDraft
	return Estimate{ID: r.ID, Number: r.Number, Title: fmt.Sprintf("Estimate %d", r.Number), CustomerID: r.CustomerID, CustomerName: r.CustomerName,
		PropertyLabel: r.PropertyLabel, Status: status, Subtotal: r.Subtotal, Tax: r.Tax, Total: r.Total,
		TaxRate: r.TaxRate, LineCount: r.LineCount, ExpiresOn: r.ExpiresOn, DeclineReason: r.DeclineReason,
		SignedBy: r.SignedBy, ViewedAt: r.ViewedAt,
		Delivery: r.Delivery, DeliveryWarning: r.DeliveryWarning, DeliveryFailure: r.DeliveryFailure, CanEdit: draft, CanSend: draft && r.LineCount > 0,
		CanResend: status == EstimateStatusSent, CanDecide: status == EstimateStatusSent, Version: r.Version}, nil
}

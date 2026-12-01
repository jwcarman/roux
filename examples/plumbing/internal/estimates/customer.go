package estimates

import (
	"context"
	"embed"
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/jwcarman/roux/app"
	"github.com/jwcarman/roux/authn"
	"github.com/jwcarman/roux/links"
	"github.com/jwcarman/roux/mail"
	"github.com/jwcarman/roux/money"
	"github.com/jwcarman/roux/outbox"
	"github.com/jwcarman/roux/page"
	"github.com/jwcarman/roux/problem"
	"github.com/jwcarman/roux/sms"

	"plumbing/internal/customers"
)

// What the customer sees and does, by the link the estimate's email carries: no sign-in.

// LinkKind is the kind of link an estimate's email carries (links.Issue).
const LinkKind = "estimate"

//go:embed emails
var emails embed.FS

//go:embed texts
var texts embed.FS

// SentText is what the estimate-sent text says.
type SentText struct {
	Number string // "1042"
	Link   string
}

var estimateTexted = sms.Define(texts, "estimate-sent", SentText{Number: "1042", Link: "https://example.test/customer/estimate/t"})

// SentEmail is what the estimate-sent email says.
type SentEmail struct {
	CustomerName string
	Title        string // "Estimate 1042"
	Property     string
	Total        string // "$1,234.00"
	ExpiresOn    string // "December 31, 2026"
	Link         string
}

var estimateSent = mail.Define(emails, "estimate-sent", SentEmail{
	CustomerName: "Dana Diaz", Title: "Estimate 1042", Property: "12 Elm St, Columbus", Total: "$1,234.00",
	ExpiresOn: "December 31, 2026", Link: "https://example.test/customer/estimate/t",
})

// longDate is how an email writes a day.
const longDate = "January 2, 2006"

// email issues the estimate's link, revoking any before it, and emails it to the customer, and texts it when they
// take texts, once the transaction commits. A customer with no way to reach is refused, naming them, and the
// refusal rolls the link back.
func (s Service) email(ctx context.Context, tx pgx.Tx, id uuid.UUID) error {
	var (
		number   int64
		customer uuid.UUID
		property string
		total    money.Money
		expires  time.Time
	)
	err := tx.QueryRow(ctx, `
		select e.number, e.customer_id, l.property_label, l.total, e.expires_on
		  from estimate e join estimate_list l on l.id = e.id
		 where e.id = $1`, id).Scan(&number, &customer, &property, &total, &expires)
	if err != nil {
		return err
	}
	to, err := customers.ContactOf(ctx, tx, customer)
	if err != nil {
		return err
	}
	token, err := links.Issue(ctx, tx, s.Clock(), LinkKind, id)
	if err != nil {
		return err
	}
	link := app.PublicURL() + "/customer/estimate/" + token
	about := outbox.About{Kind: LinkKind, ID: id}
	return to.Send(func(address string) error {
		return estimateSent.Send(ctx, tx, s.Mail, address, about, SentEmail{
			CustomerName: to.Name, Title: fmt.Sprintf("Estimate %d", number), Property: property,
			Total: total.Format(s.Organization().Locale), ExpiresOn: expires.Format(longDate), Link: link,
		})
	}, func(phone string) error {
		return estimateTexted.Send(ctx, tx, s.SMS, phone, about, SentText{Number: fmt.Sprint(number), Link: link})
	})
}

// Resend emails a sent estimate that has not expired again, with a new link: the one before stops working.
func (s Service) Resend(ctx context.Context, tx pgx.Tx, caller *authn.Principal, id uuid.UUID) error {
	h, err := lock(ctx, tx, id)
	if err != nil {
		return err
	}
	if h.state != "sent" {
		return problem.Conflict(OnlySentResend)
	}
	today, err := s.today()
	if err != nil {
		return err
	}
	if expired(h.expiresOn, today) {
		return problem.Conflict(ExpiredOnPrefix + h.expiresOn.Format(time.DateOnly))
	}
	if err := s.email(ctx, tx, id); err != nil {
		return err
	}
	return s.touch(ctx, tx, caller, id)
}

// OnlySentResend refuses to resend an estimate that is not waiting on the customer.
const OnlySentResend = "Only a sent estimate that is waiting on the customer is sent again"

// day is a moment's date in the organization's zone, yyyy-mm-dd.
func (s Service) day(at time.Time) (string, error) {
	zone, err := time.LoadLocation(s.Organization().TimeZone)
	if err != nil {
		return "", err
	}
	return at.In(zone).Format(time.DateOnly), nil
}

// customerRow is estimate_list's row as the customer's page reads it.
type customerRow struct {
	ID            uuid.UUID   `db:"id"`
	Number        int64       `db:"number"`
	CustomerName  string      `db:"customer_name"`
	PropertyLabel string      `db:"property_label"`
	Status        string      `db:"status"`
	Subtotal      money.Money `db:"subtotal"`
	Tax           money.Money `db:"tax"`
	Total         money.Money `db:"total"`
	TaxRate       float64     `db:"tax_rate"`
	ExpiresDate   time.Time   `db:"expires_date"`
	SentAt        time.Time   `db:"sent_at"`
	DecidedAt     *time.Time  `db:"decided_at"`
	SignedBy      *string     `db:"signed_by"`
	DeclineReason *string     `db:"decline_reason"`
}

// ForCustomer is the estimate a link opens, as its customer sees it. Once it has expired, still open, the
// link stops working: a 410 that says when it expired.
func (s Service) ForCustomer(ctx context.Context, db page.Querier, id uuid.UUID) (CustomerEstimate, error) {
	rows, err := db.Query(ctx, `
		select id, number, customer_name, property_label, status, subtotal, tax, total, tax_rate::float8 as tax_rate,
		       expires_date, sent_at, decided_at, signed_by, decline_reason
		  from estimate_list where id = $1`, id)
	if err != nil {
		return CustomerEstimate{}, err
	}
	r, err := pgx.CollectExactlyOneRow(rows, pgx.RowToStructByName[customerRow])
	if errors.Is(err, pgx.ErrNoRows) {
		return CustomerEstimate{}, problem.New(http.StatusGone, NotFound)
	}
	if err != nil {
		return CustomerEstimate{}, err
	}
	today, err := s.today()
	if err != nil {
		return CustomerEstimate{}, err
	}
	open := r.Status == string(EstimateStatusSent)
	if open && today.After(r.ExpiresDate) {
		return CustomerEstimate{}, problem.New(http.StatusGone,
			ExpiredOnPrefix+r.ExpiresDate.Format(longDate)+": ask us for a new one")
	}
	sent, err := s.day(r.SentAt)
	if err != nil {
		return CustomerEstimate{}, err
	}
	out := CustomerEstimate{ID: r.ID, Title: fmt.Sprintf("Estimate %d", r.Number), CustomerName: r.CustomerName,
		PropertyLabel: r.PropertyLabel, Status: CustomerEstimateStatusOpen, SentOn: sent,
		ExpiresOn: r.ExpiresDate.Format(time.DateOnly), Subtotal: r.Subtotal, Tax: r.Tax, Total: r.Total, TaxRate: r.TaxRate,
		SignedBy: r.SignedBy, DeclineReason: r.DeclineReason, CanDecide: open}
	switch r.Status {
	case string(EstimateStatusAccepted):
		out.Status = CustomerEstimateStatusAccepted
	case string(EstimateStatusDeclined):
		out.Status = CustomerEstimateStatusDeclined
	}
	if r.DecidedAt != nil {
		decided, err := s.day(*r.DecidedAt)
		if err != nil {
			return CustomerEstimate{}, err
		}
		out.DecidedOn = &decided
	}
	return out, nil
}

func (s Service) CustomerEstimate(ctx context.Context, db page.Querier, link links.Link) (CustomerEstimate, error) {
	return s.ForCustomer(ctx, db, link.Subject)
}

func (s Service) CustomerEstimateLines(ctx context.Context, db page.Querier, link links.Link, req page.Request) (page.Page[EstimateLineRow], error) {
	return lines.Page(ctx, db, req, "", page.Where("estimate_id = ?", link.Subject))
}

// Validate is customerAcceptEstimate's own rules, after the contract's (a name of at most 100 characters): none.
func (a CustomerAcceptEstimate) Validate() (CustomerAcceptEstimate, error) { return a, nil }

func (s Service) CustomerAcceptEstimate(ctx context.Context, tx pgx.Tx, link links.Link, in CustomerAcceptEstimate) (EstimateChanged, error) {
	return EstimateChanged{ID: link.Subject}, s.Decide(ctx, tx, nil, link.Subject, Decision{Accepted: true, SignedBy: &in.SignedBy})
}

// Validate is customerDeclineEstimate's own rules, after the contract's: none.
func (a CustomerDeclineEstimate) Validate() (CustomerDeclineEstimate, error) { return a, nil }

func (s Service) CustomerDeclineEstimate(ctx context.Context, tx pgx.Tx, link links.Link, in CustomerDeclineEstimate) (EstimateChanged, error) {
	return EstimateChanged{ID: link.Subject}, s.Decide(ctx, tx, nil, link.Subject, Decision{Reason: in.Reason})
}

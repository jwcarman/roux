package invoices

import (
	"context"
	"embed"
	"errors"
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

// What the customer sees by the link the invoice's email carries: no sign-in.

// LinkKind is the kind of link an invoice's email carries (links.Issue).
const LinkKind = "invoice"

// OnlySentResend refuses to resend a draft or a void invoice.
const OnlySentResend = "Only a sent invoice is sent again"

//go:embed emails
var emails embed.FS

// SentEmail is what the invoice-sent email says.
type SentEmail struct {
	CustomerName string
	Title        string // "Invoice INV-0042"
	Property     string
	Balance      string // what is still owed: "$1,234.00"
	DueOn        string // "December 31, 2026"
	Link         string
}

//go:embed texts
var texts embed.FS

// SentText is what the invoice-sent text says.
type SentText struct {
	Number string // "INV-0042"
	Total  string // what is still owed: "$1,234.00"
	Link   string
}

var invoiceTexted = sms.Define(texts, "invoice-sent", SentText{
	Number: "INV-0042", Total: "$1,234.00", Link: "https://example.test/customer/invoice/t",
})

var invoiceSent = mail.Define(emails, "invoice-sent", SentEmail{
	CustomerName: "Dana Diaz", Title: "Invoice INV-0042", Property: "12 Elm St, Columbus", Balance: "$1,234.00",
	DueOn: "December 31, 2026", Link: "https://example.test/customer/invoice/t",
})

// longDate is how an email writes a day.
const longDate = "January 2, 2006"

// email issues the invoice's link, revoking any before it, and emails it to the customer, and texts it when they
// take texts, once the transaction commits. A customer with no way to reach is refused, naming them, and the
// refusal rolls the link back.
func (s Service) email(ctx context.Context, tx pgx.Tx, id uuid.UUID) error {
	var (
		reference, property string
		customer            uuid.UUID
		balance             money.Money
		due                 time.Time
	)
	err := tx.QueryRow(ctx, `
		select l.reference, l.customer_id, l.property_label, l.balance, l.due_date
		  from invoice_list l
		 where l.id = $1`, id).Scan(&reference, &customer, &property, &balance, &due)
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
	link := app.PublicURL() + "/customer/invoice/" + token
	about := outbox.About{Kind: LinkKind, ID: id}
	owed := balance.Format(s.Organization().Locale)
	return to.Send(func(address string) error {
		return invoiceSent.Send(ctx, tx, s.Mail, address, about, SentEmail{
			CustomerName: to.Name, Title: "Invoice " + reference, Property: property, Balance: owed,
			DueOn: due.Format(longDate), Link: link,
		})
	}, func(phone string) error {
		return invoiceTexted.Send(ctx, tx, s.SMS, phone, about, SentText{Number: reference, Total: owed, Link: link})
	})
}

// Resend emails a sent invoice again, paid or not, with a new link: the one before stops working.
func (s Service) Resend(ctx context.Context, tx pgx.Tx, caller *authn.Principal, id uuid.UUID) error {
	h, err := lock(ctx, tx, id)
	if err != nil {
		return err
	}
	if h.state != "sent" {
		return problem.Conflict(OnlySentResend)
	}
	if err := s.email(ctx, tx, id); err != nil {
		return err
	}
	return s.touch(ctx, tx, caller, id)
}

// customerRow is invoice_list's row as the customer's page reads it.
type customerRow struct {
	ID            uuid.UUID   `db:"id"`
	Reference     string      `db:"reference"`
	CustomerName  string      `db:"customer_name"`
	PropertyLabel string      `db:"property_label"`
	Status        string      `db:"status"`
	Subtotal      money.Money `db:"subtotal"`
	Tax           money.Money `db:"tax"`
	Total         money.Money `db:"total"`
	Paid          money.Money `db:"paid"`
	Balance       money.Money `db:"balance"`
	TaxRate       float64     `db:"tax_rate"`
	SentOn        string      `db:"sent_on"`
	DueDate       time.Time   `db:"due_date"`
	DueOn         string      `db:"due_on"`
}

// ForCustomer is the invoice a link opens, as its customer sees it: due, overdue once its due day has passed
// unpaid, or paid. A void invoice's link was revoked, so it never gets here; a draft has no link.
func (s Service) ForCustomer(ctx context.Context, db page.Querier, id uuid.UUID) (CustomerInvoice, error) {
	rows, err := db.Query(ctx, `
		select id, reference, customer_name, property_label, status, subtotal, tax, total, paid, balance,
		       tax_rate::float8 as tax_rate, sent_on, due_date, due_on
		  from invoice_list where id = $1 and status in ('Sent', 'Paid')`, id)
	if err != nil {
		return CustomerInvoice{}, err
	}
	r, err := pgx.CollectExactlyOneRow(rows, pgx.RowToStructByName[customerRow])
	if errors.Is(err, pgx.ErrNoRows) {
		return CustomerInvoice{}, problem.New(http.StatusGone, NotFound)
	}
	if err != nil {
		return CustomerInvoice{}, err
	}
	today, err := s.today()
	if err != nil {
		return CustomerInvoice{}, err
	}
	status := CustomerInvoiceStatusDue
	switch {
	case r.Status == string(InvoiceStatusPaid):
		status = CustomerInvoiceStatusPaid
	case overdue(&r.DueDate, today):
		status = CustomerInvoiceStatusOverdue
	}
	return CustomerInvoice{ID: r.ID, Title: "Invoice " + r.Reference, CustomerName: r.CustomerName, PropertyLabel: r.PropertyLabel,
		Status: status, SentOn: r.SentOn, DueOn: r.DueOn, Subtotal: r.Subtotal, Tax: r.Tax, Total: r.Total, Paid: r.Paid,
		Balance: r.Balance, TaxRate: r.TaxRate}, nil
}

func (s Service) CustomerInvoice(ctx context.Context, db page.Querier, link links.Link) (CustomerInvoice, error) {
	return s.ForCustomer(ctx, db, link.Subject)
}

func (Service) CustomerInvoiceLines(ctx context.Context, db page.Querier, link links.Link, req page.Request) (page.Page[InvoiceLineRow], error) {
	return lines.Page(ctx, db, req, "", page.Where("invoice_id = ?", link.Subject))
}

func (Service) CustomerPayments(ctx context.Context, db page.Querier, link links.Link, req page.Request) (page.Page[PaymentRow], error) {
	return payments.Page(ctx, db, req, "", page.Where("invoice_id = ?", link.Subject))
}

// Validate is resendInvoice's own rules: none.
func (a ResendInvoice) Validate() (ResendInvoice, error) { return a, nil }

func (s Service) ResendInvoice(ctx context.Context, tx pgx.Tx, caller *authn.Principal, in ResendInvoice) (InvoiceChanged, error) {
	return InvoiceChanged(in), s.Resend(ctx, tx, caller, in.ID)
}

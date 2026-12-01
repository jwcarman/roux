// Package invoices is what a done job is billed. A draft copies its estimate's lines, and the owner may add or remove
// lines while it is one. Sending fixes it, gives it the next number in sequence (INV-0001, no gaps among sent
// invoices) and a due date DueAfterDays later; a sent invoice is overdue after that with a balance left. A mistake is
// voided, kept with its number, and reissued as a new draft. Payments are recorded against a sent invoice, never more
// than its balance; it is paid when the balance is zero. Its endpoints are invoices.contract.json's.
package invoices

import (
	"context"
	"embed"
	"time"

	"github.com/jwcarman/roux/app"
	"github.com/jwcarman/roux/cqrs"
	"github.com/jwcarman/roux/organization"
	"github.com/jwcarman/roux/page"
	"github.com/jwcarman/roux/pgdb"
)

//go:embed migrations/*.sql
var migrations embed.FS

// DueAfterDays is how long a customer has to pay: an invoice is due this many days after the day it is sent, in the
// organization's zone, and overdue the day after.
const DueAfterDays = 30

// Module is the invoices feature: its tables and its endpoints.
type Module struct {
	// Clock is the time changes are stamped with; time.Now when nil.
	Clock func() time.Time
}

func (Module) Name() string { return "invoices" }

func (Module) Migrations() []pgdb.Migration {
	return []pgdb.Migration{{Name: "invoices", FS: migrations, Dir: "migrations",
		After: []string{"roux-users", "roux-links", "roux-outbox", "app-roles", "customers", "pricebook", "estimates", "jobs"}}}
}

func (m Module) Mount(_ context.Context, k *app.Kit) error {
	now := m.Clock
	if now == nil {
		now = time.Now
	}
	cqrs.Mount(k, Endpoints(Service{Clock: now, Organization: k.Organization, Mail: k.Mail, SMS: k.SMS})...)
	return nil
}

// list is the invoices query's paginator over invoice_list. Drafts have no number, so by number they come last.
var list = page.New(page.ListConfig[InvoicesSort, InvoiceRow]{
	From: "invoice_list",
	Sorts: map[InvoicesSort][]page.Term{
		InvoicesSortNumber:   {page.By("number"), page.By("job_number")},
		InvoicesSortCustomer: {page.By("lower(customer_name)"), page.By("number")},
		InvoicesSortDue:      {page.By("due_date"), page.By("number")},
		InvoicesSortBalance:  {page.By("balance_minor_units"), page.By("number")},
	},
	DefaultSort: InvoicesSortNumber,
	Search:      []page.Field{page.Contains("reference"), page.Contains("customer_name"), page.Contains("property_label")},
})

// lines is the invoiceLines query's paginator, in the order they were added.
var lines = page.New(page.ListConfig[InvoiceLinesSort, InvoiceLineRow]{
	From:        "invoice_line_list",
	Sorts:       map[InvoiceLinesSort][]page.Term{InvoiceLinesSortPosition: {page.By("position")}},
	DefaultSort: InvoiceLinesSortPosition,
})

// payments is the payments query's paginator, by the day paid, then the order recorded.
var payments = page.New(page.ListConfig[PaymentsSort, PaymentRow]{
	From:        "payment_list",
	Sorts:       map[PaymentsSort][]page.Term{PaymentsSortPaidOn: {page.By("paid_date"), page.By("created_at")}},
	DefaultSort: PaymentsSortPaidOn,
})

// ready is the readyToInvoice query's paginator: done jobs with no invoice standing, by when they were done.
var ready = page.New(page.ListConfig[ReadyToInvoiceSort, ReadyJobRow]{
	From:        "ready_to_invoice",
	Sorts:       map[ReadyToInvoiceSort][]page.Term{ReadyToInvoiceSortDone: {page.By("done_at"), page.By("reference")}},
	DefaultSort: ReadyToInvoiceSortDone,
})

// orgContext is the organization as roux serves it.
type orgContext = func() organization.Context

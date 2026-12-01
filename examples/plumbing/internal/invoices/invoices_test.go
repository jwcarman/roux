package invoices_test

import (
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/jwcarman/roux/authn/authntest"
	"github.com/jwcarman/roux/cqrs"
	"github.com/jwcarman/roux/money"
	"github.com/jwcarman/roux/rouxtest"

	"plumbing/internal/customers"
	"plumbing/internal/estimates"
	"plumbing/internal/invoices"
	"plumbing/internal/jobs"
	"plumbing/internal/pricebook"
)

// fx is the invoices over a fresh schema, with what makes them: a customer, a price book, estimates accepted into
// jobs, and Rosa to do them. Olive (OWNER), Rosa (PLUMBER) and Pat (USER) are signed in; the organization is the
// Kit's (UTC, USD), its tax 7.25%, and the clock starts at 3pm on Tuesday 1 December 2026.
type fx struct {
	*rouxtest.App
	olive, rosa                       uuid.UUID
	owner, rosaB, pat                 *authntest.Browser
	customer, property, rebuild, call string
}

func setup(t *testing.T) *fx {
	t.Helper()
	a := rouxtest.New(t, "invoices")
	a.Role("USER")
	a.Role("PLUMBER")
	a.Migrate(cqrs.Module{}.Migrations()...)
	a.Migrate(customers.Module{}.Migrations()...)
	a.Migrate(pricebook.Module{}.Migrations()...)
	a.Migrate(estimates.Module{}.Migrations()...)
	a.Migrate(jobs.Module{}.Migrations()...)
	a.Migrate(invoices.Module{}.Migrations()...)
	a.At(time.Date(2026, 12, 1, 15, 0, 0, 0, time.UTC))
	k := a.Kit()
	cqrs.Mount(k, customers.Endpoints(customers.Service{Clock: a.Clock.Now})...)
	cqrs.Mount(k, pricebook.Endpoints(pricebook.Service{Clock: a.Clock.Now, Locale: func() string { return "en-US" }})...)
	cqrs.Mount(k, estimates.Endpoints(estimates.Service{Clock: a.Clock.Now, Organization: k.Organization, TaxRate: "7.25", Mail: k.Mail, SMS: k.SMS})...)
	cqrs.Mount(k, jobs.Endpoints(jobs.Service{Clock: a.Clock.Now, Organization: k.Organization})...)
	cqrs.Mount(k, invoices.Endpoints(invoices.Service{Clock: a.Clock.Now, Organization: k.Organization, Mail: k.Mail, SMS: k.SMS})...)
	a.Serve()
	f := &fx{App: a, olive: a.Person("Olive Owner", "OWNER"), rosa: a.Person("Rosa Diaz", "PLUMBER")}
	f.signIn()
	f.pat = a.SignedIn(a.Person("Pat Office", "USER"))
	f.customer = f.id(t, "/api/commands/addCustomer", map[string]any{"name": "Dana Diaz", "email": "dana@example.com", "address": "12 Elm St",
		"city": "Columbus", "postalCode": "43215"})
	var choices customers.PropertyChoices
	f.owner.Get("/api/queries/propertyChoices?customerId="+f.customer).Want(t, 200, "choices").Decode(t, &choices)
	f.property = choices.Properties[0].Value.String()
	f.rebuild = f.id(t, "/api/commands/addPriceItem", map[string]any{"name": "Toilet rebuild", "price": usd(16500), "taxable": true})
	f.call = f.id(t, "/api/commands/addPriceItem", map[string]any{"name": "Service call", "price": usd(8900), "taxable": false})
	return f
}

func (f *fx) signIn() { f.owner, f.rosaB = f.SignedIn(f.olive), f.SignedIn(f.rosa) }

// at moves the clock and signs everyone in again: a session from earlier has ended.
func (f *fx) at(when time.Time) {
	f.At(when)
	f.signIn()
}

func usd(cents int64) map[string]any { return map[string]any{"minorUnits": cents, "currency": "USD"} }

// id posts a command as the owner and answers its result's id.
func (f *fx) id(t *testing.T, path string, body map[string]any) string {
	t.Helper()
	return f.owner.Post(path, body).Want(t, 200, path).JSON(t)["result"].(map[string]any)["id"].(string)
}

// sold is a job from an estimate accepted now: a toilet rebuild ($165, taxed) and two service calls ($89 each, not).
func (f *fx) sold(t *testing.T) string {
	t.Helper()
	estimate := f.id(t, "/api/commands/createEstimate", map[string]any{"customerId": f.customer, "propertyId": f.property})
	f.owner.Post("/api/commands/addPriceBookLine", map[string]any{"estimateId": estimate, "priceItemId": f.rebuild, "quantity": 1}).
		Want(t, 200, "rebuild")
	f.owner.Post("/api/commands/addPriceBookLine", map[string]any{"estimateId": estimate, "priceItemId": f.call, "quantity": 2}).
		Want(t, 200, "calls")
	f.owner.Post("/api/commands/sendEstimate", map[string]any{"id": estimate}).Want(t, 200, "send")
	f.owner.Post("/api/commands/acceptEstimate", map[string]any{"id": estimate}).Want(t, 200, "accept")
	var pg struct{ Data []jobs.JobRow }
	f.owner.Get("/api/queries/jobs?status=toSchedule&sortBy=NUMBER&sortDirection=DESC").Want(t, 200, "jobs").Decode(t, &pg)
	return pg.Data[0].ID.String()
}

// done is a sold job Rosa did today: on site the hour up to now, the clock left where it was.
func (f *fx) done(t *testing.T) string {
	t.Helper()
	job := f.sold(t)
	f.owner.Post("/api/commands/scheduleJob", map[string]any{"id": job, "day": f.today(), "at": "09:00", "length": "1h",
		"plumberId": f.rosa, "version": 0}).Want(t, 200, "schedule")
	f.rosaB.Post("/api/commands/markArrived", map[string]any{"id": job, "at": f.Clock.Now().Add(-time.Hour)}).
		Want(t, 200, "arrive")
	f.rosaB.Post("/api/commands/markDone", map[string]any{"id": job}).Want(t, 200, "done")
	return job
}

func (f *fx) today() string { return f.Clock.Now().UTC().Format(time.DateOnly) }

func (f *fx) invoice(t *testing.T, job string) string {
	t.Helper()
	return f.id(t, "/api/commands/createInvoice", map[string]any{"jobId": job})
}

func (f *fx) get(t *testing.T, id string) invoices.Invoice {
	t.Helper()
	var i invoices.Invoice
	f.owner.Get("/api/queries/invoice?id="+id).Want(t, 200, "invoice").Decode(t, &i)
	return i
}

func (f *fx) list(t *testing.T, query string) []invoices.InvoiceRow {
	t.Helper()
	var pg struct{ Data []invoices.InvoiceRow }
	f.owner.Get("/api/queries/invoices"+query).Want(t, 200, "invoices").Decode(t, &pg)
	return pg.Data
}

func (f *fx) ready(t *testing.T) []invoices.ReadyJobRow {
	t.Helper()
	var pg struct{ Data []invoices.ReadyJobRow }
	f.owner.Get("/api/queries/readyToInvoice").Want(t, 200, "ready").Decode(t, &pg)
	return pg.Data
}

func (f *fx) send(t *testing.T, id string) {
	t.Helper()
	f.owner.Post("/api/commands/sendInvoice", map[string]any{"id": id}).Want(t, 200, "send")
}

func (f *fx) pay(t *testing.T, id string, cents int64, on string) {
	t.Helper()
	f.owner.Post("/api/commands/recordPayment", map[string]any{"invoiceId": id, "amount": usd(cents), "paidOn": on,
		"method": "Check"}).Want(t, 200, "pay")
}

// refused posts a command expecting a 400 on one field with the message.
func refused(t *testing.T, b *authntest.Browser, path string, body map[string]any, field, message string) {
	t.Helper()
	got := b.Post("/api/commands/"+path, body).Want(t, 400, path+" "+field).JSON(t)
	errs := got["errors"].([]any)
	if e := errs[0].(map[string]any); len(errs) != 1 || e["field"] != field || e["message"] != message {
		t.Errorf("%s: %v", path, got)
	}
}

// conflict posts a command as the owner expecting a 409 that says detail.
func (f *fx) conflict(t *testing.T, path string, body map[string]any, detail string) {
	t.Helper()
	if got := f.owner.Post("/api/commands/"+path, body).Want(t, 409, path).JSON(t)["detail"]; got != detail {
		t.Errorf("%s: %q, want %q", path, got, detail)
	}
}

func cents(m money.Money) int64 { return m.MinorUnits }

func TestADoneJobsInvoiceCopiesItsEstimate(t *testing.T) {
	f := setup(t)
	waiting := f.sold(t)
	job := f.done(t)
	if r := f.ready(t); len(r) != 1 || r[0].ID.String() != job || r[0].Reference != "2002" ||
		r[0].Work != "Toilet rebuild, 2 × Service call" || r[0].CustomerName != "Dana Diaz" {
		t.Fatalf("ready %+v", r)
	}
	f.conflict(t, "createInvoice", map[string]any{"jobId": waiting}, invoices.JobNotDone)
	f.owner.Post("/api/commands/createInvoice", map[string]any{"jobId": uuid.NewString()}).Want(t, 404, "an unknown job")

	id := f.invoice(t, job)
	i := f.get(t, id)
	// $165 + 2 × $89 = $343; tax is 7.25% of the taxed $165, $11.96 to the cent.
	if i.Title != "Draft invoice for job 2002" || i.Reference != "Draft" || i.Status != invoices.InvoiceStatusDraft ||
		cents(i.Subtotal) != 34300 || cents(i.Tax) != 1196 || cents(i.Total) != 35496 || cents(i.Balance) != 35496 ||
		i.LineCount != 2 || i.SentOn != nil || i.DueOn != nil || !i.CanEdit || !i.CanSend || i.CanPay || i.CanVoid ||
		i.CanReissue || i.JobReference != "2002" {
		t.Fatalf("draft %+v", i)
	}
	var lines struct{ Data []invoices.InvoiceLineRow }
	f.owner.Get("/api/queries/invoiceLines?invoiceId="+id).Want(t, 200, "lines").Decode(t, &lines)
	if len(lines.Data) != 2 || lines.Data[0].Name != "Toilet rebuild" || lines.Data[1].Quantity != 2 ||
		cents(lines.Data[1].Amount) != 17800 || !lines.Data[0].CanRemove {
		t.Fatalf("lines %+v", lines.Data)
	}
	if r := f.ready(t); len(r) != 0 {
		t.Fatalf("ready after %+v", r)
	}
	f.conflict(t, "createInvoice", map[string]any{"jobId": job}, invoices.JobInvoiced)
	f.owner.Get("/api/queries/invoice?id="+uuid.NewString()).Want(t, 404, "an unknown invoice")
}

func TestADraftsLinesChangeAndASentInvoicesDoNot(t *testing.T) {
	f := setup(t)
	id := f.invoice(t, f.done(t))
	f.owner.Post("/api/commands/addInvoiceCustomLine", map[string]any{"invoiceId": id, "name": "Wax ring",
		"unitPrice": usd(1250), "quantity": 1, "taxable": true}).Want(t, 200, "custom")
	f.owner.Post("/api/commands/addInvoicePriceBookLine", map[string]any{"invoiceId": id, "priceItemId": f.call,
		"quantity": 1}).Want(t, 200, "price book")
	var lines struct{ Data []invoices.InvoiceLineRow }
	f.owner.Get("/api/queries/invoiceLines?invoiceId="+id).Want(t, 200, "lines").Decode(t, &lines)
	if len(lines.Data) != 4 || lines.Data[2].Name != "Wax ring" || lines.Data[3].Name != "Service call" {
		t.Fatalf("lines %+v", lines.Data)
	}
	f.owner.Post("/api/commands/removeInvoiceLine", map[string]any{"id": lines.Data[3].ID}).Want(t, 200, "remove")
	// $343 + $12.50 = $355.50; tax 7.25% of $177.50 is $12.87 (12.86875, rounded once).
	if i := f.get(t, id); cents(i.Subtotal) != 35550 || cents(i.Tax) != 1287 || i.LineCount != 3 {
		t.Fatalf("after %+v", i)
	}
	f.send(t, id)
	f.conflict(t, "addInvoiceCustomLine", map[string]any{"invoiceId": id, "name": "More", "unitPrice": usd(100),
		"quantity": 1}, invoices.OnlyADraft)
	f.conflict(t, "addInvoicePriceBookLine", map[string]any{"invoiceId": id, "priceItemId": f.call, "quantity": 1},
		invoices.OnlyADraft)
	f.conflict(t, "removeInvoiceLine", map[string]any{"id": lines.Data[0].ID}, invoices.OnlyADraft)
	f.conflict(t, "sendInvoice", map[string]any{"id": id}, invoices.SentAlready)
	f.owner.Post("/api/commands/removeInvoiceLine", map[string]any{"id": uuid.NewString()}).Want(t, 404, "an unknown line")
}

func TestSendingNumbersInvoicesInSequenceWithNoGaps(t *testing.T) {
	f := setup(t)
	first, second, empty := f.invoice(t, f.done(t)), f.invoice(t, f.done(t)), f.invoice(t, f.done(t))
	var lines struct{ Data []invoices.InvoiceLineRow }
	f.owner.Get("/api/queries/invoiceLines?invoiceId="+empty).Want(t, 200, "lines").Decode(t, &lines)
	for _, l := range lines.Data {
		f.owner.Post("/api/commands/removeInvoiceLine", map[string]any{"id": l.ID}).Want(t, 200, "remove")
	}
	if i := f.get(t, empty); i.CanSend {
		t.Fatalf("an empty draft may be sent: %+v", i)
	}

	f.send(t, second)
	// A refused sending gives no number away.
	f.conflict(t, "sendInvoice", map[string]any{"id": empty}, invoices.NeedsALine)
	f.send(t, first)

	a, b := f.get(t, first), f.get(t, second)
	if b.Reference != "INV-0001" || a.Reference != "INV-0002" || a.Title != "Invoice INV-0002" ||
		a.Status != invoices.InvoiceStatusSent || *a.SentOn != "2026-12-01" || *a.DueOn != "2026-12-31" ||
		a.CanEdit || a.CanSend || !a.CanPay || !a.CanVoid {
		t.Fatalf("sent %+v %+v", a, b)
	}
	rows := f.list(t, "?sortBy=NUMBER&sortDirection=ASC")
	if len(rows) != 3 || rows[0].Reference != "INV-0001" || rows[1].Reference != "INV-0002" || rows[2].Reference != "Draft" {
		t.Fatalf("rows %+v", rows)
	}
	if drafts := f.list(t, "?status=draft"); len(drafts) != 1 || drafts[0].ID.String() != empty {
		t.Fatalf("drafts %+v", drafts)
	}
}

func TestPaymentsAreRecordedUpToTheBalance(t *testing.T) {
	f := setup(t)
	id := f.invoice(t, f.done(t))
	f.conflict(t, "recordPayment", map[string]any{"invoiceId": id, "amount": usd(100), "paidOn": "2026-12-01",
		"method": "Cash"}, invoices.OnlySentIsPaid)
	f.send(t, id)
	body := func(c int64, on string) map[string]any {
		return map[string]any{"invoiceId": id, "amount": usd(c), "paidOn": on, "method": "Cash"}
	}
	refused(t, f.owner, "recordPayment", body(0, "2026-12-01"), "amount", money.MustBeMoreThanZero)
	refused(t, f.owner, "recordPayment", body(35497, "2026-12-01"), "amount", invoices.MoreThanBalance+"$354.96")
	refused(t, f.owner, "recordPayment", body(100, "2026-12-02"), "paidOn", invoices.NotInTheFuture)
	refused(t, f.owner, "recordPayment", body(100, "2026-11-30"), "paidOn", invoices.NotBeforeSentPrefix+"2026-12-01")
	f.owner.Post("/api/commands/recordPayment", map[string]any{"invoiceId": id, "amount": usd(100), "paidOn": "2026-12-01",
		"method": "Bitcoin"}).Want(t, 400, "a method not offered")
	f.owner.Post("/api/commands/recordPayment", body(100, "2026-12-01")).Want(t, 200, "cash")

	f.at(time.Date(2026, 12, 5, 15, 0, 0, 0, time.UTC))
	f.pay(t, id, 15396, "2026-12-04")
	if i := f.get(t, id); cents(i.Paid) != 15496 || cents(i.Balance) != 20000 || i.Status != invoices.InvoiceStatusSent ||
		i.CanVoid || !i.CanPay {
		t.Fatalf("part paid %+v", i)
	}
	f.pay(t, id, 20000, "2026-12-05")
	i := f.get(t, id)
	if cents(i.Balance) != 0 || i.Status != invoices.InvoiceStatusPaid || i.CanPay || i.CanVoid {
		t.Fatalf("paid %+v", i)
	}
	f.conflict(t, "recordPayment", body(1, "2026-12-05"), invoices.PaidInFull)

	var paid struct{ Data []invoices.PaymentRow }
	f.owner.Get("/api/queries/payments?invoiceId="+id).Want(t, 200, "payments").Decode(t, &paid)
	if len(paid.Data) != 3 || paid.Data[0].PaidOn != "2026-12-01" || paid.Data[0].Method != "Cash" ||
		paid.Data[1].Method != "Check" || cents(paid.Data[2].Amount) != 20000 {
		t.Fatalf("payments %+v", paid.Data)
	}
	if rows := f.list(t, "?status=paid"); len(rows) != 1 || rows[0].Status != invoices.InvoiceRowStatusPaid {
		t.Fatalf("paid rows %+v", rows)
	}
}

func TestAnUnpaidInvoicePastItsDueDayIsOverdue(t *testing.T) {
	f := setup(t)
	late, paid := f.invoice(t, f.done(t)), f.invoice(t, f.done(t))
	f.send(t, late)
	f.send(t, paid)
	f.pay(t, paid, 35496, "2026-12-01")

	f.at(time.Date(2026, 12, 31, 15, 0, 0, 0, time.UTC))
	if i := f.get(t, late); i.Status != invoices.InvoiceStatusSent {
		t.Fatalf("on its due day %+v", i)
	}
	if rows := f.list(t, "?status=sent"); len(rows) != 1 || rows[0].ID.String() != late {
		t.Fatalf("sent on the due day %+v", rows)
	}
	f.at(time.Date(2027, 1, 1, 15, 0, 0, 0, time.UTC))
	if i := f.get(t, late); i.Status != invoices.InvoiceStatusOverdue || !i.CanPay {
		t.Fatalf("a day late %+v", i)
	}
	if i := f.get(t, paid); i.Status != invoices.InvoiceStatusPaid {
		t.Fatalf("paid %+v", i)
	}
	if rows := f.list(t, "?status=overdue"); len(rows) != 1 || rows[0].ID.String() != late ||
		rows[0].Status != invoices.InvoiceRowStatusOverdue {
		t.Fatalf("overdue rows %+v", rows)
	}
	if rows := f.list(t, "?status=sent"); len(rows) != 0 {
		t.Fatalf("sent rows %+v", rows)
	}
	if rows := f.list(t, ""); len(rows) != 2 {
		t.Fatalf("all rows %+v", rows)
	}
}

func TestAVoidInvoiceKeepsItsNumberAndIsReissued(t *testing.T) {
	f := setup(t)
	job := f.done(t)
	id := f.invoice(t, job)
	f.conflict(t, "voidInvoice", map[string]any{"id": id}, invoices.OnlySentIsVoided)
	f.conflict(t, "reissueInvoice", map[string]any{"id": id}, invoices.OnlyVoidReissued)
	f.owner.Post("/api/commands/addInvoiceCustomLine", map[string]any{"invoiceId": id, "name": "Wax ring",
		"unitPrice": usd(1250), "quantity": 1}).Want(t, 200, "custom")
	f.send(t, id)
	f.owner.Post("/api/commands/voidInvoice", map[string]any{"id": id}).Want(t, 200, "void")
	v := f.get(t, id)
	if v.Status != invoices.InvoiceStatusVoid || v.Reference != "INV-0001" || v.CanPay || v.CanVoid || !v.CanReissue {
		t.Fatalf("void %+v", v)
	}
	if r := f.ready(t); len(r) != 1 || r[0].ID.String() != job {
		t.Fatalf("ready after voiding %+v", r)
	}

	reissue := f.id(t, "/api/commands/reissueInvoice", map[string]any{"id": id})
	n := f.get(t, reissue)
	if n.Status != invoices.InvoiceStatusDraft || n.LineCount != 3 || cents(n.Subtotal) != 35550 || n.JobID.String() != job {
		t.Fatalf("reissue %+v", n)
	}
	if v := f.get(t, id); v.ReissuedAsID == nil || v.ReissuedAsID.String() != reissue || v.CanReissue {
		t.Fatalf("void after reissue %+v", v)
	}
	f.conflict(t, "reissueInvoice", map[string]any{"id": id}, invoices.ReissuedAlready)
	f.send(t, reissue)
	if n := f.get(t, reissue); n.Reference != "INV-0002" {
		t.Fatalf("reissue sent %+v", n)
	}
	f.pay(t, reissue, 100, "2026-12-01")
	f.conflict(t, "voidInvoice", map[string]any{"id": reissue}, invoices.HasPayments)
	if rows := f.list(t, "?status=void"); len(rows) != 1 || rows[0].Status != invoices.InvoiceRowStatusVoid {
		t.Fatalf("void rows %+v", rows)
	}
}

func TestOnlyTheOwnerSeesAndMakesInvoices(t *testing.T) {
	f := setup(t)
	job := f.done(t)
	id := f.invoice(t, job)
	for _, b := range []*authntest.Browser{f.pat, f.rosaB} {
		b.Get("/api/queries/invoices").Want(t, 403, "list")
		b.Get("/api/queries/invoice?id="+id).Want(t, 403, "one")
		b.Get("/api/queries/readyToInvoice").Want(t, 403, "ready")
		b.Get("/api/queries/invoiceSummary").Want(t, 403, "summary")
		b.Get("/api/queries/payments?invoiceId="+id).Want(t, 403, "payments")
		b.Post("/api/commands/sendInvoice", map[string]any{"id": id}).Want(t, 403, "send")
		b.Post("/api/commands/createInvoice", map[string]any{"jobId": job}).Want(t, 403, "create")
	}
	f.owner.Get("/api/queries/invoiceLines?invoiceId="+uuid.NewString()).Want(t, 404, "an unknown invoice's lines")
	f.owner.Get("/api/queries/payments?invoiceId="+uuid.NewString()).Want(t, 404, "an unknown invoice's payments")
}

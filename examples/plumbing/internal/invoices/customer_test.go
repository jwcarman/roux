package invoices_test

import (
	"context"
	"regexp"
	"strings"
	"testing"
	"time"

	"plumbing/internal/invoices"
)

var invoiceLink = regexp.MustCompile(`/customer/invoice/([A-Za-z0-9_-]+)`)

// sentInvoice is a done job's invoice, sent, and the token its email carries.
func (f *fx) sentInvoice(t *testing.T) (string, string) {
	t.Helper()
	id := f.invoice(t, f.done(t))
	f.owner.Post("/api/commands/sendInvoice", map[string]any{"id": id}).Want(t, 200, "send")
	return id, f.lastToken(t)
}

// lastToken is the invoice link's token in the last email sent.
func (f *fx) lastToken(t *testing.T) string {
	t.Helper()
	sent := f.Emails()
	m := invoiceLink.FindStringSubmatch(sent[len(sent)-1].Text)
	if m == nil {
		t.Fatalf("the last email has no invoice link: %s", sent[len(sent)-1].Text)
	}
	return m[1]
}

func (f *fx) customerView(t *testing.T, token string) invoices.CustomerInvoice {
	t.Helper()
	var i invoices.CustomerInvoice
	f.Browser().Get("/api/queries/customerInvoice?token="+token).Want(t, 200, "the customer's invoice").Decode(t, &i)
	return i
}

func TestSendingEmailsTheCustomerALinkToTheirInvoice(t *testing.T) {
	f := setup(t)
	_, token := f.sentInvoice(t)

	sent := f.Emails()
	last := sent[len(sent)-1]
	if last.To != "dana@example.com" || last.Subject != "Invoice INV-0001 from Test App: $354.96 due December 31, 2026" {
		t.Fatalf("email to %s: %q", last.To, last.Subject)
	}
	if !strings.Contains(last.Text, "http://localhost:8080/customer/invoice/"+token) || !strings.Contains(last.HTML, "12 Elm St, Columbus") {
		t.Fatalf("the email:\n%s", last.Text)
	}
}

func TestTheCustomerSeesWhatTheyOweAndWhatTheyPaid(t *testing.T) {
	f := setup(t)
	id, token := f.sentInvoice(t)
	f.owner.Post("/api/commands/recordPayment", map[string]any{"invoiceId": id, "amount": usd(10000), "paidOn": f.today(), "method": "Check"}).
		Want(t, 200, "pay part")

	i := f.customerView(t, token)
	if i.Title != "Invoice INV-0001" || i.Status != invoices.CustomerInvoiceStatusDue || i.SentOn != "2026-12-01" || i.DueOn != "2026-12-31" ||
		i.Total.MinorUnits != 35496 || i.Paid.MinorUnits != 10000 || i.Balance.MinorUnits != 25496 || i.TaxRate != 7.25 {
		t.Fatalf("the customer's view %+v", i)
	}
	var lines struct{ Data []invoices.InvoiceLineRow }
	f.Browser().Get("/api/queries/customerInvoiceLines?token="+token).Want(t, 200, "lines").Decode(t, &lines)
	var paid struct{ Data []invoices.PaymentRow }
	f.Browser().Get("/api/queries/customerPayments?token="+token).Want(t, 200, "payments").Decode(t, &paid)
	if len(lines.Data) != 2 || len(paid.Data) != 1 || paid.Data[0].Method != "Check" {
		t.Fatalf("lines %+v, payments %+v", lines.Data, paid.Data)
	}
	if got := f.get(t, id).ViewedAt; got == nil || !got.Equal(f.Clock.Now()) {
		t.Fatalf("viewed at %v", got)
	}

	f.owner.Post("/api/commands/recordPayment", map[string]any{"invoiceId": id, "amount": usd(25496), "paidOn": f.today(), "method": "Card"}).
		Want(t, 200, "pay the rest")
	if i := f.customerView(t, token); i.Status != invoices.CustomerInvoiceStatusPaid || i.Balance.MinorUnits != 0 {
		t.Fatalf("paid %+v", i)
	}
	if !f.get(t, id).CanResend {
		t.Fatal("a paid invoice may be sent again, as a copy")
	}
}

func TestAnUnpaidInvoicePastItsDueDayIsOverdueToTheCustomer(t *testing.T) {
	f := setup(t)
	_, token := f.sentInvoice(t)
	f.at(time.Date(2027, 1, 1, 9, 0, 0, 0, time.UTC))
	if i := f.customerView(t, token); i.Status != invoices.CustomerInvoiceStatusOverdue {
		t.Fatalf("after its due day %+v", i)
	}
}

func TestVoidingAnInvoiceStopsItsLink(t *testing.T) {
	f := setup(t)
	id, token := f.sentInvoice(t)
	f.owner.Post("/api/commands/voidInvoice", map[string]any{"id": id}).Want(t, 200, "void")
	f.Browser().Get("/api/queries/customerInvoice?token="+token).Want(t, 410, "no longer works")
	f.Browser().Get("/api/queries/customerInvoiceLines?token="+token).Want(t, 410, "no longer works")
	f.owner.Post("/api/commands/resendInvoice", map[string]any{"id": id}).Want(t, 409, invoices.OnlySentResend)
}

func TestResendingAnInvoiceMakesANewLinkAndTheOldOneStops(t *testing.T) {
	f := setup(t)
	id, first := f.sentInvoice(t)
	f.owner.Post("/api/commands/resendInvoice", map[string]any{"id": id}).Want(t, 200, "resend")
	second := f.lastToken(t)
	if second == first {
		t.Fatal("the same link was sent again")
	}
	f.Browser().Get("/api/queries/customerInvoice?token="+first).Want(t, 410, "no longer works")
	f.customerView(t, second)
}

func TestAnInvoiceIsNotSentToACustomerWithNoEmailAddress(t *testing.T) {
	f := setup(t)
	id := f.invoice(t, f.done(t))
	if _, err := f.Pool.Exec(context.Background(), `update customer set email = null`); err != nil {
		t.Fatal(err)
	}
	f.owner.Post("/api/commands/sendInvoice", map[string]any{"id": id}).Want(t, 409,
		"Dana Diaz has no email address or phone for texts: add one on their page, then send")
	if i := f.get(t, id); i.Status != invoices.InvoiceStatusDraft || i.Reference != "Draft" {
		t.Fatalf("still a draft, unnumbered: %+v", i)
	}
}

func TestAnInvoiceIsTextedToACustomerWhoTakesTexts(t *testing.T) {
	f := setup(t)
	id := f.invoice(t, f.done(t))
	if _, err := f.Pool.Exec(context.Background(), `update customer set phone = '614-555-0142', send_texts = true`); err != nil {
		t.Fatal(err)
	}
	f.owner.Post("/api/commands/sendInvoice", map[string]any{"id": id}).Want(t, 200, "send")
	token := f.lastToken(t)
	texts := f.Texts()
	if len(texts) != 1 || texts[0].To != "+16145550142" ||
		texts[0].Body != "Test App: invoice INV-0001 for $354.96: http://localhost:8080/customer/invoice/"+token {
		t.Fatalf("texts %+v", texts)
	}
}

func TestAnInvoiceToACustomerWhoRepliedStopIsOnlyEmailed(t *testing.T) {
	f := setup(t)
	id := f.invoice(t, f.done(t))
	if _, err := f.Pool.Exec(context.Background(), `update customer set phone = '614-555-0142', send_texts = true`); err != nil {
		t.Fatal(err)
	}
	f.TextIn("+16145550142", "STOP")
	f.owner.Post("/api/commands/sendInvoice", map[string]any{"id": id}).Want(t, 200, "send")
	if len(f.Texts()) != 0 || len(f.Emails()) == 0 {
		t.Fatalf("%d emails, %d texts", len(f.Emails()), len(f.Texts()))
	}
}

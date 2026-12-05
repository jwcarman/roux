package invoices_test

import (
	"testing"
	"time"

	"plumbing/internal/invoices"
)

func TestTheSummaryChartsMoneyByMonthAndWhatIsOwedByAge(t *testing.T) {
	f := setup(t)
	// Sent 1 December: one paid in part, one voided (not invoiced), one left unpaid.
	part, void, unpaid := f.invoice(t, f.done(t)), f.invoice(t, f.done(t)), f.invoice(t, f.done(t))
	for _, id := range []string{part, void, unpaid} {
		f.send(t, id)
	}
	f.owner.Post("/api/commands/voidInvoice", map[string]any{"id": void}).Want(t, 200, "void")
	f.pay(t, part, 10000, "2026-12-01")
	// Sent 10 February: not yet due on 15 February.
	f.at(time.Date(2027, 2, 10, 15, 0, 0, 0, time.UTC))
	fresh := f.invoice(t, f.done(t))
	f.send(t, fresh)
	f.at(time.Date(2027, 2, 15, 15, 0, 0, 0, time.UTC))

	var s invoices.InvoiceSummary
	f.owner.Get("/api/queries/invoiceSummary").Want(t, 200, "summary").Decode(t, &s)
	if len(s.Months) != invoices.SummaryMonths || s.Months[0].Month != "2026-09" || s.Months[5].Month != "2027-02" {
		t.Fatalf("months %+v", s.Months)
	}
	dec, feb := s.Months[3], s.Months[5]
	if dec.Month != "2026-12" || cents(dec.Invoiced) != 2*35496 || cents(dec.Paid) != 10000 ||
		cents(feb.Invoiced) != 35496 || cents(feb.Paid) != 0 || cents(s.Months[4].Invoiced) != 0 {
		t.Fatalf("months %+v", s.Months)
	}
	// Due 31 December, 46 days late on 15 February: both December balances are 31–60 days.
	want := map[string]int64{"Not due": 35496, "1–30 days": 0, "31–60 days": 35496 - 10000 + 35496, "Over 60 days": 0}
	if len(s.Ages) != 4 || s.Ages[0].Age != "Not due" || s.Ages[3].Age != "Over 60 days" {
		t.Fatalf("ages %+v", s.Ages)
	}
	for _, a := range s.Ages {
		if cents(a.Owed) != want[a.Age] {
			t.Errorf("%s: %d, want %d", a.Age, cents(a.Owed), want[a.Age])
		}
	}
	if cents(s.Owed) != 35496*3-10000 || cents(s.Overdue) != 35496*2-10000 || !s.AnyOverdue {
		t.Fatalf("owed %+v overdue %+v any %v", s.Owed, s.Overdue, s.AnyOverdue)
	}
}

func TestTheSummarySaysNothingIsOverdueWhenNothingIs(t *testing.T) {
	f := setup(t)
	f.send(t, f.invoice(t, f.done(t)))

	var s invoices.InvoiceSummary
	f.owner.Get("/api/queries/invoiceSummary").Want(t, 200, "summary").Decode(t, &s)
	if cents(s.Owed) != 35496 || cents(s.Overdue) != 0 || s.AnyOverdue {
		t.Fatalf("owed %+v overdue %+v any %v", s.Owed, s.Overdue, s.AnyOverdue)
	}
}

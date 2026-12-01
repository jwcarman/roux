package estimates_test

import (
	"testing"
	"time"

	"github.com/jwcarman/roux/money"

	"plumbing/internal/estimates"
)

// at moves the clock and signs the owner in again: a session from another month has ended (or not
// yet begun).
func (f *fx) at(when time.Time) {
	f.At(when)
	f.owner = f.SignedIn(f.olive)
}

func TestTheSummaryChartsSixMonthsOfSentWonAndLost(t *testing.T) {
	f := setup(t)
	// October: sent and accepted. November: sent and declined. December: sent, still open, and a draft.
	f.at(time.Date(2026, 10, 15, 15, 0, 0, 0, time.UTC))
	won := f.draft(t)
	f.line(t, won, f.taxable, 1)
	f.owner.Post("/api/commands/sendEstimate", map[string]any{"id": won}).Want(t, 200, "send")
	f.owner.Post("/api/commands/acceptEstimate", map[string]any{"id": won}).Want(t, 200, "accept")
	f.at(time.Date(2026, 11, 20, 15, 0, 0, 0, time.UTC))
	lost := f.draft(t)
	f.line(t, lost, f.untaxed, 1)
	f.owner.Post("/api/commands/sendEstimate", map[string]any{"id": lost}).Want(t, 200, "send")
	f.owner.Post("/api/commands/declineEstimate", map[string]any{"id": lost}).Want(t, 200, "decline")
	f.at(time.Date(2026, 12, 1, 15, 0, 0, 0, time.UTC))
	open := f.draft(t)
	f.line(t, open, f.taxable, 2)
	f.owner.Post("/api/commands/sendEstimate", map[string]any{"id": open}).Want(t, 200, "send")
	f.line(t, f.draft(t), f.taxable, 1)

	var s estimates.EstimateSummary
	f.owner.Get("/api/queries/estimateSummary").Want(t, 200, "summary").Decode(t, &s)

	usd := func(cents int64) money.Money { return money.Money{MinorUnits: cents, Currency: "USD"} }
	want := []estimates.EstimateMonth{
		{Month: "2026-07-01", Sent: usd(0), Won: usd(0), Lost: usd(0)},
		{Month: "2026-08-01", Sent: usd(0), Won: usd(0), Lost: usd(0)},
		{Month: "2026-09-01", Sent: usd(0), Won: usd(0), Lost: usd(0)},
		// $165.00 and 7.25% tax ($11.96).
		{Month: "2026-10-01", Sent: usd(17696), Won: usd(17696), Lost: usd(0)},
		{Month: "2026-11-01", Sent: usd(8900), Won: usd(0), Lost: usd(8900)},
		// $330.00 and $23.93 tax, rounded half away from zero.
		{Month: "2026-12-01", Sent: usd(35393), Won: usd(0), Lost: usd(0)},
	}
	if len(s.Months) != len(want) {
		t.Fatalf("months = %+v, want %+v", s.Months, want)
	}
	for i := range want {
		if s.Months[i] != want[i] {
			t.Errorf("month %d = %+v, want %+v", i, s.Months[i], want[i])
		}
	}
	if s.OpenCount != 1 || s.OpenValue != usd(35393) || s.WonValue != usd(17696) {
		t.Errorf("open %d %v, won %v; want 1 open at $353.93 and $176.96 won", s.OpenCount, s.OpenValue, s.WonValue)
	}
}

func TestASentEstimateStopsBeingOpenWhenItExpires(t *testing.T) {
	f := setup(t)
	id := f.draft(t)
	f.line(t, id, f.untaxed, 1)
	f.owner.Post("/api/commands/sendEstimate", map[string]any{"id": id}).Want(t, 200, "send")
	f.at(time.Date(2027, 1, 1, 15, 0, 0, 0, time.UTC))

	var s estimates.EstimateSummary
	f.owner.Get("/api/queries/estimateSummary").Want(t, 200, "summary").Decode(t, &s)
	if s.OpenCount != 0 || s.OpenValue.MinorUnits != 0 {
		t.Errorf("open %d %v, want none: it expired on Dec 31", s.OpenCount, s.OpenValue)
	}
	if s.Months[len(s.Months)-1].Month != "2027-01-01" || s.Months[len(s.Months)-2].Sent.MinorUnits != 8900 {
		t.Errorf("months = %+v, want December's $89.00 sent, ending in January", s.Months)
	}
}

func TestOnlyTheOwnerSeesTheSummary(t *testing.T) {
	f := setup(t)
	f.user.Get("/api/queries/estimateSummary").Want(t, 403, "summary")
}

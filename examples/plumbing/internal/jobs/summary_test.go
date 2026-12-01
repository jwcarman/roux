package jobs_test

import (
	"slices"
	"testing"

	"plumbing/internal/jobs"
)

func TestTheSummaryChartsTheWeeksAheadAndEachPlumbersHours(t *testing.T) {
	f := setup(t)
	done, booked, nextWeek, later, cancelled := f.sold(t), f.sold(t), f.sold(t), f.sold(t), f.sold(t)
	f.sold(t) // still to schedule: not booked
	f.schedule(t, done, "2026-12-01", "08:00", f.rosa)
	f.schedule(t, booked, "2026-12-05", "08:00", f.tom)
	f.schedule(t, nextWeek, "2026-12-06", "08:00", f.tom)
	f.schedule(t, later, "2027-01-10", "08:00", f.rosa) // past the six weeks charted
	f.schedule(t, cancelled, "2026-12-02", "08:00", f.rosa)
	f.owner.Post("/api/commands/cancelJob", map[string]any{"id": cancelled}).Want(t, 200, "cancel")
	f.rosaB.Post("/api/commands/markArrived", map[string]any{"id": done, "at": at(8, 0)}).Want(t, 200, "here")
	f.rosaB.Post("/api/commands/markDone", map[string]any{"id": done, "at": at(9, 45)}).Want(t, 200, "done")

	var s jobs.JobSummary
	f.owner.Get("/api/queries/jobSummary").Want(t, 200, "summary").Decode(t, &s)
	// Tuesday 1 December 2026; en-US weeks start on Sunday.
	want := []jobs.JobWeek{{Week: "2026-11-29", Booked: 2}, {Week: "2026-12-06", Booked: 1}, {Week: "2026-12-13"},
		{Week: "2026-12-20"}, {Week: "2026-12-27"}, {Week: "2027-01-03"}}
	if !slices.Equal(s.Weeks, want) {
		t.Fatalf("weeks %+v", s.Weeks)
	}
	if len(s.Plumbers) != 1 || s.Plumbers[0] != (jobs.PlumberHours{Name: "Rosa Diaz", Scheduled: 1.5, OnSite: 1.8}) {
		t.Fatalf("plumbers %+v", s.Plumbers)
	}
}

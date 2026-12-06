package jobs

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/jwcarman/roux/authn"
	"github.com/jwcarman/roux/page"
	"github.com/jwcarman/roux/users"
)

// The jobs' endpoints (jobs.contract.json): each is thin; the work is the service's.

// statuses is each status a jobs query may ask for, as the job table keeps it.
var statuses = map[JobsArgsStatus]string{
	JobsArgsStatusToSchedule: "to_schedule", JobsArgsStatusScheduled: "scheduled", JobsArgsStatusOnSite: "on_site",
	JobsArgsStatusDone: "done", JobsArgsStatusCancelled: "cancelled",
}

func (Service) Jobs(ctx context.Context, db page.Querier, _ *authn.Principal, req page.Request, search string, args JobsArgs) (page.Page[JobRow], error) {
	state := ""
	if args.Status != nil {
		state = statuses[*args.Status]
	}
	return list.Page(ctx, db, req, search,
		page.WhereIf(state != "", "state = ?", state),
		page.WhereIf(args.From != nil, "day_date >= ?", args.From),
		page.WhereIf(args.To != nil, "day_date <= ?", args.To),
		// A calendar shows the work booked, not what was called off.
		page.WhereIf(state == "" && (args.From != nil || args.To != nil), "state <> ?", "cancelled"))
}

// MyJobs is the caller's work today, and any job they are still at from an earlier day.
func (s Service) MyJobs(ctx context.Context, db page.Querier, caller *authn.Principal, req page.Request) (page.Page[MyJobRow], error) {
	today, err := s.today()
	if err != nil {
		return page.Page[MyJobRow]{}, err
	}
	return mine.Page(ctx, db, req, "",
		page.Where("plumber_id = ?", caller.IdentityID),
		page.Where("(day_date = ? and state = any(?) or state = ?)", today, []string{"scheduled", "on_site", "done"}, "on_site"))
}

func (s Service) Job(ctx context.Context, db page.Querier, _ *authn.Principal, args JobArgs) (Job, error) {
	return s.Get(ctx, db, args.ID)
}

func (s Service) MyJob(ctx context.Context, db page.Querier, caller *authn.Principal, args MyJobArgs) (MyJob, error) {
	return s.Mine(ctx, db, caller, args.ID)
}

// Plumbers is who a job may go to: every active member who does the work.
func (s Service) Plumbers(ctx context.Context, db page.Querier, _ *authn.Principal) (Plumbers, error) {
	members, err := users.ActiveMembersWith(ctx, db, s.Roles, JobsWork)
	if err != nil {
		return Plumbers{}, err
	}
	people := make([]PlumberChoice, len(members))
	for i, m := range members {
		people[i] = PlumberChoice{Value: m.ID, Label: m.Name}
	}
	return Plumbers{People: people}, nil
}

func (s Service) JobSummary(ctx context.Context, db page.Querier, _ *authn.Principal) (JobSummary, error) {
	return s.Summary(ctx, db)
}

// Validate is scheduleJob's own rules, after the contract's: none (today or later needs the organization's today).
func (a ScheduleJob) Validate() (ScheduleJob, error) { return a, nil }

func (s Service) ScheduleJob(ctx context.Context, tx pgx.Tx, caller *authn.Principal, in ScheduleJob) (JobChanged, error) {
	return JobChanged{ID: in.ID}, s.Schedule(ctx, tx, caller, in)
}

// Validate is cancelJob's own rules: none.
func (a CancelJob) Validate() (CancelJob, error) { return a, nil }

func (s Service) CancelJob(ctx context.Context, tx pgx.Tx, caller *authn.Principal, in CancelJob) (JobChanged, error) {
	return JobChanged{ID: in.ID}, s.Cancel(ctx, tx, caller, in.ID, in.Reason)
}

// Validate is markArrived's own rules: none (not in the future needs the clock).
func (a MarkArrived) Validate() (MarkArrived, error) { return a, nil }

func (s Service) MarkArrived(ctx context.Context, tx pgx.Tx, caller *authn.Principal, in MarkArrived) (JobChanged, error) {
	return JobChanged{ID: in.ID}, s.Arrive(ctx, tx, caller, in.ID, in.At)
}

// Validate is markDone's own rules: none.
func (a MarkDone) Validate() (MarkDone, error) { return a, nil }

func (s Service) MarkDone(ctx context.Context, tx pgx.Tx, caller *authn.Principal, in MarkDone) (JobChanged, error) {
	return JobChanged{ID: in.ID}, s.Finish(ctx, tx, caller, in.ID, in.At)
}

// Validate is correctTimes's own rules: none.
func (a CorrectTimes) Validate() (CorrectTimes, error) { return a, nil }

func (s Service) CorrectTimes(ctx context.Context, tx pgx.Tx, caller *authn.Principal, in CorrectTimes) (JobChanged, error) {
	return JobChanged{ID: in.ID}, s.Correct(ctx, tx, caller, in)
}

// Validate is onMyWay's own rules: none (the contract's choice is the drive).
func (a OnMyWay) Validate() (OnMyWay, error) { return a, nil }

// drives is each drive a plumber may pick, in minutes.
var drives = map[OnMyWayMinutes]int{OnMyWayMinutes15: 15, OnMyWayMinutes30: 30, OnMyWayMinutes45: 45}

func (s Service) OnMyWay(ctx context.Context, tx pgx.Tx, caller *authn.Principal, in OnMyWay) (JobChanged, error) {
	return JobChanged{ID: in.ID}, s.SayOnMyWay(ctx, tx, caller, in.ID, drives[in.Minutes])
}

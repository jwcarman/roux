package jobs

import (
	"context"
	"embed"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/jwcarman/roux/authn"
	"github.com/jwcarman/roux/authz"
	"github.com/jwcarman/roux/outbox"
	"github.com/jwcarman/roux/page"
	"github.com/jwcarman/roux/problem"
	"github.com/jwcarman/roux/sms"
	"github.com/jwcarman/roux/users"

	"plumbing/internal/customers"
)

// What the jobs' refusals say.
const (
	NotFound          = "No such job"
	NotStarted        = "Only a job that hasn't started is scheduled or cancelled"
	NotScheduled      = "Only a scheduled job is arrived at"
	NotOnSite         = "Only a job you are at is done"
	NotDone           = "Only a done job's times are corrected"
	TodayOrLater      = "Must be today or later"
	NotInTheFuture    = "Must not be in the future"
	OnOrAfterPrefix   = "Must be on or after the job's day, "
	AfterTheArrival   = "Must be after the arrival"
	NoAcceptedForThat = "Only an accepted estimate makes a job"
	OnlyToday         = "Only a job scheduled for today, not yet started, is on the way"
	// NoTextsSuffix ends the refusal to text a customer who hasn't agreed to texts.
	NoTextsSuffix = " hasn't agreed to texts: call them instead"
	// RepliedStopSuffix ends the refusal to text a customer who replied STOP.
	RepliedStopSuffix = " replied STOP to texts: call them instead"
)

// BackDatedAfter is how long after the time claimed a check-in may be entered and still count as at the time; one
// entered later is back-dated, and the owner's view shows when it was entered.
const BackDatedAfter = 5 * time.Minute

// lengths is each length a job is scheduled for, in minutes.
var lengths = map[ScheduleJobLength]int{
	ScheduleJobLength30m: 30, ScheduleJobLength1h: 60, ScheduleJobLength1h30: 90, ScheduleJobLength2h: 120,
	ScheduleJobLength3h: 180, ScheduleJobLength4h: 240, ScheduleJobLength6h: 360, ScheduleJobLength8h: 480,
}

// Service is the jobs' operations; it implements the contract's Handlers (handlers.go).
type Service struct {
	Clock        func() time.Time
	Organization orgContext
	// SMS texts the customer that their plumber is on the way (Kit.SMS).
	SMS *sms.Texter
	// Roles is app.json's roles (Kit.Roles): who may do the work is whoever holds jobs.work.
	Roles authz.Roles
}

// header is what the rules need to know of a job, read under a lock.
type header struct {
	state     string
	day       *time.Time
	plumber   *uuid.UUID
	arrivedAt *time.Time
	version   int64
}

func lock(ctx context.Context, tx pgx.Tx, id uuid.UUID) (header, error) {
	var h header
	err := tx.QueryRow(ctx, `select state, day, plumber_id, arrived_at, version from job where id = $1 for update`, id).
		Scan(&h.state, &h.day, &h.plumber, &h.arrivedAt, &h.version)
	if errors.Is(err, pgx.ErrNoRows) {
		return header{}, problem.NotFound(NotFound)
	}
	return h, err
}

// lockAt locks a job the owner changes from the version they loaded: one changed since is a 409.
func lockAt(ctx context.Context, tx pgx.Tx, id uuid.UUID, version int64) (header, error) {
	h, err := lock(ctx, tx, id)
	if err == nil && h.version != version {
		return header{}, problem.StaleVersion()
	}
	return h, err
}

// lockMine locks a job assigned to the caller; anyone else's is no such job, so a plumber learns nothing of it.
func lockMine(ctx context.Context, tx pgx.Tx, caller *authn.Principal, id uuid.UUID) (header, error) {
	h, err := lock(ctx, tx, id)
	if err != nil {
		return header{}, err
	}
	if h.plumber == nil || *h.plumber != caller.IdentityID {
		return header{}, problem.NotFound(NotFound)
	}
	return h, nil
}

func (s Service) today() (time.Time, error) {
	return time.Parse(time.DateOnly, s.Organization().Today)
}

// dayStarts is the moment a day begins where the organization is.
func (s Service) dayStarts(day time.Time) (time.Time, error) {
	zone, err := time.LoadLocation(s.Organization().TimeZone)
	if err != nil {
		return time.Time{}, err
	}
	return time.Date(day.Year(), day.Month(), day.Day(), 0, 0, 0, 0, zone), nil
}

// By is who made a change, for a created_by or modified_by: the caller's identity, or nil (null) when
// there is no caller, the customer acting by an emailed link.
func By(caller *authn.Principal) *uuid.UUID {
	if caller == nil {
		return nil
	}
	return &caller.IdentityID
}

// FromEstimate makes the job an accepted estimate sells, waiting to be scheduled; caller is nil when the
// customer accepted it by its emailed link. The estimate's own rules (accepted once) keep it to one job; the
// table's unique estimate refuses a second.
func FromEstimate(ctx context.Context, tx pgx.Tx, caller *authn.Principal, estimate uuid.UUID, now time.Time) (uuid.UUID, error) {
	var id uuid.UUID
	err := tx.QueryRow(ctx, `
		insert into job (estimate_id, created_at, created_by, modified_at, modified_by)
		select e.id, $2, $3, $2, $3 from estimate e where e.id = $1 and e.state = 'accepted'
		returning id`, estimate, now, By(caller)).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, problem.Conflict(NoAcceptedForThat)
	}
	return id, err
}

// Schedule puts a job that hasn't started on a day, at a time, for a length, with a plumber: someone active who does
// the work (jobs.work). Scheduling again moves it.
func (s Service) Schedule(ctx context.Context, tx pgx.Tx, caller *authn.Principal, in ScheduleJob) error {
	h, err := lockAt(ctx, tx, in.ID, in.Version)
	if err != nil {
		return err
	}
	if h.state != "to_schedule" && h.state != "scheduled" {
		return problem.Conflict(NotStarted)
	}
	today, err := s.today()
	if err != nil {
		return err
	}
	if in.Day.Before(today) {
		return problem.InvalidField("day", TodayOrLater)
	}
	if err := users.MustBeActiveWith(ctx, tx, s.Roles, "plumberId", JobsWork, []uuid.UUID{in.PlumberID}); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `
		update job set state = 'scheduled', day = $2, at = $3::time, minutes = $4, plumber_id = $5 where id = $1`,
		in.ID, in.Day, in.At, lengths[in.Length], in.PlumberID); err != nil {
		return err
	}
	return s.touch(ctx, tx, caller, in.ID)
}

// Cancel calls off a job that hasn't started, keeping why.
func (s Service) Cancel(ctx context.Context, tx pgx.Tx, caller *authn.Principal, id uuid.UUID, reason *string) error {
	h, err := lock(ctx, tx, id)
	if err != nil {
		return err
	}
	if h.state != "to_schedule" && h.state != "scheduled" {
		return problem.Conflict(NotStarted)
	}
	if _, err := tx.Exec(ctx, `update job set state = 'cancelled', cancel_reason = $2 where id = $1`, id, reason); err != nil {
		return err
	}
	return s.touch(ctx, tx, caller, id)
}

// claimed is the time a check-in claims: now when none is given. It is refused on field when in the future or before
// the job's day began where the organization is.
func (s Service) claimed(field string, at *time.Time, day time.Time) (time.Time, error) {
	now := s.Clock()
	if at == nil {
		return now, nil
	}
	if at.After(now) {
		return time.Time{}, problem.InvalidField(field, NotInTheFuture)
	}
	starts, err := s.dayStarts(day)
	if err != nil {
		return time.Time{}, err
	}
	if at.Before(starts) {
		return time.Time{}, problem.InvalidField(field, OnOrAfterPrefix+day.Format(time.DateOnly))
	}
	return *at, nil
}

// Arrive is the caller's "I'm here" on their scheduled job: now, or an earlier time they claim.
func (s Service) Arrive(ctx context.Context, tx pgx.Tx, caller *authn.Principal, id uuid.UUID, at *time.Time) error {
	h, err := lockMine(ctx, tx, caller, id)
	if err != nil {
		return err
	}
	if h.state != "scheduled" {
		return problem.Conflict(NotScheduled)
	}
	when, err := s.claimed("at", at, *h.day)
	if err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `update job set state = 'on_site', arrived_at = $2, arrival_entered_at = $3 where id = $1`,
		id, when, s.Clock()); err != nil {
		return err
	}
	return s.touch(ctx, tx, caller, id)
}

// Finish is the caller's "I'm done" on the job they are at: now, or an earlier time after they arrived.
func (s Service) Finish(ctx context.Context, tx pgx.Tx, caller *authn.Principal, id uuid.UUID, at *time.Time) error {
	h, err := lockMine(ctx, tx, caller, id)
	if err != nil {
		return err
	}
	if h.state != "on_site" {
		return problem.Conflict(NotOnSite)
	}
	when, err := s.claimed("at", at, *h.day)
	if err != nil {
		return err
	}
	if !when.After(*h.arrivedAt) {
		return problem.InvalidField("at", AfterTheArrival)
	}
	if _, err := tx.Exec(ctx, `update job set state = 'done', done_at = $2, done_entered_at = $3 where id = $1`,
		id, when, s.Clock()); err != nil {
		return err
	}
	return s.touch(ctx, tx, caller, id)
}

// Correct sets a done job's times, as the owner knows them; both are entered now.
func (s Service) Correct(ctx context.Context, tx pgx.Tx, caller *authn.Principal, in CorrectTimes) error {
	h, err := lockAt(ctx, tx, in.ID, in.Version)
	if err != nil {
		return err
	}
	if h.state != "done" {
		return problem.Conflict(NotDone)
	}
	arrived, err := s.claimed("arrivedAt", &in.ArrivedAt, *h.day)
	if err != nil {
		return err
	}
	done, err := s.claimed("doneAt", &in.DoneAt, *h.day)
	if err != nil {
		return err
	}
	if !done.After(arrived) {
		return problem.InvalidField("doneAt", AfterTheArrival)
	}
	now := s.Clock()
	if _, err := tx.Exec(ctx, `
		update job set arrived_at = $2, arrival_entered_at = $4, done_at = $3, done_entered_at = $4 where id = $1`,
		in.ID, arrived, done, now); err != nil {
		return err
	}
	return s.touch(ctx, tx, caller, in.ID)
}

func (s Service) touch(ctx context.Context, tx pgx.Tx, caller *authn.Principal, id uuid.UUID) error {
	_, err := tx.Exec(ctx, `update job set version = version + 1, modified_at = $2, modified_by = $3 where id = $1`,
		id, s.Clock(), caller.IdentityID)
	return err
}

// detailRow is job_list's row as the job lookups read it.
type detailRow struct {
	ID               uuid.UUID  `db:"id"`
	Number           int64      `db:"number"`
	EstimateID       uuid.UUID  `db:"estimate_id"`
	EstimateNumber   int64      `db:"estimate_number"`
	CustomerID       uuid.UUID  `db:"customer_id"`
	CustomerName     string     `db:"customer_name"`
	CustomerPhone    *string    `db:"customer_phone"`
	CustomerTexts    bool       `db:"customer_takes_texts"`
	PropertyLabel    string     `db:"property_label"`
	PropertyNote     string     `db:"property_note"`
	Work             []string   `db:"work_lines"`
	State            string     `db:"state"`
	Status           string     `db:"status"`
	Day              *string    `db:"day"`
	At               *string    `db:"at"`
	Minutes          *int64     `db:"minutes"`
	PlumberID        *uuid.UUID `db:"plumber_id"`
	PlumberName      *string    `db:"plumber_name"`
	ArrivedAt        *time.Time `db:"arrived_at"`
	ArrivalEnteredAt *time.Time `db:"arrival_entered_at"`
	DoneAt           *time.Time `db:"done_at"`
	DoneEnteredAt    *time.Time `db:"done_entered_at"`
	HoursOnSite      *float64   `db:"hours_on_site"`
	CancelReason     *string    `db:"cancel_reason"`
	Version          int64      `db:"version"`
}

func read(ctx context.Context, db page.Querier, id uuid.UUID) (detailRow, error) {
	rows, err := db.Query(ctx, `
		select id, number, estimate_id, estimate_number, customer_id, customer_name, customer_phone, customer_takes_texts,
		       property_label,
		       property_note, work_lines, state, status, day, at, minutes, plumber_id, plumber_name, arrived_at,
		       arrival_entered_at, done_at, done_entered_at, hours_on_site, cancel_reason, version
		  from job_list where id = $1`, id)
	if err != nil {
		return detailRow{}, err
	}
	r, err := pgx.CollectExactlyOneRow(rows, pgx.RowToStructByName[detailRow])
	if errors.Is(err, pgx.ErrNoRows) {
		return detailRow{}, problem.NotFound(NotFound)
	}
	return r, err
}

// lengthOf is the length a job is scheduled for, as Schedule took it; nil when it isn't scheduled.
func lengthOf(minutes *int64) *JobLength {
	for length, m := range lengths {
		if minutes != nil && int64(m) == *minutes {
			l := JobLength(length)
			return &l
		}
	}
	return nil
}

// enteredLater is when a check-in was entered, if that was more than BackDatedAfter after the time it claims; nil
// when it was entered at the time.
func enteredLater(claimed, entered *time.Time) *time.Time {
	if claimed == nil || entered == nil || entered.Sub(*claimed) <= BackDatedAfter {
		return nil
	}
	return entered
}

// Get is one job as the owner sees it, with what may be done with it.
func (s Service) Get(ctx context.Context, db page.Querier, id uuid.UUID) (Job, error) {
	r, err := read(ctx, db, id)
	if err != nil {
		return Job{}, err
	}
	var hours *float64
	if r.Minutes != nil {
		h := float64(*r.Minutes) / 60
		hours = &h
	}
	notStarted := r.State == "to_schedule" || r.State == "scheduled"
	return Job{ID: r.ID, Number: r.Number, Title: fmt.Sprintf("Job %d", r.Number), EstimateID: r.EstimateID,
		EstimateNumber: r.EstimateNumber, CustomerID: r.CustomerID, CustomerName: r.CustomerName,
		PropertyLabel: r.PropertyLabel, PropertyNote: r.PropertyNote, Work: r.Work, Status: JobStatus(r.Status),
		Day: r.Day, At: r.At, Hours: hours, Length: lengthOf(r.Minutes), PlumberID: r.PlumberID, PlumberName: r.PlumberName, ArrivedAt: r.ArrivedAt,
		ArrivalEnteredAt: enteredLater(r.ArrivedAt, r.ArrivalEnteredAt), DoneAt: r.DoneAt,
		DoneEnteredAt: enteredLater(r.DoneAt, r.DoneEnteredAt), HoursOnSite: r.HoursOnSite,
		CancelReason: r.CancelReason, CanSchedule: notStarted, CanCancel: notStarted, CanCorrect: r.State == "done",
		Version: r.Version}, nil
}

// Mine is one of the caller's jobs as a plumber sees it: where, what, and no prices; anyone else's is no such job.
func (s Service) Mine(ctx context.Context, db page.Querier, caller *authn.Principal, id uuid.UUID) (MyJob, error) {
	r, err := read(ctx, db, id)
	if err != nil {
		return MyJob{}, err
	}
	if r.PlumberID == nil || *r.PlumberID != caller.IdentityID {
		return MyJob{}, problem.NotFound(NotFound)
	}
	return MyJob{ID: r.ID, Title: fmt.Sprintf("Job %d", r.Number), CustomerName: r.CustomerName,
		CustomerPhone: r.CustomerPhone, PropertyLabel: r.PropertyLabel, PropertyNote: r.PropertyNote, Work: r.Work,
		Status: MyJobStatus(r.Status), Day: *r.Day, At: *r.At, ArrivedAt: r.ArrivedAt, DoneAt: r.DoneAt,
		CanArrive: r.State == "scheduled", CanFinish: r.State == "on_site",
		CanSayOnMyWay: r.State == "scheduled" && *r.Day == s.Organization().Today && r.CustomerTexts}, nil
}

//go:embed texts
var texts embed.FS

// OnMyWayText is what the on-my-way text says.
type OnMyWayText struct {
	Plumber string // "Rosa Diaz"
	Arrival string // "2:15 PM"
}

var onMyWay = sms.Define(texts, "on-my-way", OnMyWayText{Plumber: "Rosa Diaz", Arrival: "2:15 PM"})

// arrival is when a plumber who sets off now and drives for minutes gets there, rounded up to five minutes: a
// customer is told "about 2:15", not "2:13".
func arrival(now time.Time, minutes int) time.Time {
	at := now.Add(time.Duration(minutes) * time.Minute)
	rounded := at.Truncate(5 * time.Minute)
	if rounded.Before(at) {
		rounded = rounded.Add(5 * time.Minute)
	}
	return rounded
}

// SayOnMyWay texts the customer of the caller's job scheduled today that the caller is driving there and arrives in
// about minutes. A customer who hasn't agreed to texts, or replied STOP, is refused, naming them.
func (s Service) SayOnMyWay(ctx context.Context, tx pgx.Tx, caller *authn.Principal, id uuid.UUID, minutes int) error {
	h, err := lockMine(ctx, tx, caller, id)
	if err != nil {
		return err
	}
	if h.state != "scheduled" || h.day.Format(time.DateOnly) != s.Organization().Today {
		return problem.Conflict(OnlyToday)
	}
	r, err := read(ctx, tx, id)
	if err != nil {
		return err
	}
	to, err := customers.ContactOf(ctx, tx, r.CustomerID)
	if err != nil {
		return err
	}
	if to.Phone == nil {
		return problem.Conflict(to.Name + NoTextsSuffix)
	}
	zone, err := time.LoadLocation(s.Organization().TimeZone)
	if err != nil {
		return err
	}
	err = onMyWay.Send(ctx, tx, s.SMS, *to.Phone, outbox.About{Kind: "job", ID: id}, OnMyWayText{
		Plumber: *r.PlumberName, Arrival: arrival(s.Clock().In(zone), minutes).Format("3:04 PM"),
	})
	switch {
	case errors.Is(err, sms.ErrOptedOut):
		return problem.Conflict(to.Name + RepliedStopSuffix)
	case errors.Is(err, sms.ErrNotAPhoneNumber):
		return problem.Conflict(to.Name + customers.NotAPhoneSuffix)
	}
	return err
}

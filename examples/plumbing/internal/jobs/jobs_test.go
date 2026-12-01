package jobs_test

import (
	"errors"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/jwcarman/roux/authn"
	"github.com/jwcarman/roux/authn/authntest"
	"github.com/jwcarman/roux/cqrs"
	"github.com/jwcarman/roux/organization"
	"github.com/jwcarman/roux/problem"
	"github.com/jwcarman/roux/rouxtest"
	"github.com/jwcarman/roux/users"

	"plumbing/internal/customers"
	"plumbing/internal/estimates"
	"plumbing/internal/jobs"
	"plumbing/internal/pricebook"
)

// fx is the jobs over a fresh schema, with the estimates that make them: Olive (OWNER), Rosa and Tom (PLUMBER) and Pat
// (USER) signed in, and a customer at a property with a price book. The organization is in New York; the clock starts
// at 10am there on Tuesday 1 December 2026.
type fx struct {
	*rouxtest.App
	olive, rosa, tom                  uuid.UUID
	owner, rosaB, tomB, pat           *authntest.Browser
	customer, property, rebuild, call string
}

func setup(t *testing.T) *fx {
	t.Helper()
	a := rouxtest.New(t, "jobs")
	a.Role("USER")
	a.Role("PLUMBER")
	a.Migrate(cqrs.Module{}.Migrations()...)
	a.Migrate(customers.Module{}.Migrations()...)
	a.Migrate(pricebook.Module{}.Migrations()...)
	a.Migrate(estimates.Module{}.Migrations()...)
	a.Migrate(jobs.Module{}.Migrations()...)
	a.At(time.Date(2026, 12, 1, 15, 0, 0, 0, time.UTC))
	k := a.Kit()
	newYork, err := organization.NewCalendar("America/New_York", "en-US", a.Clock.Now)
	if err != nil {
		t.Fatal(err)
	}
	cqrs.Mount(k, customers.Endpoints(customers.Service{Clock: a.Clock.Now})...)
	cqrs.Mount(k, pricebook.Endpoints(pricebook.Service{Clock: a.Clock.Now, Locale: func() string { return "en-US" }})...)
	cqrs.Mount(k, estimates.Endpoints(estimates.Service{Clock: a.Clock.Now, Organization: k.Organization, TaxRate: "0", Mail: k.Mail, SMS: k.SMS})...)
	cqrs.Mount(k, jobs.Endpoints(jobs.Service{Clock: a.Clock.Now, Organization: newYork.WithCurrency("USD").Context, SMS: k.SMS})...)
	a.Serve()
	f := &fx{App: a, olive: a.Person("Olive Owner", "OWNER"), rosa: a.Person("Rosa Diaz", "PLUMBER"),
		tom: a.Person("Tom Becker", "PLUMBER")}
	f.signIn()
	f.pat = a.SignedIn(a.Person("Pat Office", "USER"))
	f.customer = f.id(t, "/api/commands/addCustomer", map[string]any{"name": "Dana Diaz", "email": "dana@example.com", "phone": "614-555-0142",
		"address": "12 Elm St", "city": "Columbus", "postalCode": "43215"})
	if _, err := a.Pool.Exec(t.Context(), `update property set note = 'Dog in the yard'`); err != nil {
		t.Fatal(err)
	}
	var choices customers.PropertyChoices
	f.owner.Get("/api/queries/propertyChoices?customerId="+f.customer).Want(t, 200, "choices").Decode(t, &choices)
	f.property = choices.Properties[0].Value.String()
	f.rebuild = f.id(t, "/api/commands/addPriceItem", map[string]any{"name": "Toilet rebuild", "price": usd(16500), "taxable": true})
	f.call = f.id(t, "/api/commands/addPriceItem", map[string]any{"name": "Service call", "price": usd(8900), "taxable": false})
	return f
}

// signIn signs everyone in again, as after the clock moves a day.
func (f *fx) signIn() {
	f.owner, f.rosaB, f.tomB = f.SignedIn(f.olive), f.SignedIn(f.rosa), f.SignedIn(f.tom)
}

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

// sold is a job from an estimate accepted now: a toilet rebuild and two service calls.
func (f *fx) sold(t *testing.T) string {
	t.Helper()
	estimate := f.id(t, "/api/commands/createEstimate", map[string]any{"customerId": f.customer, "propertyId": f.property})
	// In this order, every time: a map's would vary, and the work lists the lines in order.
	for _, line := range []struct {
		item     string
		quantity int
	}{{f.rebuild, 1}, {f.call, 2}} {
		f.owner.Post("/api/commands/addPriceBookLine", map[string]any{"estimateId": estimate, "priceItemId": line.item, "quantity": line.quantity}).
			Want(t, 200, "line")
	}
	f.owner.Post("/api/commands/sendEstimate", map[string]any{"id": estimate}).Want(t, 200, "send")
	f.owner.Post("/api/commands/acceptEstimate", map[string]any{"id": estimate}).Want(t, 200, "accept")
	page := f.list(t, "?status=toSchedule&sortBy=NUMBER&sortDirection=DESC")
	return page[0].ID.String()
}

func (f *fx) list(t *testing.T, query string) []jobs.JobRow {
	t.Helper()
	var pg struct{ Data []jobs.JobRow }
	f.owner.Get("/api/queries/jobs"+query).Want(t, 200, "jobs").Decode(t, &pg)
	return pg.Data
}

func (f *fx) get(t *testing.T, id string) jobs.Job {
	t.Helper()
	var j jobs.Job
	f.owner.Get("/api/queries/job?id="+id).Want(t, 200, "job").Decode(t, &j)
	return j
}

func (f *fx) schedule(t *testing.T, id, day, at string, plumber uuid.UUID) {
	t.Helper()
	f.owner.Post("/api/commands/scheduleJob", map[string]any{"id": id, "day": day, "at": at, "length": "1h30",
		"plumberId": plumber, "version": f.get(t, id).Version}).Want(t, 200, "schedule")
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

func at(hour, minute int) time.Time {
	newYork, _ := time.LoadLocation("America/New_York")
	return time.Date(2026, 12, 1, hour, minute, 0, 0, newYork)
}

func TestAcceptingAnEstimateMakesAJobToSchedule(t *testing.T) {
	f := setup(t)
	id := f.sold(t)
	rows := f.list(t, "?status=toSchedule")
	if len(rows) != 1 || rows[0].Number != 2001 || rows[0].Work != "Toilet rebuild, 2 × Service call" ||
		rows[0].Summary != "Dana Diaz: Toilet rebuild, 2 × Service call" || rows[0].Status != jobs.JobRowStatusToSchedule ||
		rows[0].Day != nil || rows[0].PlumberName != nil || rows[0].PropertyLabel != "12 Elm St, Columbus" {
		t.Fatalf("rows %+v", rows)
	}
	j := f.get(t, id)
	if j.Title != "Job 2001" || j.EstimateNumber != 1001 || j.CustomerName != "Dana Diaz" || j.PropertyNote != "Dog in the yard" ||
		!slices.Equal(j.Work, []string{"Toilet rebuild", "2 × Service call"}) || j.Status != jobs.JobStatusToSchedule ||
		!j.CanSchedule || !j.CanCancel || j.CanCorrect || j.Hours != nil || j.ArrivedAt != nil {
		t.Fatalf("job %+v", j)
	}
	f.owner.Get("/api/queries/job?id="+uuid.NewString()).Want(t, 404, "an unknown job")
}

func TestOnlyTheOwnerSeesAndManagesJobs(t *testing.T) {
	f := setup(t)
	id := f.sold(t)
	for _, b := range []*authntest.Browser{f.pat, f.rosaB} {
		b.Get("/api/queries/jobs").Want(t, 403, "list")
		b.Get("/api/queries/job?id="+id).Want(t, 403, "one")
		b.Get("/api/queries/plumbers").Want(t, 403, "plumbers")
		b.Get("/api/queries/jobSummary").Want(t, 403, "summary")
		b.Post("/api/commands/scheduleJob", map[string]any{"id": id, "day": "2026-12-02", "at": "09:00", "length": "1h",
			"plumberId": f.rosa, "version": 0}).Want(t, 403, "schedule")
		b.Post("/api/commands/cancelJob", map[string]any{"id": id}).Want(t, 403, "cancel")
		b.Post("/api/commands/correctTimes", map[string]any{"id": id, "arrivedAt": at(9, 0), "doneAt": at(9, 30), "version": 0}).
			Want(t, 403, "correct")
	}
	f.pat.Get("/api/queries/myJobs").Want(t, 403, "a plumber's list")
	f.pat.Post("/api/commands/markArrived", map[string]any{"id": id}).Want(t, 403, "arrive")
}

func TestAJobIsScheduledWithAPlumberAndMoved(t *testing.T) {
	f := setup(t)
	id := f.sold(t)
	f.schedule(t, id, "2026-12-02", "13:30", f.rosa)
	j := f.get(t, id)
	if j.Status != jobs.JobStatusScheduled || *j.Day != "2026-12-02" || *j.At != "13:30" || *j.Hours != 1.5 ||
		*j.PlumberName != "Rosa Diaz" || !j.CanSchedule || !j.CanCancel {
		t.Fatalf("job %+v", j)
	}
	f.owner.Post("/api/commands/scheduleJob", map[string]any{"id": id, "day": "2026-12-03", "at": "08:00", "length": "30m",
		"plumberId": f.tom, "version": j.Version}).Want(t, 200, "move")
	if j := f.get(t, id); *j.Day != "2026-12-03" || *j.At != "08:00" || *j.Hours != 0.5 || *j.PlumberName != "Tom Becker" {
		t.Fatalf("moved %+v", j)
	}
	week := f.list(t, "?from=2026-11-29&to=2026-12-05&sortBy=DAY")
	if len(week) != 1 || *week[0].Day != "2026-12-03" || *week[0].At != "08:00" || *week[0].PlumberName != "Tom Becker" {
		t.Fatalf("week %+v", week)
	}
	if next := f.list(t, "?from=2026-12-06&to=2026-12-12"); len(next) != 0 {
		t.Fatalf("next week %+v", next)
	}
}

func TestAJobIsScheduledForTodayOrLaterWithSomeoneWhoDoesTheWork(t *testing.T) {
	f := setup(t)
	id := f.sold(t)
	body := func(day string, plumber any) map[string]any {
		return map[string]any{"id": id, "day": day, "at": "09:00", "length": "1h", "plumberId": plumber, "version": f.get(t, id).Version}
	}
	refused(t, f.owner, "scheduleJob", body("2026-11-30", f.rosa), "day", jobs.TodayOrLater)
	refused(t, f.owner, "scheduleJob", body("2026-12-01", uuid.New()), "plumberId", users.MustBeActiveMembersWith)
	f.Deactivate(f.tom)
	refused(t, f.owner, "scheduleJob", body("2026-12-01", f.tom), "plumberId", users.MustBeActiveMembersWith)
	f.owner.Post("/api/commands/scheduleJob", map[string]any{"id": id, "day": "2026-12-01", "at": "09:00", "length": "5h",
		"plumberId": f.rosa, "version": 0}).Want(t, 400, "a length not offered")
	f.owner.Post("/api/commands/scheduleJob", map[string]any{"id": uuid.NewString(), "day": "2026-12-01", "at": "09:00",
		"length": "1h", "plumberId": f.rosa, "version": 0}).Want(t, 404, "an unknown job")
	f.owner.Post("/api/commands/scheduleJob", body("2026-12-01", f.rosa)).Want(t, 200, "today")
}

func TestThePlumbersAreThoseWhoDoTheWork(t *testing.T) {
	f := setup(t)
	f.Deactivate(f.tom)
	var got jobs.Plumbers
	f.owner.Get("/api/queries/plumbers").Want(t, 200, "plumbers").Decode(t, &got)
	var names []string
	for _, p := range got.People {
		names = append(names, p.Label)
	}
	// The owner holds every permission, so the owner may take a job too.
	if !slices.Equal(names, []string{"Olive Owner", "Rosa Diaz"}) || got.People[1].Value != f.rosa {
		t.Fatalf("plumbers %+v", got)
	}
}

func TestAPlumberSeesTodaysJobsAndChecksInAndOut(t *testing.T) {
	f := setup(t)
	today, tomorrow, toms := f.sold(t), f.sold(t), f.sold(t)
	f.schedule(t, today, "2026-12-01", "11:00", f.rosa)
	f.schedule(t, tomorrow, "2026-12-02", "09:00", f.rosa)
	f.schedule(t, toms, "2026-12-01", "08:00", f.tom)

	var mine struct{ Data []jobs.MyJobRow }
	f.rosaB.Get("/api/queries/myJobs").Want(t, 200, "mine").Decode(t, &mine)
	if len(mine.Data) != 1 || mine.Data[0].ID.String() != today || mine.Data[0].At != "11:00" ||
		mine.Data[0].Work != "Toilet rebuild, 2 × Service call" || mine.Data[0].Status != jobs.MyJobRowStatusScheduled {
		t.Fatalf("mine %+v", mine.Data)
	}
	var j jobs.MyJob
	f.rosaB.Get("/api/queries/myJob?id="+today).Want(t, 200, "my job").Decode(t, &j)
	if j.Title != "Job 2001" || *j.CustomerPhone != "614-555-0142" || j.PropertyNote != "Dog in the yard" || j.Day != "2026-12-01" ||
		!j.CanArrive || j.CanFinish || j.ArrivedAt != nil {
		t.Fatalf("my job %+v", j)
	}

	f.at(at(11, 5))
	f.rosaB.Post("/api/commands/markArrived", map[string]any{"id": today}).Want(t, 200, "I'm here")
	f.rosaB.Get("/api/queries/myJob?id="+today).Want(t, 200, "on site").Decode(t, &j)
	if j.Status != jobs.MyJobStatusOnSite || j.CanArrive || !j.CanFinish || !j.ArrivedAt.Equal(at(11, 5)) {
		t.Fatalf("on site %+v", j)
	}
	f.at(at(13, 5))
	f.rosaB.Post("/api/commands/markDone", map[string]any{"id": today}).Want(t, 200, "I'm done")
	got := f.get(t, today)
	if got.Status != jobs.JobStatusDone || !got.ArrivedAt.Equal(at(11, 5)) || !got.DoneAt.Equal(at(13, 5)) ||
		*got.HoursOnSite != 2 || got.ArrivalEnteredAt != nil || got.DoneEnteredAt != nil || got.CanSchedule ||
		got.CanCancel || !got.CanCorrect {
		t.Fatalf("done %+v", got)
	}
	// Done today still shows today; tomorrow's does not yet.
	f.rosaB.Get("/api/queries/myJobs").Want(t, 200, "mine").Decode(t, &mine)
	if len(mine.Data) != 1 || mine.Data[0].Status != jobs.MyJobRowStatusDone {
		t.Fatalf("mine after %+v", mine.Data)
	}
}

func TestAPlumberSeesOnlyTheirOwnJobs(t *testing.T) {
	f := setup(t)
	toms := f.sold(t)
	f.schedule(t, toms, "2026-12-01", "08:00", f.tom)
	f.rosaB.Get("/api/queries/myJob?id="+toms).Want(t, 404, "another's job")
	f.rosaB.Post("/api/commands/markArrived", map[string]any{"id": toms}).Want(t, 404, "arrive at another's")
	f.rosaB.Post("/api/commands/markDone", map[string]any{"id": toms}).Want(t, 404, "finish another's")
	unscheduled := f.sold(t)
	f.rosaB.Get("/api/queries/myJob?id="+unscheduled).Want(t, 404, "nobody's yet")
	f.rosaB.Get("/api/queries/myJob?id="+uuid.NewString()).Want(t, 404, "no such job")
}

func TestABackDatedCheckInShowsWhenItWasEntered(t *testing.T) {
	f := setup(t)
	id := f.sold(t)
	f.schedule(t, id, "2026-12-01", "08:00", f.rosa)
	// 10am: Rosa says she got there at 8:40, and was done by 9:50.
	f.rosaB.Post("/api/commands/markArrived", map[string]any{"id": id, "at": at(8, 40)}).Want(t, 200, "here at 8:40")
	f.rosaB.Post("/api/commands/markDone", map[string]any{"id": id, "at": at(9, 50)}).Want(t, 200, "done at 9:50")
	j := f.get(t, id)
	if !j.ArrivedAt.Equal(at(8, 40)) || !j.ArrivalEnteredAt.Equal(at(10, 0)) || !j.DoneAt.Equal(at(9, 50)) ||
		j.DoneEnteredAt == nil || !j.DoneEnteredAt.Equal(at(10, 0)) || *j.HoursOnSite != 1.2 {
		t.Fatalf("job %+v", j)
	}
}

func TestACheckInEnteredWithinFiveMinutesIsAtTheTime(t *testing.T) {
	f := setup(t)
	id := f.sold(t)
	f.schedule(t, id, "2026-12-01", "08:00", f.rosa)
	f.rosaB.Post("/api/commands/markArrived", map[string]any{"id": id, "at": at(9, 55)}).Want(t, 200, "here at 9:55")
	if j := f.get(t, id); j.ArrivalEnteredAt != nil {
		t.Fatalf("entered five minutes later is at the time: %+v", j)
	}
}

func TestACheckInIsNeitherInTheFutureNorBeforeTheDay(t *testing.T) {
	f := setup(t)
	id := f.sold(t)
	f.schedule(t, id, "2026-12-01", "08:00", f.rosa)
	refused(t, f.rosaB, "markArrived", map[string]any{"id": id, "at": at(10, 1)}, "at", jobs.NotInTheFuture)
	// 11:59pm on the 30th in New York is the 1st in UTC, and still before the job's day.
	refused(t, f.rosaB, "markArrived", map[string]any{"id": id, "at": at(0, 0).Add(-time.Minute)}, "at",
		jobs.OnOrAfterPrefix+"2026-12-01")
	f.rosaB.Post("/api/commands/markDone", map[string]any{"id": id}).Want(t, 409, "done before arriving")
	f.rosaB.Post("/api/commands/markArrived", map[string]any{"id": id, "at": at(0, 0)}).Want(t, 200, "at midnight")
	f.rosaB.Post("/api/commands/markArrived", map[string]any{"id": id}).Want(t, 409, "here twice")
	refused(t, f.rosaB, "markDone", map[string]any{"id": id, "at": at(0, 0)}, "at", jobs.AfterTheArrival)
	refused(t, f.rosaB, "markDone", map[string]any{"id": id, "at": at(10, 30)}, "at", jobs.NotInTheFuture)
	f.rosaB.Post("/api/commands/markDone", map[string]any{"id": id}).Want(t, 200, "done now")
	f.rosaB.Post("/api/commands/markDone", map[string]any{"id": id}).Want(t, 409, "done twice")
}

func TestOnlyTheOwnerCorrectsADoneJobsTimes(t *testing.T) {
	f := setup(t)
	id := f.sold(t)
	f.schedule(t, id, "2026-12-01", "08:00", f.rosa)
	f.rosaB.Post("/api/commands/markArrived", map[string]any{"id": id, "at": at(8, 0)}).Want(t, 200, "here")
	correct := func(arrived, done time.Time) map[string]any {
		return map[string]any{"id": id, "arrivedAt": arrived, "doneAt": done, "version": f.get(t, id).Version}
	}
	f.owner.Post("/api/commands/correctTimes", correct(at(8, 0), at(9, 0))).Want(t, 409, "not done yet")
	f.rosaB.Post("/api/commands/markDone", map[string]any{"id": id, "at": at(9, 58)}).Want(t, 200, "done")
	refused(t, f.owner, "correctTimes", correct(at(9, 0), at(8, 30)), "doneAt", jobs.AfterTheArrival)
	refused(t, f.owner, "correctTimes", correct(at(8, 0), at(11, 0)), "doneAt", jobs.NotInTheFuture)
	refused(t, f.owner, "correctTimes", correct(at(0, 0).Add(-time.Hour), at(9, 0)), "arrivedAt",
		jobs.OnOrAfterPrefix+"2026-12-01")
	f.at(at(10, 30))
	f.owner.Post("/api/commands/correctTimes", correct(at(8, 15), at(9, 45))).Want(t, 200, "correct")
	j := f.get(t, id)
	if !j.ArrivedAt.Equal(at(8, 15)) || !j.DoneAt.Equal(at(9, 45)) || *j.HoursOnSite != 1.5 ||
		!j.ArrivalEnteredAt.Equal(at(10, 30)) || !j.DoneEnteredAt.Equal(at(10, 30)) {
		t.Fatalf("corrected %+v", j)
	}
}

func TestAJobThatHasNotStartedIsCancelled(t *testing.T) {
	f := setup(t)
	waiting, booked, started := f.sold(t), f.sold(t), f.sold(t)
	f.schedule(t, booked, "2026-12-02", "09:00", f.rosa)
	f.schedule(t, started, "2026-12-01", "08:00", f.rosa)
	f.rosaB.Post("/api/commands/markArrived", map[string]any{"id": started}).Want(t, 200, "here")
	f.owner.Post("/api/commands/cancelJob", map[string]any{"id": waiting}).Want(t, 200, "cancel one waiting")
	f.owner.Post("/api/commands/cancelJob", map[string]any{"id": booked, "reason": "Customer moved"}).Want(t, 200, "cancel one booked")
	f.owner.Post("/api/commands/cancelJob", map[string]any{"id": started}).Want(t, 409, "cancel one started")
	f.owner.Post("/api/commands/scheduleJob", map[string]any{"id": booked, "day": "2026-12-02", "at": "09:00", "length": "1h",
		"plumberId": f.rosa, "version": f.get(t, booked).Version}).Want(t, 409, "schedule one cancelled")
	j := f.get(t, booked)
	if j.Status != jobs.JobStatusCancelled || *j.CancelReason != "Customer moved" || j.CanSchedule || j.CanCancel {
		t.Fatalf("cancelled %+v", j)
	}
	if week := f.list(t, "?from=2026-11-29&to=2026-12-05"); len(week) != 1 || week[0].ID.String() != started {
		t.Fatalf("the calendar shows what was called off: %+v", week)
	}
	if gone := f.list(t, "?status=cancelled"); len(gone) != 2 {
		t.Fatalf("cancelled %+v", gone)
	}
	var mine struct{ Data []jobs.MyJobRow }
	f.rosaB.Get("/api/queries/myJob?id="+booked).Want(t, 200, "a cancelled one of hers")
	f.rosaB.Get("/api/queries/myJobs").Want(t, 200, "mine").Decode(t, &mine)
	if len(mine.Data) != 1 || mine.Data[0].ID.String() != started {
		t.Fatalf("mine %+v", mine.Data)
	}
}

func TestAJobStillOnSiteFromAnEarlierDayStaysOnThePlumbersList(t *testing.T) {
	f := setup(t)
	id := f.sold(t)
	f.schedule(t, id, "2026-12-01", "08:00", f.rosa)
	f.rosaB.Post("/api/commands/markArrived", map[string]any{"id": id}).Want(t, 200, "here")
	f.at(time.Date(2026, 12, 2, 15, 0, 0, 0, time.UTC))
	var mine struct{ Data []jobs.MyJobRow }
	f.rosaB.Get("/api/queries/myJobs").Want(t, 200, "mine").Decode(t, &mine)
	if len(mine.Data) != 1 || mine.Data[0].Status != jobs.MyJobRowStatusOnSite {
		t.Fatalf("mine %+v", mine.Data)
	}
}

func TestOnlyAnAcceptedEstimateMakesAJob(t *testing.T) {
	f := setup(t)
	estimate := f.id(t, "/api/commands/createEstimate", map[string]any{"customerId": f.customer, "propertyId": f.property})
	tx, err := f.Pool.Begin(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(t.Context()) }()
	_, err = jobs.FromEstimate(t.Context(), tx, &authn.Principal{IdentityID: f.olive}, uuid.MustParse(estimate), f.Clock.Now())
	if p, ok := errors.AsType[*problem.Problem](err); !ok || p.Status != 409 || p.Detail != jobs.NoAcceptedForThat {
		t.Fatalf("a draft's job: %v", err)
	}
}

// takesTexts marks Dana as agreeing to texts at her phone.
func (f *fx) takesTexts(t *testing.T) {
	t.Helper()
	if _, err := f.Pool.Exec(t.Context(), `update customer set send_texts = true`); err != nil {
		t.Fatal(err)
	}
}

func (f *fx) myJob(t *testing.T, id string) jobs.MyJob {
	t.Helper()
	var j jobs.MyJob
	f.rosaB.Get("/api/queries/myJob?id="+id).Want(t, 200, "my job").Decode(t, &j)
	return j
}

func TestAPlumberTextsTheCustomerTheyAreOnTheWay(t *testing.T) {
	f := setup(t)
	job := f.sold(t)
	f.takesTexts(t)
	f.schedule(t, job, "2026-12-01", "14:00", f.rosa)
	f.at(at(13, 58))
	if !f.myJob(t, job).CanSayOnMyWay {
		t.Fatal("a scheduled job today, a customer who takes texts: the plumber may say they're on the way")
	}

	f.rosaB.Post("/api/commands/onMyWay", map[string]any{"id": job, "minutes": "15"}).Want(t, 200, "on my way")

	texts := f.Texts()
	if len(texts) != 1 || texts[0].To != "+16145550142" ||
		texts[0].Body != "Rosa Diaz from Test App is on the way, arriving about 2:15 PM" {
		t.Fatalf("texts %+v", texts)
	}
}

func TestOnMyWayIsOnlyForThePlumbersJobScheduledToday(t *testing.T) {
	f := setup(t)
	toms, tomorrow, done := f.sold(t), f.sold(t), f.sold(t)
	f.takesTexts(t)
	f.schedule(t, toms, "2026-12-01", "14:00", f.tom)
	f.schedule(t, tomorrow, "2026-12-02", "09:00", f.rosa)
	f.schedule(t, done, "2026-12-01", "11:00", f.rosa)
	f.at(at(11, 5))
	f.rosaB.Post("/api/commands/markArrived", map[string]any{"id": done}).Want(t, 200, "here")
	f.at(at(12, 5))
	f.rosaB.Post("/api/commands/markDone", map[string]any{"id": done}).Want(t, 200, "done")

	f.rosaB.Post("/api/commands/onMyWay", map[string]any{"id": toms, "minutes": "15"}).Want(t, 404, "another's job")
	f.rosaB.Post("/api/commands/onMyWay", map[string]any{"id": tomorrow, "minutes": "15"}).Want(t, 409, jobs.OnlyToday)
	f.rosaB.Post("/api/commands/onMyWay", map[string]any{"id": done, "minutes": "15"}).Want(t, 409, jobs.OnlyToday)
	if f.myJob(t, tomorrow).CanSayOnMyWay || f.myJob(t, done).CanSayOnMyWay || len(f.Texts()) != 0 {
		t.Fatalf("nothing to say: %d texts", len(f.Texts()))
	}
}

func TestOnMyWayIsRefusedForACustomerWhoDoesNotTakeTexts(t *testing.T) {
	f := setup(t)
	job := f.sold(t)
	f.schedule(t, job, "2026-12-01", "14:00", f.rosa)
	if f.myJob(t, job).CanSayOnMyWay {
		t.Fatal("Dana hasn't agreed to texts")
	}
	f.rosaB.Post("/api/commands/onMyWay", map[string]any{"id": job, "minutes": "30"}).Want(t, 409, "Dana Diaz"+jobs.NoTextsSuffix)

	f.takesTexts(t)
	f.TextIn("+16145550142", "STOP")
	f.rosaB.Post("/api/commands/onMyWay", map[string]any{"id": job, "minutes": "30"}).Want(t, 409, "Dana Diaz"+jobs.RepliedStopSuffix)
	if len(f.Texts()) != 0 {
		t.Fatalf("texts %+v", f.Texts())
	}
}

func TestTheArrivalIsRoundedUpToFiveMinutes(t *testing.T) {
	for _, c := range []struct {
		now     time.Time
		minutes int
		want    string
	}{
		{at(13, 58), 15, "2:15 PM"},
		{at(14, 0), 15, "2:15 PM"},
		{at(14, 0).Add(time.Second), 15, "2:20 PM"},
		{at(11, 47), 45, "12:35 PM"},
	} {
		if got := jobs.Arrival(c.now, c.minutes); got.Format("3:04 PM") != c.want {
			t.Errorf("%s + %d: %s, want %s", c.now.Format(time.Kitchen), c.minutes, got.Format("3:04 PM"), c.want)
		}
	}
}

func TestOnMyWayToAPhoneTextsCannotGoToIsRefused(t *testing.T) {
	f := setup(t)
	job := f.sold(t)
	if _, err := f.Pool.Exec(t.Context(), `update customer set phone = '555-0142', send_texts = true`); err != nil {
		t.Fatal(err)
	}
	f.schedule(t, job, "2026-12-01", "14:00", f.rosa)
	f.rosaB.Post("/api/commands/onMyWay", map[string]any{"id": job, "minutes": "15"}).Want(t, 409, "Dana Diaz"+customers.NotAPhoneSuffix)
}

func TestAJobSaysHowItIsScheduledAndAChangeFromAnEarlierVersionIsRefused(t *testing.T) {
	f := setup(t)
	id := f.sold(t)
	if j := f.get(t, id); j.Length != nil || j.PlumberID != nil {
		t.Fatalf("not scheduled yet %+v", j)
	}
	before := f.get(t, id).Version
	f.schedule(t, id, "2026-12-01", "08:00", f.rosa)
	j := f.get(t, id)
	if *j.Length != jobs.JobLength1h30 || *j.PlumberID != f.rosa || j.Version == before {
		t.Fatalf("scheduled %+v", j)
	}
	f.owner.Post("/api/commands/scheduleJob", map[string]any{"id": id, "day": "2026-12-02", "at": "09:00", "length": "1h",
		"plumberId": f.rosa, "version": before}).Want(t, 409, "a schedule from before the last")
	f.rosaB.Post("/api/commands/markArrived", map[string]any{"id": id, "at": at(8, 0)}).Want(t, 200, "here")
	f.rosaB.Post("/api/commands/markDone", map[string]any{"id": id, "at": at(9, 0)}).Want(t, 200, "done")
	f.owner.Post("/api/commands/correctTimes", map[string]any{"id": id, "arrivedAt": at(8, 15), "doneAt": at(9, 0),
		"version": j.Version}).Want(t, 409, "a correction from before the check-in")
}

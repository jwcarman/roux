// Package jobs is the work an accepted estimate sells: the owner schedules it on a day, at a time, for a length,
// with one plumber, and the plumber checks in ("I'm here") and out ("I'm done") from a phone. Each check-in keeps the
// time claimed and the moment it was entered, so a back-dated one shows. Its endpoints are jobs.contract.json's.
package jobs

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

// Module is the jobs feature: its tables and its endpoints.
type Module struct {
	// Clock is the time changes are stamped with; time.Now when nil.
	Clock func() time.Time
}

func (Module) Name() string { return "jobs" }

func (Module) Migrations() []pgdb.Migration {
	return []pgdb.Migration{{Name: "jobs", FS: migrations, Dir: "migrations",
		After: []string{"roux-users", "customers", "estimates"}}}
}

func (m Module) Mount(_ context.Context, k *app.Kit) error {
	now := m.Clock
	if now == nil {
		now = time.Now
	}
	cqrs.Mount(k, Endpoints(Service{Clock: now, Organization: k.Organization, SMS: k.SMS, Roles: k.Roles})...)
	return nil
}

// list is the jobs query's paginator over job_list: by number, or by when they are scheduled (unscheduled last, as
// Postgres sorts nulls ascending).
var list = page.New(page.ListConfig[JobsSort, JobRow]{
	From: "job_list",
	Sorts: map[JobsSort][]page.Term{
		JobsSortNumber: {page.By("number")},
		JobsSortDay:    {page.By("day_date"), page.By("at_time"), page.By("number")},
	},
	DefaultSort: JobsSortNumber,
	Search:      []page.Field{page.Contains("reference"), page.Contains("customer_name"), page.Contains("work")},
})

// mine is the myJobs query's paginator: a plumber's jobs, by the time they start.
var mine = page.New(page.ListConfig[MyJobsSort, MyJobRow]{
	From:        "job_list",
	Sorts:       map[MyJobsSort][]page.Term{MyJobsSortTime: {page.By("day_date"), page.By("at_time"), page.By("number")}},
	DefaultSort: MyJobsSortTime,
})

// orgContext is the organization as roux serves it.
type orgContext = func() organization.Context

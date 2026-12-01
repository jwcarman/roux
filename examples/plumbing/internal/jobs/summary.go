package jobs

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/jwcarman/roux/page"
)

// SummaryWeeks is how many weeks ahead the summary charts: this week and the five after it.
const SummaryWeeks = 6

// SummaryMonths is how far back the hours by plumber reach: this month and the five before it, as the estimates'
// charts do.
const SummaryMonths = 6

// The weeks ahead, each with how many jobs are booked in it (a week with none is there, at zero). A week starts on
// the organization's first day of the week ($2: 0 is Sunday). Cancelled jobs are not booked.
const weeksSQL = `
with weeks as (
  select ($1::date - ((extract(dow from $1::date)::int - $2 + 7) % 7) + 7 * w)::date as week
    from generate_series(0, $3 - 1) as w
)
select to_char(w.week, 'YYYY-MM-DD') as week,
       (select count(*) from job j
         where j.day >= w.week and j.day < w.week + 7 and j.state in ('scheduled', 'on_site', 'done'))::bigint as booked
  from weeks w
 order by w.week`

// Each plumber's done jobs over the charted months: the hours they were scheduled for against the hours on site.
const plumbersSQL = `
select coalesce(u.display_name, '') as name,
       round(sum(j.minutes) / 60.0, 1)::float8 as scheduled,
       round((sum(extract(epoch from j.done_at - j.arrived_at)) / 3600)::numeric, 1)::float8 as on_site
  from job j
  left join roux_user u on u.id = j.plumber_id
 where j.state = 'done' and j.day >= date_trunc('month', $1::date) - make_interval(months => $2 - 1)
 group by j.plumber_id, u.display_name
 order by lower(coalesce(u.display_name, '')), j.plumber_id`

// Summary is the work at a glance, as of the organization's today: the dashboard's jobs charts.
func (s Service) Summary(ctx context.Context, db page.Querier) (JobSummary, error) {
	org := s.Organization()
	rows, err := db.Query(ctx, weeksSQL, org.Today, int(org.WeekStart), SummaryWeeks)
	if err != nil {
		return JobSummary{}, err
	}
	weeks, err := pgx.CollectRows(rows, pgx.RowToStructByName[JobWeek])
	if err != nil {
		return JobSummary{}, err
	}
	rows, err = db.Query(ctx, plumbersSQL, org.Today, SummaryMonths)
	if err != nil {
		return JobSummary{}, err
	}
	plumbers, err := pgx.CollectRows(rows, pgx.RowToStructByName[PlumberHours])
	return JobSummary{Weeks: weeks, Plumbers: plumbers}, err
}

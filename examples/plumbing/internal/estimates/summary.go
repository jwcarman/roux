package estimates

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/jwcarman/roux/page"
)

// SummaryMonths is how many months the summary charts: this month and the five before it.
const SummaryMonths = 6

// The summary's months, oldest first, each with what was sent, won and lost in it (a month with
// none is there, at zero). A month is YYYY-MM, which a chart labels "Sep 26", and is the organization's:
// an estimate sent at 11pm on the 31st in New York counts in that month, not the next. Won and lost
// count in the month it was decided.
const monthsSQL = `
with months as (
  select (date_trunc('month', $1::date) - make_interval(months => m))::date as month
    from generate_series(0, $3 - 1) as m
),
totals as (
  select e.state,
         date_trunc('month', e.sent_at at time zone $2)::date as sent_month,
         date_trunc('month', e.decided_at at time zone $2)::date as decided_month,
         a.subtotal + a.tax as total
    from estimate e
    join estimate_amounts a on a.id = e.id
)
select to_char(m.month, 'YYYY-MM') as month,
       to_money(coalesce((select sum(total) from totals where sent_month = m.month), 0)::bigint, $4) as sent,
       to_money(coalesce((select sum(total) from totals where decided_month = m.month and state = 'accepted'), 0)::bigint, $4) as won,
       to_money(coalesce((select sum(total) from totals where decided_month = m.month and state = 'declined'), 0)::bigint, $4) as lost
  from months m
 order by m.month`

// Open is a sent estimate still standing today; won is what was accepted in the charted months.
const totalsSQL = `
select count(*) filter (where open)::bigint as open_count,
       to_money(coalesce(sum(total) filter (where open), 0)::bigint, $3) as open_value,
       to_money(coalesce(sum(total) filter (where won), 0)::bigint, $3) as won_value
  from (select e.state = 'sent' and e.expires_on >= $1::date as open,
               e.state = 'accepted'
                 and e.decided_at at time zone $2 >= date_trunc('month', $1::date) - make_interval(months => $4 - 1) as won,
               a.subtotal + a.tax as total
          from estimate e
          join estimate_amounts a on a.id = e.id) as e`

// Summary is the estimates at a glance, as of the organization's today: the dashboard's numbers.
func (s Service) Summary(ctx context.Context, db page.Querier) (EstimateSummary, error) {
	org := s.Organization()
	rows, err := db.Query(ctx, monthsSQL, org.Today, org.TimeZone, SummaryMonths, *org.Currency)
	if err != nil {
		return EstimateSummary{}, err
	}
	months, err := pgx.CollectRows(rows, pgx.RowToStructByName[EstimateMonth])
	if err != nil {
		return EstimateSummary{}, err
	}
	rows, err = db.Query(ctx, totalsSQL, org.Today, org.TimeZone, *org.Currency, SummaryMonths)
	if err != nil {
		return EstimateSummary{}, err
	}
	summary, err := pgx.CollectExactlyOneRow(rows, pgx.RowToStructByNameLax[EstimateSummary])
	summary.Months = months
	return summary, err
}

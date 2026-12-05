package invoices

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/jwcarman/roux/page"
)

// SummaryMonths is how many months the summary charts: this month and the five before it, as the estimates' do.
const SummaryMonths = 6

// The months, oldest first, each with what was invoiced (sent invoices' totals, by the day sent; void ones not) and
// what was paid (payments, by the day paid). A month with none is there, at zero. A month is YYYY-MM, which a chart
// labels "Sep 26".
const monthsSQL = `
with months as (
  select (date_trunc('month', $1::date) - make_interval(months => m))::date as month
    from generate_series(0, $2 - 1) as m
)
select to_char(m.month, 'YYYY-MM') as month,
       to_money(coalesce((select sum(a.subtotal + a.tax) from invoice i join invoice_amounts a on a.id = i.id
                           where i.state = 'sent' and date_trunc('month', i.sent_on) = m.month), 0)::bigint, $3) as invoiced,
       to_money(coalesce((select sum(p.amount_minor_units) from payment p
                           where date_trunc('month', p.paid_on) = m.month), 0)::bigint, $3) as paid
  from months m
 order by m.month`

// What is owed on sent invoices, by how far past due: not yet due, then 1–30, 31–60 and over 60 days overdue. Each
// age is there, at zero when nothing is owed in it.
const agesSQL = `
with ages (position, age, low, high) as (
  values (0, 'Not due', null::int, 0), (1, '1–30 days', 1, 30), (2, '31–60 days', 31, 60), (3, 'Over 60 days', 61, null)
),
owed as (
  select $1::date - i.due_on as late, a.subtotal + a.tax - a.paid as balance
    from invoice i
    join invoice_amounts a on a.id = i.id
   where i.state = 'sent' and a.subtotal + a.tax - a.paid > 0
)
select g.age,
       to_money(coalesce((select sum(o.balance) from owed o
                           where (g.low is null or o.late >= g.low) and (g.high is null or o.late <= g.high)), 0)::bigint, $2)
           as owed
  from ages g
 order by g.position`

const totalsSQL = `
select to_money(coalesce(sum(balance), 0)::bigint, $2) as owed,
       to_money(coalesce(sum(balance) filter (where late > 0), 0)::bigint, $2) as overdue,
       coalesce(sum(balance) filter (where late > 0), 0) > 0 as any_overdue
  from (select $1::date - i.due_on as late, a.subtotal + a.tax - a.paid as balance
          from invoice i
          join invoice_amounts a on a.id = i.id
         where i.state = 'sent') as o`

// Summary is the money at a glance, as of the organization's today: the dashboard's invoice charts and numbers.
func (s Service) Summary(ctx context.Context, db page.Querier) (InvoiceSummary, error) {
	org := s.Organization()
	rows, err := db.Query(ctx, monthsSQL, org.Today, SummaryMonths, *org.Currency)
	if err != nil {
		return InvoiceSummary{}, err
	}
	months, err := pgx.CollectRows(rows, pgx.RowToStructByName[InvoiceMonth])
	if err != nil {
		return InvoiceSummary{}, err
	}
	rows, err = db.Query(ctx, agesSQL, org.Today, *org.Currency)
	if err != nil {
		return InvoiceSummary{}, err
	}
	ages, err := pgx.CollectRows(rows, pgx.RowToStructByName[OwedByAge])
	if err != nil {
		return InvoiceSummary{}, err
	}
	rows, err = db.Query(ctx, totalsSQL, org.Today, *org.Currency)
	if err != nil {
		return InvoiceSummary{}, err
	}
	summary, err := pgx.CollectExactlyOneRow(rows, pgx.RowToStructByNameLax[InvoiceSummary])
	summary.Months, summary.Ages = months, ages
	return summary, err
}

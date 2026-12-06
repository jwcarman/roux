package items

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/jwcarman/roux/authn"
	"github.com/jwcarman/roux/money"
	"github.com/jwcarman/roux/page"
	"github.com/jwcarman/roux/problem"
	"github.com/jwcarman/roux/users"
)

// Service is the items' operations.
type Service struct {
	Clock func() time.Time
	// Zone is the team's time zone (the organization's), for "today" and "this week".
	Zone func() string
}

// When narrows the list by day, in the team's zone.
type When string

const (
	Anytime  When = "all"
	Overdue  When = "overdue" // open, and before today
	Today    When = "today"
	ThisWeek When = "week" // Monday to Sunday
)

// Filter is what the list is narrowed to; the zero value is everything.
type Filter struct {
	Search   string
	When     When
	Assignee *uuid.UUID
	Done     *bool
	// From and To bound the day, both inclusive; nil is no bound.
	From, To *time.Time
}

// today is the team's date now, at midnight UTC (how a Postgres date travels).
func (s Service) today() (time.Time, error) {
	zone, err := time.LoadLocation(s.Zone())
	if err != nil {
		return time.Time{}, err
	}
	y, m, d := s.Clock().In(zone).Date()
	return time.Date(y, m, d, 0, 0, 0, 0, time.UTC), nil
}

func (s Service) list(ctx context.Context, db page.Querier, req page.Request, f Filter) (page.Page[ItemRow], error) {
	today, err := s.today()
	if err != nil {
		return page.Page[ItemRow]{}, err
	}
	monday := today.AddDate(0, 0, -(int(today.Weekday())+6)%7)
	filters := []page.Filter{
		page.WhereIf(f.When == Overdue, "not done and day_date < ?", today),
		page.WhereIf(f.When == Today, "day_date = ?", today),
		page.WhereIf(f.When == ThisWeek, "day_date between ? and ?", monday, monday.AddDate(0, 0, 6)),
	}
	if f.Assignee != nil {
		filters = append(filters, page.Where("assignee_ids && ?", []uuid.UUID{*f.Assignee}))
	}
	if f.Done != nil {
		filters = append(filters, page.Where("done = ?", *f.Done))
	}
	if f.From != nil {
		filters = append(filters, page.Where("day_date >= ?", *f.From))
	}
	if f.To != nil {
		filters = append(filters, page.Where("day_date <= ?", *f.To))
	}
	return list.Page(ctx, db, req, f.Search, filters...)
}

// detailRow is an item as item_list has it, for its Detail.
type detailRow struct {
	ItemRow
	Done       bool         `db:"done"`
	Estimate   *int64       `db:"estimate"`
	Cost       *money.Money `db:"cost"`
	FinishedAt *time.Time   `db:"finished_at"`
	Notes      string       `db:"notes"`
	CreatedBy  uuid.UUID    `db:"created_by"`
}

func notFound() error { return problem.NotFound("") }

func get(ctx context.Context, db page.Querier, caller *authn.Principal, id uuid.UUID) (Detail, error) {
	rows, err := db.Query(ctx, `
		select id, title, day, at, assignee_names, status, version, done, estimate, cost, finished_at, notes, created_by
		  from item_list where id = $1`, id)
	if err != nil {
		return Detail{}, err
	}
	r, err := pgx.CollectExactlyOneRow(rows, pgx.RowToStructByName[detailRow])
	if errors.Is(err, pgx.ErrNoRows) {
		return Detail{}, notFound()
	}
	if err != nil {
		return Detail{}, err
	}
	ids, err := db.Query(ctx, `select user_id from item_assignee where item_id = $1`, id)
	if err != nil {
		return Detail{}, err
	}
	assignees, err := pgx.CollectRows(ids, pgx.RowTo[uuid.UUID])
	if err != nil {
		return Detail{}, err
	}
	d := Detail{ID: r.ID, Title: r.Title, Day: r.Day, At: r.At, Done: r.Done, Estimate: r.Estimate, Cost: r.Cost, FinishedAt: r.FinishedAt, AssigneeNames: r.AssigneeNames,
		Version: r.Version, Notes: r.Notes, CreatedBy: r.CreatedBy, CanDelete: mayDelete(caller, r.CreatedBy),
		CanEdit: caller.Has(ItemsWrite)}
	members, err := users.Members(ctx, db, assignees)
	if err != nil {
		return Detail{}, err
	}
	if d.People, err = activePeople(ctx, db); err != nil {
		return Detail{}, err
	}
	for _, m := range members {
		d.AssigneeIDs = append(d.AssigneeIDs, m.ID)
		// A deactivated assignee stays chosen among the people, inactive: shown, marked, never offered, and removed to save.
		if !m.Active {
			d.People = append(d.People, Choice{Value: m.ID, Label: m.Name, Inactive: true})
		}
	}
	return d, nil
}

// activePeople is the team's active members by name: who an item may be assigned to now.
func activePeople(ctx context.Context, db page.Querier) ([]Choice, error) {
	members, err := users.ActiveMembers(ctx, db)
	if err != nil {
		return nil, err
	}
	people := make([]Choice, len(members))
	for i, m := range members {
		people[i] = Choice{Value: m.ID, Label: m.Name}
	}
	return people, nil
}

func mayDelete(caller *authn.Principal, author uuid.UUID) bool {
	return caller.IdentityID == author || caller.Has(ItemsDeleteAny)
}

// create adds the item inside the addItem command's transaction.
func (s Service) create(ctx context.Context, tx pgx.Tx, caller *authn.Principal, in Input) (Detail, error) {
	if err := users.MustBeActive(ctx, tx, "assigneeIds", in.Assignees); err != nil {
		return Detail{}, err
	}
	now := s.Clock()
	var id uuid.UUID
	if err := tx.QueryRow(ctx, `
		insert into item (title, notes, day, at_time, done, estimate_minutes, cost_minor_units, cost_currency, finished_at,
		                  created_at, created_by, modified_at, modified_by)
		values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $10, $11) returning id`,
		in.Title, in.Notes, in.Day, in.At, in.Done, in.Estimate, costMinorUnits(in.Cost), costCurrency(in.Cost), in.FinishedAt,
		now, caller.IdentityID).Scan(&id); err != nil {
		return Detail{}, err
	}
	if err := assign(ctx, tx, id, in.Assignees); err != nil {
		return Detail{}, err
	}
	return get(ctx, tx, caller, id)
}

// Counts is how many items are open (not done), overdue (open, before today) and due today, in
// the team's zone, and whether any is overdue (what the dashboard's tone reads). Today is a to-do count: open, and today. It differs from the items query's
// when=today, which lists today's done items too.
func (s Service) Counts(ctx context.Context, db page.Querier) (ItemCounts, error) {
	today, err := s.today()
	if err != nil {
		return ItemCounts{}, err
	}
	var c ItemCounts
	rows, err := db.Query(ctx, `
		select count(*) filter (where not done),
		       count(*) filter (where not done and day_date < $1),
		       count(*) filter (where not done and day_date = $1)
		  from item_list`, today)
	if err != nil {
		return c, err
	}
	defer rows.Close()
	if !rows.Next() {
		return c, rows.Err()
	}
	if err := rows.Scan(&c.Open, &c.Overdue, &c.Today); err != nil {
		return c, err
	}
	c.AnyOverdue = c.Overdue > 0
	rows.Close()
	return c, rows.Err()
}

// update changes an item, from the version the caller last saw, inside the updateItem command's
// transaction.
func (s Service) update(ctx context.Context, tx pgx.Tx, caller *authn.Principal, id uuid.UUID, version int64, in Input) (Detail, error) {
	var current int64
	err := tx.QueryRow(ctx, `select version from item where id = $1 for update`, id).Scan(&current)
	if errors.Is(err, pgx.ErrNoRows) {
		return Detail{}, notFound()
	}
	if err != nil {
		return Detail{}, err
	}
	if current != version {
		return Detail{}, problem.StaleVersion()
	}
	if err := users.MustBeActive(ctx, tx, "assigneeIds", in.Assignees); err != nil {
		return Detail{}, err
	}
	if _, err := tx.Exec(ctx, `
		update item set title = $2, notes = $3, day = $4, at_time = $5, done = $6, estimate_minutes = $7,
		       cost_minor_units = $8, cost_currency = $9, finished_at = $10,
		       version = version + 1, modified_at = $11, modified_by = $12
		 where id = $1`,
		id, in.Title, in.Notes, in.Day, in.At, in.Done, in.Estimate, costMinorUnits(in.Cost), costCurrency(in.Cost), in.FinishedAt,
		s.Clock(), caller.IdentityID); err != nil {
		return Detail{}, err
	}
	if _, err := tx.Exec(ctx, `delete from item_assignee where item_id = $1`, id); err != nil {
		return Detail{}, err
	}
	if err := assign(ctx, tx, id, in.Assignees); err != nil {
		return Detail{}, err
	}
	return get(ctx, tx, caller, id)
}

// remove deletes an item inside the deleteItem command's transaction: the caller must be its
// author or hold ItemsDeleteAny.
func remove(ctx context.Context, tx pgx.Tx, caller *authn.Principal, id uuid.UUID) error {
	var author uuid.UUID
	err := tx.QueryRow(ctx, `select created_by from item where id = $1 for update`, id).Scan(&author)
	if errors.Is(err, pgx.ErrNoRows) {
		return notFound()
	}
	if err != nil {
		return err
	}
	if !mayDelete(caller, author) {
		return problem.Forbidden()
	}
	_, err = tx.Exec(ctx, `delete from item where id = $1`, id)
	return err
}

func assign(ctx context.Context, tx pgx.Tx, id uuid.UUID, people []uuid.UUID) error {
	_, err := tx.Exec(ctx, `insert into item_assignee (item_id, user_id) select $1, unnest($2::uuid[])`, id, people)
	return err
}

// costMinorUnits and costCurrency are an item's cost as its two columns; nil is no cost.
func costMinorUnits(cost *money.Money) *int64 {
	if cost == nil {
		return nil
	}
	return &cost.MinorUnits
}

func costCurrency(cost *money.Money) *money.Currency {
	if cost == nil {
		return nil
	}
	return &cost.Currency
}

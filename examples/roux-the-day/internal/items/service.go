package items

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/jwcarman/roux/authn"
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

func (s Service) list(ctx context.Context, db page.Querier, req page.Request, f Filter) (page.Page[Row], error) {
	today, err := s.today()
	if err != nil {
		return page.Page[Row]{}, err
	}
	monday := today.AddDate(0, 0, -(int(today.Weekday())+6)%7)
	filters := []page.Filter{
		page.WhereIf(f.When == Overdue, "not done and day < ?", today),
		page.WhereIf(f.When == Today, "day = ?", today),
		page.WhereIf(f.When == ThisWeek, "day between ? and ?", monday, monday.AddDate(0, 0, 6)),
	}
	if f.Assignee != nil {
		filters = append(filters, page.Where("assignee_ids && ?", []uuid.UUID{*f.Assignee}))
	}
	if f.Done != nil {
		filters = append(filters, page.Where("done = ?", *f.Done))
	}
	if f.From != nil {
		filters = append(filters, page.Where("day >= ?", *f.From))
	}
	if f.To != nil {
		filters = append(filters, page.Where("day <= ?", *f.To))
	}
	return list.Page(ctx, db, req, f.Search, filters...)
}

// Detail is an item as its dialog shows it.
type Detail struct {
	Row
	Notes     string         `json:"notes" db:"notes"`
	Assignees []users.Member `json:"assignees" db:"-"` // a deactivated one must be replaced to save the item
	CreatedBy uuid.UUID      `json:"createdBy" db:"created_by"`
	// CanDelete is whether the caller may delete it: its author, or an owner.
	CanDelete bool `json:"canDelete" db:"-"`
}

func notFound() error { return problem.NotFound("") }

func get(ctx context.Context, db page.Querier, caller *authn.Principal, id uuid.UUID) (Detail, error) {
	rows, err := db.Query(ctx, `
		select id, title, day_text, at_text, done, assignee_names, version, notes, created_by
		  from item_list where id = $1`, id)
	if err != nil {
		return Detail{}, err
	}
	d, err := pgx.CollectExactlyOneRow(rows, pgx.RowToStructByName[Detail])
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
	if d.Assignees, err = users.Members(ctx, db, assignees); err != nil {
		return Detail{}, err
	}
	d.CanDelete = mayDelete(caller, d.CreatedBy)
	return d, nil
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
		insert into item (title, notes, day, at_time, done, created_at, created_by, modified_at, modified_by)
		values ($1, $2, $3, $4, $5, $6, $7, $6, $7) returning id`,
		in.Title, in.Notes, in.Day, in.At, in.Done, now, caller.IdentityID).Scan(&id); err != nil {
		return Detail{}, err
	}
	if err := assign(ctx, tx, id, in.Assignees); err != nil {
		return Detail{}, err
	}
	return get(ctx, tx, caller, id)
}

// ItemCounts is what the day's summary shows.
type ItemCounts struct {
	Open    int `json:"open"`    // not done
	Overdue int `json:"overdue"` // open, and before today
	// Today is a to-do count: open, and today. It differs from the items query's when=today,
	// which lists today's done items too.
	Today int `json:"today"`
}

// Counts is how many items are open, overdue and due today, in the team's zone.
func (s Service) Counts(ctx context.Context, db page.Querier) (ItemCounts, error) {
	today, err := s.today()
	if err != nil {
		return ItemCounts{}, err
	}
	var c ItemCounts
	rows, err := db.Query(ctx, `
		select count(*) filter (where not done),
		       count(*) filter (where not done and day < $1),
		       count(*) filter (where not done and day = $1)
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
		update item set title = $2, notes = $3, day = $4, at_time = $5, done = $6,
		       version = version + 1, modified_at = $7, modified_by = $8
		 where id = $1`,
		id, in.Title, in.Notes, in.Day, in.At, in.Done, s.Clock(), caller.IdentityID); err != nil {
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

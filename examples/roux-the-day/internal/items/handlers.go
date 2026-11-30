package items

import (
	"context"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/google/uuid"

	"github.com/jwcarman/roux/authn"
	"github.com/jwcarman/roux/page"
	"github.com/jwcarman/roux/problem"
)

// The items' endpoints (items.contract.json): Service implements the generated Handlers. Each is
// thin; the work is the service's.

func itemRow(r Row) ItemRow {
	status := ItemRowStatusOpen
	if r.Done {
		status = ItemRowStatusDone
	}
	return ItemRow{ID: r.ID, Title: r.Title, Day: r.Day, At: r.At, AssigneeNames: r.AssigneeNames, Status: status, Version: r.Version}
}

// filter is the list's filter for the args, as the caller asks; a To before From is a 400 on to.
func (a ItemsArgs) filter(caller *authn.Principal, search string) (Filter, error) {
	f := Filter{Search: search, From: a.From, To: a.To}
	if a.When != nil {
		f.When = When(*a.When)
	}
	if f.From != nil && f.To != nil && f.To.Before(*f.From) {
		return Filter{}, problem.InvalidField("to", "Must not be before from")
	}
	if a.Status != nil {
		f.Done = new(*a.Status == ItemsArgsStatusDone)
	}
	if a.Assignee != nil && *a.Assignee == ItemsArgsAssigneeMe {
		f.Assignee = &caller.IdentityID
	}
	return f, nil
}

func (s Service) Items(ctx context.Context, db page.Querier, caller *authn.Principal, req page.Request, search string, args ItemsArgs) (page.Page[ItemRow], error) {
	f, err := args.filter(caller, search)
	if err != nil {
		return page.Page[ItemRow]{}, err
	}
	pg, err := s.list(ctx, db, req, f)
	if err != nil {
		return page.Page[ItemRow]{}, err
	}
	rows := make([]ItemRow, len(pg.Data))
	for i, r := range pg.Data {
		rows[i] = itemRow(r)
	}
	return page.Page[ItemRow]{Data: rows, Pagination: pg.Pagination}, nil
}

func (s Service) ItemCounts(ctx context.Context, db page.Querier, _ *authn.Principal) (ItemCounts, error) {
	return s.Counts(ctx, db)
}

func (s Service) Item(ctx context.Context, db page.Querier, caller *authn.Principal, args ItemArgs) (Detail, error) {
	return get(ctx, db, caller, args.ID)
}

// AddItem is a quick add, all day, for the caller. No day is today, in the team's zone.
func (s Service) AddItem(ctx context.Context, tx pgx.Tx, caller *authn.Principal, in AddItem) (Added, error) {
	var day time.Time
	if in.Day != nil {
		day = *in.Day
	} else {
		today, err := s.today()
		if err != nil {
			return Added{}, err
		}
		day = today
	}
	d, err := s.create(ctx, tx, caller, Input{Title: in.Title, Day: day, At: pgtype.Time{}, Assignees: []uuid.UUID{caller.IdentityID}})
	return Added{ID: d.ID}, err
}

func (s Service) UpdateItem(ctx context.Context, tx pgx.Tx, caller *authn.Principal, in UpdateItem) (Detail, error) {
	return s.update(ctx, tx, caller, in.ID, in.Version, in.input())
}

func (s Service) DeleteItem(ctx context.Context, tx pgx.Tx, caller *authn.Principal, in DeleteItem) (Deleted, error) {
	return Deleted(in), remove(ctx, tx, caller, in.ID)
}

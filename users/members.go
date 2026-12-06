package users

import (
	"context"
	"slices"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/jwcarman/roux/authz"
	"github.com/jwcarman/roux/page"
	"github.com/jwcarman/roux/problem"
)

// MustBeActiveMembers is the message for an id that is not an active member of the team.
const MustBeActiveMembers = "Must be active members of the team"

// MustBeActiveMembersWith is the message for an id that is not an active member holding the permission the work
// needs (MustBeActiveWith).
const MustBeActiveMembersWith = "Must be active members who may do this work"

// holds is the SQL condition that the member u holds one of the role ids in the placeholder (`$2`):
// the roles holding a permission (authz.Roles.Holding).
func holds(placeholder string) string {
	return `exists (select 1 from roux_identity_role ir
		where ir.identity_id = u.id and ir.role = any(` + placeholder + `))`
}

// Member is someone a feature refers to (assigns work to, lists as attending): their name, and
// whether they are still active, for a feature that keeps people who have since left.
type Member struct {
	ID     uuid.UUID `json:"id" db:"id"`
	Name   string    `json:"name" db:"display_name"`
	Active bool      `json:"active" db:"active"`
}

// MustBeActive refuses ids that are not active members of the team (unknown, or deactivated) as a
// 400 on field, for a feature about to refer to them: run it in the transaction that does. The
// same id twice is one member; no ids pass.
func MustBeActive(ctx context.Context, db page.Querier, field string, ids []uuid.UUID) error {
	return mustBe(ctx, db, field, ids, MustBeActiveMembers, `
		select count(*) from roux_user u join roux_identity i on i.id = u.id
		 where u.id = any($1) and i.status = 'ACTIVE'`)
}

// MustBeActiveWith refuses ids that are not active members holding permission through a role (unknown,
// deactivated, or not someone who does this work) as a 400 on field: MustBeActive for work only some may do (a
// job's plumber, who holds jobs.work). roles is the app's (app.Kit.Roles). Run it in the transaction that stores
// them.
func MustBeActiveWith(ctx context.Context, db page.Querier, roles authz.Roles, field, permission string, ids []uuid.UUID) error {
	return mustBe(ctx, db, field, ids, MustBeActiveMembersWith, `
		select count(*) from roux_user u join roux_identity i on i.id = u.id
		 where u.id = any($1) and i.status = 'ACTIVE' and `+holds("$2"), holding(roles, permission))
}

// mustBe refuses ids unless count (given the distinct ids, then args) counts each of them.
func mustBe(ctx context.Context, db page.Querier, field string, ids []uuid.UUID, message, count string, args ...any) error {
	distinct := slices.Clone(ids)
	slices.SortFunc(distinct, func(a, b uuid.UUID) int { return slices.Compare(a[:], b[:]) })
	distinct = slices.Compact(distinct)
	if len(distinct) == 0 {
		return nil
	}
	var n int
	if err := db.QueryRow(ctx, count, append([]any{distinct}, args...)...).Scan(&n); err != nil {
		return err
	}
	if n != len(distinct) {
		return problem.InvalidField(field, message)
	}
	return nil
}

// Members is the members among ids, by name (ignoring case) then id; an id that is no member is
// left out.
func Members(ctx context.Context, db page.Querier, ids []uuid.UUID) ([]Member, error) {
	rows, err := db.Query(ctx, `
		select u.id, u.display_name, i.status = 'ACTIVE' as active
		  from roux_user u join roux_identity i on i.id = u.id
		 where u.id = any($1)
		 order by lower(u.display_name), u.id`, ids)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByName[Member])
}

// ActiveMembers is every active member of the team, by name (ignoring case) then id: the people a
// feature may assign or invite now (an assignee picker's options). Store a chosen id only after
// MustBeActive, in the transaction that stores it: someone may leave in between.
func ActiveMembers(ctx context.Context, db page.Querier) ([]Member, error) {
	rows, err := db.Query(ctx, `
		select u.id, u.display_name, true as active
		  from roux_user u join roux_identity i on i.id = u.id
		 where i.status = 'ACTIVE'
		 order by lower(u.display_name), u.id`)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByName[Member])
}

// ActiveMembersWith is every active member who holds permission through a role, by name (ignoring case) then id: the
// people work only some may do can go to (a job's plumber picker: those who hold jobs.work). Store a chosen id only
// after MustBeActiveWith, in the transaction that stores it. roles is the app's (app.Kit.Roles).
func ActiveMembersWith(ctx context.Context, db page.Querier, roles authz.Roles, permission string) ([]Member, error) {
	rows, err := db.Query(ctx, `
		select u.id, u.display_name, true as active
		  from roux_user u join roux_identity i on i.id = u.id
		 where i.status = 'ACTIVE' and `+holds("$1")+`
		 order by lower(u.display_name), u.id`, holding(roles, permission))
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByName[Member])
}

// holding is the ids of the roles holding permission, never nil (any($n) of a nil array matches nothing, as it should).
func holding(roles authz.Roles, permission string) []string {
	ids := roles.Holding(permission)
	if ids == nil {
		return []string{}
	}
	return ids
}

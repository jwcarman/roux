package items

import (
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/jwcarman/roux/money"
)

// Input is a valid write, as the service stores it.
type Input struct {
	Title, Notes string
	Day          time.Time    // a date, at midnight UTC
	At           pgtype.Time  // not Valid: all day
	Assignees    []uuid.UUID  // distinct; the contract checked there are 1 to 50
	Estimate     *int64       // minutes, 0 to 1440 as the contract checked; nil: no estimate
	Cost         *money.Money // in the organization's currency, not negative, as the contract checked; nil: none
	FinishedAt   *time.Time   // when it was finished, logged by hand; nil: not logged
	Done         bool
}

// Validate is addItem's rule beyond the contract's limits: each person once.
func (a AddItem) Validate() (AddItem, error) {
	a.AssigneeIDs = distinct(a.AssigneeIDs)
	return a, nil
}

// Validate is updateItem's rule beyond the contract's limits: each person once.
func (u UpdateItem) Validate() (UpdateItem, error) {
	u.AssigneeIDs = distinct(u.AssigneeIDs)
	return u, nil
}

// distinct is ids with each one once, in the order first given.
func distinct(ids []uuid.UUID) []uuid.UUID {
	var once []uuid.UUID
	for _, id := range ids {
		if !slices.Contains(once, id) {
			once = append(once, id)
		}
	}
	return once
}

func (u UpdateItem) input() Input {
	in := Input{Title: u.Title, Day: u.Day, Assignees: u.AssigneeIDs, Estimate: u.Estimate, Cost: u.Cost, FinishedAt: u.FinishedAt, Done: u.Done != nil && *u.Done}
	if u.Notes != nil {
		in.Notes = *u.Notes
	}
	in.At = timeOfDay(u.At)
	return in
}

// timeOfDay is a time the contract checked is HH:mm, as stored; none is all day.
func timeOfDay(at *string) pgtype.Time {
	if at == nil {
		return pgtype.Time{}
	}
	t, _ := time.Parse("15:04", *at) // the contract checked it is HH:mm
	return pgtype.Time{Microseconds: int64(t.Hour()*3600+t.Minute()*60) * 1_000_000, Valid: true}
}

// Validate is deleteItem's rule: the contract's id is all it needs.
func (d DeleteItem) Validate() (DeleteItem, error) { return d, nil }

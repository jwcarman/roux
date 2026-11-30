package items

import (
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"

	"github.com/jwcarman/roux/problem"
)

// The limits of an item (migrations/001_items.sql checks the lengths too).
const (
	MaxTitle     = 120
	MaxNotes     = 2000
	MaxAssignees = 50
)

// Input is a valid write, as the service stores it.
type Input struct {
	Title, Notes string
	Day          time.Time   // a date, at midnight UTC
	At           pgtype.Time // not Valid: all day
	Assignees    []uuid.UUID // distinct, 1 to MaxAssignees
	Done         bool
}

// title is a title's rule: trimmed, 1 to MaxTitle characters.
func title(s string, bad func(field, message string)) string {
	t := strings.TrimSpace(s)
	switch n := utf8.RuneCountInString(t); {
	case n == 0:
		bad("title", problem.MustNotBeBlank)
	case n > MaxTitle:
		bad("title", problem.MustBeBetween(1, MaxTitle))
	}
	return t
}

// violations collects what Validate refuses.
type violations []problem.Violation

func (v *violations) add(field, message string) {
	*v = append(*v, problem.Violation{Field: field, Message: message})
}

func (v violations) err() error {
	if len(v) == 0 {
		return nil
	}
	return problem.Validation(v...)
}

// Validate is addItem's rule: a title.
func (a AddItem) Validate() (AddItem, error) {
	var v violations
	a.Title = title(a.Title, v.add)
	return a, v.err()
}

// Validate is updateItem's rules: a title, notes of at most MaxNotes, 1 to MaxAssignees people.
func (u UpdateItem) Validate() (UpdateItem, error) {
	var v violations
	u.Title = title(u.Title, v.add)
	if u.Notes != nil {
		notes := strings.TrimSpace(*u.Notes)
		if utf8.RuneCountInString(notes) > MaxNotes {
			v.add("notes", problem.MustBeBetween(0, MaxNotes))
		}
		u.Notes = &notes
	}
	var distinct []uuid.UUID
	for _, id := range u.AssigneeIDs {
		if !slices.Contains(distinct, id) {
			distinct = append(distinct, id)
		}
	}
	switch {
	case len(distinct) == 0:
		v.add("assigneeIds", problem.MustNotBeEmpty)
	case len(distinct) > MaxAssignees:
		v.add("assigneeIds", problem.MustBeBetween(1, MaxAssignees))
	}
	u.AssigneeIDs = distinct
	return u, v.err()
}

// input is the edit as the service stores it.
func (u UpdateItem) input() Input {
	in := Input{Title: u.Title, Day: u.Day, Assignees: u.AssigneeIDs, Done: u.Done != nil && *u.Done}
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

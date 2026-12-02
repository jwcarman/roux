// Package proof is a feature built the way an app builds one, from things.contract.json: its
// tests prove that the generated code compiles against hand-written handlers and serves what the
// contract says. Nothing imports it.
package proof

import (
	"context"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/jwcarman/roux/activity"
	"github.com/jwcarman/roux/authn"
	"github.com/jwcarman/roux/links"
	"github.com/jwcarman/roux/page"
	"github.com/jwcarman/roux/problem"
)

// Service keeps things in memory: the proof is about the generated code, not storage.
type Service struct {
	Clock func() time.Time

	mu     sync.Mutex
	rows   []ThingRow
	notes  []NoteThing
	prices []PriceThing
	likes  []string
	asked  page.Request
}

// Asked is the page request the things query last got.
func (s *Service) Asked() page.Request {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.asked
}

func (s *Service) Now() time.Time { return s.Clock() }

func (s *Service) Things(_ context.Context, _ page.Querier, _ *authn.Principal, req page.Request, search string, args ThingsArgs) (page.Page[ThingRow], error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.asked = req
	var out []ThingRow
	for _, r := range s.rows {
		switch {
		case args.Size != nil && string(*args.Size) != string(r.Size):
		case args.From != nil && r.MadeOn < args.From.Format(time.DateOnly):
		case search != "" && !strings.Contains(strings.ToLower(r.Name), strings.ToLower(search)):
		default:
			out = append(out, r)
		}
	}
	return page.Slice(out, req), nil
}

func (s *Service) Thing(_ context.Context, _ page.Querier, _ *authn.Principal, args ThingArgs) (ThingRow, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	i := slices.IndexFunc(s.rows, func(r ThingRow) bool { return r.ID == args.ID })
	if i < 0 {
		return ThingRow{}, problem.NotFound("")
	}
	return s.rows[i], nil
}

func (s *Service) ThingCount(context.Context, page.Querier, *authn.Principal) (Added, error) {
	return Added{}, nil
}

func (s *Service) SharedThings(_ context.Context, _ page.Querier, link links.Link, req page.Request) (page.Page[ThingRow], error) {
	return page.Slice([]ThingRow{{ID: link.Subject, Name: "Shared"}}, req), nil
}

func (s *Service) SharedThing(_ context.Context, _ page.Querier, link links.Link) (Added, error) {
	return Added{ID: link.Subject}, nil
}

func (s *Service) SharedPart(_ context.Context, _ page.Querier, link links.Link, args SharedPartArgs) (Added, error) {
	if args.Part != "lid" {
		return Added{}, problem.NotFound("")
	}
	return Added{ID: link.Subject}, nil
}

func (s *Service) LikeThing(_ context.Context, _ pgx.Tx, link links.Link, in LikeThing) (Added, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.likes = append(s.likes, in.Note)
	return Added{ID: link.Subject}, nil
}

// Likes is what likeThing was handed.
func (s *Service) Likes() []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return slices.Clone(s.likes)
}

func (in LikeThing) Validate() (LikeThing, error) { return in, nil }

func (s *Service) AddThing(_ context.Context, _ pgx.Tx, _ *authn.Principal, in AddThing) (Added, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	id := uuid.New()
	s.rows = append(s.rows, ThingRow{ID: id, Name: in.Name, Size: ThingRowSize(in.Size), MadeOn: in.MadeOn.Format(time.DateOnly),
		At: in.At, Tags: in.Tags, AddedAt: s.Clock()})
	return Added{ID: id}, nil
}

// Validate is addThing's own rule: a name, trimmed.
func (in AddThing) Validate() (AddThing, error) {
	in.Name = strings.TrimSpace(in.Name)
	if in.Name == "" {
		return in, problem.Validation(problem.Violation{Field: "name", Message: problem.MustNotBeBlank})
	}
	return in, nil
}

// ThingHistory is a thing's activity, newest first: a query with no sorts.
func (s *Service) ThingHistory(ctx context.Context, db page.Querier, _ *authn.Principal, req page.Request, args ThingHistoryArgs) (page.Page[activity.Entry], error) {
	return activity.History(ctx, db, nil, args.ID, req)
}

// NoteThing keeps the clean input, so a test sees what the generated checks hand the handler.
func (s *Service) NoteThing(_ context.Context, _ pgx.Tx, _ *authn.Principal, in NoteThing) (Added, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.notes = append(s.notes, in)
	return Added{ID: uuid.New()}, nil
}

// Notes is every noteThing input the service was handed.
func (s *Service) Notes() []NoteThing {
	s.mu.Lock()
	defer s.mu.Unlock()
	return slices.Clone(s.notes)
}

// Validate is noteThing's own rule: none; the contract's limits are all it has.
func (in NoteThing) Validate() (NoteThing, error) { return in, nil }

// PriceThing adds a thing that costs its price, and keeps the clean input.
func (s *Service) PriceThing(_ context.Context, _ pgx.Tx, _ *authn.Principal, in PriceThing) (Added, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.prices = append(s.prices, in)
	id := uuid.New()
	s.rows = append(s.rows, ThingRow{ID: id, Name: in.Name, Size: ThingRowSize("small"), MadeOn: "2026-11-24",
		Tags: []string{}, AddedAt: s.Clock(), Cost: &in.Price})
	return Added{ID: id}, nil
}

// Prices is every priceThing input the service was handed.
func (s *Service) Prices() []PriceThing {
	s.mu.Lock()
	defer s.mu.Unlock()
	return slices.Clone(s.prices)
}

// Validate is priceThing's own rule: none.
func (in PriceThing) Validate() (PriceThing, error) { return in, nil }

// ShapeThing takes one of every kind, to prove each kind's messages (contracts/shapes.json).
func (s *Service) ShapeThing(context.Context, pgx.Tx, *authn.Principal, ShapeThing) (Added, error) {
	return Added{ID: uuid.New()}, nil
}

// Validate is shapeThing's own rule: none.
func (in ShapeThing) Validate() (ShapeThing, error) { return in, nil }

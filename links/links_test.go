package links_test

import (
	"context"
	"errors"
	"net/http"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/jwcarman/roux/links"
	"github.com/jwcarman/roux/pgdb"
	"github.com/jwcarman/roux/pgtest"
	"github.com/jwcarman/roux/problem"
)

var noon = time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC)

func setup(t *testing.T) *pgxpool.Pool {
	t.Helper()
	pool := pgtest.Pool(t, "links")
	if err := pgdb.Migrate(context.Background(), pool, links.Migration); err != nil {
		t.Fatal(err)
	}
	return pool
}

func gone(t *testing.T, err error) {
	t.Helper()
	var p *problem.Problem
	if !errors.As(err, &p) || p.Status != http.StatusGone {
		t.Fatalf("want 410 Gone, got %v", err)
	}
}

func TestAnIssuedLinkOpensItsRecord(t *testing.T) {
	pool := setup(t)
	ctx := context.Background()
	subject := uuid.New()

	token, err := links.Issue(ctx, pool, noon, "estimate", subject)
	if err != nil {
		t.Fatal(err)
	}
	if len(token) < 43 {
		t.Fatalf("token %q is too short to be unguessable", token)
	}
	link, err := links.Open(ctx, pool, noon, "estimate", token)
	if err != nil {
		t.Fatal(err)
	}
	if link != (links.Link{Kind: "estimate", Subject: subject}) {
		t.Fatalf("opened %+v", link)
	}
}

func TestTheTokenIsNotStored(t *testing.T) {
	pool := setup(t)
	ctx := context.Background()
	token, err := links.Issue(ctx, pool, noon, "estimate", uuid.New())
	if err != nil {
		t.Fatal(err)
	}
	var found bool
	if err := pool.QueryRow(ctx, `select exists (select 1 from roux_link where token_hash = $1)`, token).Scan(&found); err != nil {
		t.Fatal(err)
	}
	if found {
		t.Fatal("the token itself is stored")
	}
}

func TestALinkOpensOnlyItsOwnKind(t *testing.T) {
	pool := setup(t)
	ctx := context.Background()
	token, err := links.Issue(ctx, pool, noon, "estimate", uuid.New())
	if err != nil {
		t.Fatal(err)
	}
	_, err = links.Open(ctx, pool, noon, "invoice", token)
	gone(t, err)
}

func TestAnUnknownTokenIsGone(t *testing.T) {
	pool := setup(t)
	_, err := links.Open(context.Background(), pool, noon, "estimate", "not-a-token")
	gone(t, err)
}

func TestIssuingAgainStopsTheEarlierLink(t *testing.T) {
	pool := setup(t)
	ctx := context.Background()
	subject := uuid.New()
	first, err := links.Issue(ctx, pool, noon, "estimate", subject)
	if err != nil {
		t.Fatal(err)
	}
	second, err := links.Issue(ctx, pool, noon.Add(time.Hour), "estimate", subject)
	if err != nil {
		t.Fatal(err)
	}
	_, err = links.Open(ctx, pool, noon, "estimate", first)
	gone(t, err)
	if _, err := links.Open(ctx, pool, noon, "estimate", second); err != nil {
		t.Fatalf("the new link: %v", err)
	}
}

func TestARevokedLinkIsGone(t *testing.T) {
	pool := setup(t)
	ctx := context.Background()
	subject := uuid.New()
	token, err := links.Issue(ctx, pool, noon, "invoice", subject)
	if err != nil {
		t.Fatal(err)
	}
	if err := links.Revoke(ctx, pool, noon, "invoice", subject); err != nil {
		t.Fatal(err)
	}
	_, err = links.Open(ctx, pool, noon, "invoice", token)
	gone(t, err)
}

func TestOpeningRecordsTheFirstView(t *testing.T) {
	pool := setup(t)
	ctx := context.Background()
	subject := uuid.New()
	token, err := links.Issue(ctx, pool, noon, "estimate", subject)
	if err != nil {
		t.Fatal(err)
	}
	viewed := func() *time.Time {
		var at *time.Time
		if err := pool.QueryRow(ctx, `select first_viewed_at from roux_link where kind = 'estimate' and subject = $1 and revoked_at is null`, subject).Scan(&at); err != nil {
			t.Fatal(err)
		}
		return at
	}
	if viewed() != nil {
		t.Fatal("viewed before it was opened")
	}
	for _, at := range []time.Time{noon.Add(time.Hour), noon.Add(2 * time.Hour)} {
		if _, err := links.Open(ctx, pool, at, "estimate", token); err != nil {
			t.Fatal(err)
		}
	}
	if got := viewed(); got == nil || !got.Equal(noon.Add(time.Hour)) {
		t.Fatalf("first viewed at %v, want the first opening", got)
	}
}

func TestAKindMustBeALowerCaseWord(t *testing.T) {
	pool := setup(t)
	if _, err := links.Issue(context.Background(), pool, noon, "Estimate Link", uuid.New()); err == nil {
		t.Fatal("a kind with a space and capitals was taken")
	}
}

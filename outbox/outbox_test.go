package outbox_test

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/jwcarman/roux/outbox"
	"github.com/jwcarman/roux/pgdb"
	"github.com/jwcarman/roux/pgtest"
)

var noon = time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC)

func migrated(t *testing.T, schema string) *pgxpool.Pool {
	t.Helper()
	pool := pgtest.Pool(t, schema)
	if err := pgdb.Migrate(context.Background(), pool, outbox.Migration); err != nil {
		t.Fatal(err)
	}
	return pool
}

// message inserts a message row as Enqueue does, queued at the given moment.
func message(t *testing.T, pool *pgxpool.Pool, about outbox.About, channel, to string, at time.Time) uuid.UUID {
	t.Helper()
	id := uuid.New()
	if _, err := pool.Exec(context.Background(), `insert into roux_message (id, about_kind, about_id, channel, name, to_address, queued_at, updated_at)
		values ($1, $2, $3, $4, 'estimate-sent', $5, $6, $6)`, id, about.Kind, about.ID, channel, to, at); err != nil {
		t.Fatal(err)
	}
	return id
}

func status(t *testing.T, pool *pgxpool.Pool, id uuid.UUID) outbox.Status {
	t.Helper()
	var s outbox.Status
	if err := pool.QueryRow(context.Background(), `select status from roux_message where id = $1`, id).Scan(&s); err != nil {
		t.Fatal(err)
	}
	return s
}

func update(t *testing.T, pool *pgxpool.Pool, id uuid.UUID, s outbox.Status, reason string) {
	t.Helper()
	if err := outbox.Update(context.Background(), pool, id, s, reason, noon); err != nil {
		t.Fatal(err)
	}
}

func TestUpdateOnlyMovesForward(t *testing.T) {
	pool := migrated(t, "outbox_forward")
	id := message(t, pool, outbox.About{Kind: "estimate", ID: uuid.New()}, "email", "dana@example.com", noon)
	update(t, pool, id, outbox.Delivered, "")
	update(t, pool, id, outbox.Sent, "")
	update(t, pool, id, outbox.Failed, "too late")
	if got := status(t, pool, id); got != outbox.Delivered {
		t.Fatalf("status %s, want delivered", got)
	}
}

func TestUpdateBeforeSentStillLands(t *testing.T) {
	pool := migrated(t, "outbox_early")
	id := message(t, pool, outbox.About{Kind: "estimate", ID: uuid.New()}, "text", "+16145550142", noon)
	update(t, pool, id, outbox.Delivered, "")
	if got := status(t, pool, id); got != outbox.Delivered {
		t.Fatalf("status %s, want delivered", got)
	}
}

func TestUpdateOfAnUnknownIDIsIgnored(t *testing.T) {
	pool := migrated(t, "outbox_unknown")
	id := message(t, pool, outbox.About{Kind: "estimate", ID: uuid.New()}, "email", "dana@example.com", noon)
	update(t, pool, uuid.New(), outbox.Delivered, "")
	if got := status(t, pool, id); got != outbox.Queued {
		t.Fatalf("status %s, want queued", got)
	}
}

type delivery struct {
	state            string
	warning, failure *string
	found            bool
}

func rollup(t *testing.T, pool *pgxpool.Pool, about outbox.About) delivery {
	t.Helper()
	var d delivery
	err := pool.QueryRow(context.Background(), `select state, warning, failure from roux_delivery where about_kind = $1 and about_id = $2`,
		about.Kind, about.ID).Scan(&d.state, &d.warning, &d.failure)
	if err == nil {
		d.found = true
	}
	return d
}

func text(s *string) string {
	if s == nil {
		return "<null>"
	}
	return *s
}

func TestDeliveryRollup(t *testing.T) {
	pool := migrated(t, "outbox_rollup")
	const email, phone = "dana@exmaple.com", "+16145550142"
	bounced := "Email to dana@exmaple.com bounced"
	cases := []struct {
		name                    string
		arrange                 func(about outbox.About)
		state, warning, failure string
	}{
		{"an email delivered", func(a outbox.About) {
			update(t, pool, message(t, pool, a, "email", email, noon), outbox.Delivered, "")
		}, "delivered", "<null>", "<null>"},
		{"a bounce and a delivered text", func(a outbox.About) {
			update(t, pool, message(t, pool, a, "email", email, noon), outbox.Bounced, "mailbox does not exist")
			update(t, pool, message(t, pool, a, "text", phone, noon), outbox.Delivered, "")
		}, "delivered", bounced, "<null>"},
		{"a bounce and a failed text", func(a outbox.About) {
			update(t, pool, message(t, pool, a, "email", email, noon), outbox.Bounced, "mailbox does not exist")
			update(t, pool, message(t, pool, a, "text", phone, noon), outbox.Failed, "30003")
		}, "not_delivered", "<null>", bounced + "; Text to +16145550142 failed"},
		{"a bounce and a queued text", func(a outbox.About) {
			update(t, pool, message(t, pool, a, "email", email, noon), outbox.Bounced, "mailbox does not exist")
			message(t, pool, a, "text", phone, noon)
		}, "sending", bounced, "<null>"},
		{"a bounce, then a newer email sent", func(a outbox.About) {
			update(t, pool, message(t, pool, a, "email", email, noon), outbox.Bounced, "mailbox does not exist")
			update(t, pool, message(t, pool, a, "email", "dana@example.com", noon.Add(time.Hour)), outbox.Sent, "")
		}, "sent", "<null>", "<null>"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			about := outbox.About{Kind: "estimate", ID: uuid.New()}
			c.arrange(about)
			d := rollup(t, pool, about)
			if !d.found || d.state != c.state || text(d.warning) != c.warning || text(d.failure) != c.failure {
				t.Fatalf("got %v %q %q %q, want %q %q %q", d.found, d.state, text(d.warning), text(d.failure), c.state, c.warning, c.failure)
			}
		})
	}
	if d := rollup(t, pool, outbox.About{Kind: "estimate", ID: uuid.New()}); d.found {
		t.Fatal("a record with no messages has a delivery row")
	}
}

func TestAboutCheck(t *testing.T) {
	for _, a := range []outbox.About{{}, {Kind: "estimate"}, {ID: uuid.New()}} {
		if err := a.Check(); err == nil || !strings.Contains(err.Error(), "outbox.About{Kind:") {
			t.Errorf("%+v: %v", a, err)
		}
	}
	if err := (outbox.About{Kind: "estimate", ID: uuid.New()}).Check(); err != nil {
		t.Fatal(err)
	}
}

func TestTheLatestMessageWinsATieOnTheClock(t *testing.T) {
	pool := migrated(t, "outbox_tie")
	about := outbox.About{Kind: "estimate", ID: uuid.New()}
	first := message(t, pool, about, "email", "dana@example.com", noon)
	update(t, pool, first, outbox.Bounced, "mailbox does not exist")
	second := message(t, pool, about, "email", "dana@example.com", noon) // sent again in the same instant
	update(t, pool, second, outbox.Sent, "")
	if d := rollup(t, pool, about); d.state != "sent" || d.failure != nil || d.warning != nil {
		t.Fatalf("%+v", d)
	}
}

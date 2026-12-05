package outbox_test

import (
	"context"
	"errors"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/jwcarman/roux/outbox"
	"github.com/jwcarman/roux/pgdb"
)

// mailbox is an email provider that records what it was given, failing as told.
type mailbox struct {
	mu    sync.Mutex
	sent  []outbox.Email
	fails []error
}

func (*mailbox) Name() string { return "mailbox" }

func (m *mailbox) SendEmail(_ context.Context, e outbox.Email) (string, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.sent = append(m.sent, e)
	if len(m.fails) > 0 {
		err := m.fails[0]
		m.fails = m.fails[1:]
		return "", err
	}
	return "PV-" + e.ID.String(), nil
}

func (m *mailbox) calls() []outbox.Email {
	m.mu.Lock()
	defer m.mu.Unlock()
	return append([]outbox.Email(nil), m.sent...)
}

// opened is an outbox on its own schema, with the email provider, not yet started.
func opened(t *testing.T, pool *pgxpool.Pool, provider outbox.EmailProvider) *outbox.Outbox {
	t.Helper()
	o := outbox.New(outbox.Config{Clock: func() time.Time { return noon }, PollOnly: true, Workers: 2})
	o.UseEmail(provider)
	if err := o.Open(context.Background(), pool); err != nil {
		t.Fatal(err)
	}
	return o
}

func started(t *testing.T, o *outbox.Outbox) {
	t.Helper()
	if err := o.Start(context.Background()); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := o.Stop(context.Background()); err != nil {
			t.Error(err)
		}
	})
}

func wait(t *testing.T, o *outbox.Outbox) {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := o.Wait(ctx); err != nil {
		t.Fatal(err)
	}
}

var estimate = outbox.About{Kind: "estimate", ID: uuid.MustParse("6f0c1e7a-2b7c-4d0e-9a51-0d5c2f6b1a11")}

func enqueue(t *testing.T, o *outbox.Outbox, tx pgx.Tx) uuid.UUID {
	t.Helper()
	e := outbox.Email{To: "dana@example.com", Subject: "Your estimate", Text: "See it", HTML: "<p>See it</p>"}
	id, err := o.EnqueueEmail(context.Background(), tx, estimate, "estimate-sent", e)
	if err != nil {
		t.Fatal(err)
	}
	return id
}

type row struct {
	status, provider, providerID, reason string
}

func read(t *testing.T, pool *pgxpool.Pool, id uuid.UUID) row {
	t.Helper()
	var r row
	if err := pool.QueryRow(context.Background(), `select status, coalesce(provider, ''), coalesce(provider_id, ''), coalesce(reason, '')
		from roux_message where id = $1`, id).Scan(&r.status, &r.provider, &r.providerID, &r.reason); err != nil {
		t.Fatal(err)
	}
	return r
}

func TestASentMessageIsDeliveredAfterCommit(t *testing.T) {
	pool := migrated(t)
	m := &mailbox{}
	o := opened(t, pool, m)
	started(t, o)
	tx, err := pool.Begin(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	defer pgdb.Rollback(context.Background(), tx)
	id := enqueue(t, o, tx)
	wait(t, o)
	if len(m.calls()) != 0 {
		t.Fatal("delivered before its transaction committed")
	}
	if err := tx.Commit(context.Background()); err != nil {
		t.Fatal(err)
	}
	wait(t, o)
	got := m.calls()
	if len(got) != 1 || got[0].ID != id || got[0].To != "dana@example.com" || got[0].Subject != "Your estimate" || got[0].HTML != "<p>See it</p>" {
		t.Fatalf("delivered %+v", got)
	}
	if r := read(t, pool, id); r.status != "sent" || r.providerID != "PV-"+id.String() || r.provider != "mailbox" {
		t.Fatalf("recorded %+v", r)
	}
}

func TestARolledBackSendSendsNothing(t *testing.T) {
	pool := migrated(t)
	m := &mailbox{}
	o := opened(t, pool, m)
	started(t, o)
	tx, err := pool.Begin(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	enqueue(t, o, tx)
	pgdb.Rollback(context.Background(), tx)
	wait(t, o)
	var n int
	if err := pool.QueryRow(context.Background(), `select count(*) from roux_message`).Scan(&n); err != nil || n != 0 || len(m.calls()) != 0 {
		t.Fatalf("%d messages, %d sent, %v", n, len(m.calls()), err)
	}
}

// committed enqueues one email in a transaction of its own and commits it.
func committed(t *testing.T, pool *pgxpool.Pool, o *outbox.Outbox) uuid.UUID {
	t.Helper()
	tx, err := pool.Begin(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	defer pgdb.Rollback(context.Background(), tx)
	id := enqueue(t, o, tx)
	if err := tx.Commit(context.Background()); err != nil {
		t.Fatal(err)
	}
	return id
}

func TestAPermanentRefusalFailsAtOnce(t *testing.T) {
	pool := migrated(t)
	m := &mailbox{fails: []error{outbox.Permanent(errors.New("invalid address"))}}
	o := opened(t, pool, m)
	started(t, o)
	id := committed(t, pool, o)
	wait(t, o)
	if r := read(t, pool, id); r.status != "failed" || !strings.Contains(r.reason, "invalid address") || len(m.calls()) != 1 {
		t.Fatalf("recorded %+v after %d calls", r, len(m.calls()))
	}
}

func TestATransientErrorIsRetried(t *testing.T) {
	pool := migrated(t)
	m := &mailbox{fails: []error{errors.New("connection reset")}}
	o := opened(t, pool, m)
	started(t, o)
	id := committed(t, pool, o)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	// The retry is due after River's backoff: make it due now rather than wait, looking again at the
	// outbox's own poll rate rather than hammering the pool.
	for len(m.calls()) < 2 {
		if _, err := pool.Exec(ctx, `update river_job set state = 'available', scheduled_at = now() where state = 'retryable'`); err != nil {
			t.Fatal(err)
		}
		select {
		case <-ctx.Done():
			t.Fatal("never retried")
		case <-time.After(25 * time.Millisecond):
		}
	}
	wait(t, o)
	if r := read(t, pool, id); r.status != "sent" {
		t.Fatalf("recorded %+v", r)
	}
}

func TestAJobSurvivesARestart(t *testing.T) {
	pool := migrated(t)
	first := &mailbox{}
	never := opened(t, pool, first)
	id := committed(t, pool, never)
	if err := never.Stop(context.Background()); err != nil {
		t.Fatal(err)
	}
	second := &mailbox{}
	o := opened(t, pool, second)
	started(t, o)
	wait(t, o)
	if len(first.calls()) != 0 || len(second.calls()) != 1 || read(t, pool, id).status != "sent" {
		t.Fatalf("first %d, second %d", len(first.calls()), len(second.calls()))
	}
}

func TestEnqueueRefusesAZeroAbout(t *testing.T) {
	pool := migrated(t)
	o := opened(t, pool, &mailbox{})
	tx, err := pool.Begin(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	defer pgdb.Rollback(context.Background(), tx)
	if _, err := o.EnqueueEmail(context.Background(), tx, outbox.About{}, "estimate-sent", outbox.Email{To: "dana@example.com"}); err == nil ||
		!strings.Contains(err.Error(), "outbox.About{Kind:") {
		t.Fatalf("got %v", err)
	}
}

func TestEnqueueBeforeOpenNamesTheFix(t *testing.T) {
	o := outbox.New(outbox.Config{Clock: time.Now})
	if _, err := o.EnqueueEmail(context.Background(), nil, estimate, "estimate-sent", outbox.Email{}); err == nil ||
		!strings.Contains(err.Error(), "Open") {
		t.Fatalf("got %v", err)
	}
}

// River stamps a job with the app's clock, and Wait judges it due by that clock too: compared with
// Postgres's now(), a container's clock a moment behind the app's made a message just queued look not
// yet due, and Wait returned before it was sent.
func TestWaitJudgesAMessageDueByTheAppsClock(t *testing.T) {
	pool := migrated(t)
	o := opened(t, pool, &mailbox{})
	tx, err := pool.Begin(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	enqueue(t, o, tx)
	if err := tx.Commit(context.Background()); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(context.Background(), `update river_job set scheduled_at = $1`, time.Now()); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 300*time.Millisecond)
	defer cancel()
	if err := o.Wait(ctx); err == nil {
		t.Fatal("Wait returned with a message still waiting to be sent")
	}
}

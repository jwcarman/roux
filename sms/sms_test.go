package sms_test

import (
	"context"
	"errors"
	"strings"
	"sync"
	"testing"
	"testing/fstest"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/jwcarman/roux/pgdb"
	"github.com/jwcarman/roux/pgtest"
	"github.com/jwcarman/roux/sms"
)

type onMyWay struct {
	Plumber string
	At      string
}

var files = fstest.MapFS{
	"texts/on-my-way.txt": {Data: []byte("{{.Values.Plumber}} from {{.App}} is on the way, arriving about {{.Values.At}}\n")},
}

var sample = onMyWay{Plumber: "Rosa Diaz", At: "2:15 PM"}

type phone struct {
	mu   sync.Mutex
	sent []sms.Message
	fail error
}

func (p *phone) Send(_ context.Context, m sms.Message) (string, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.fail != nil {
		return "", p.fail
	}
	p.sent = append(p.sent, m)
	return "SM" + string(rune('0'+len(p.sent))), nil
}

func (p *phone) all() []sms.Message {
	p.mu.Lock()
	defer p.mu.Unlock()
	return append([]sms.Message(nil), p.sent...)
}

var noon = time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC)

// withTx is a transaction's context that runs work after it commits, and its commit.
func withTx() (context.Context, func(context.Context)) {
	return pgdb.WithAfterCommit(context.Background())
}

// begin is a transaction for a test's Send, rolled back when the test ends.
func begin(t *testing.T, pool *pgxpool.Pool) pgx.Tx {
	t.Helper()
	tx, err := pool.Begin(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { pgdb.Rollback(context.Background(), tx) })
	return tx
}

func setup(t *testing.T) (*sms.Texter, *phone, *pgxpool.Pool) {
	t.Helper()
	pool := pgtest.Pool(t, "sms")
	if err := pgdb.Migrate(context.Background(), pool, sms.Migration); err != nil {
		t.Fatal(err)
	}
	p := &phone{}
	tx, err := sms.New(sms.Config{App: "Northside Plumbing", Region: "US", Sender: p, Pool: pool, Clock: func() time.Time { return noon }})
	if err != nil {
		t.Fatal(err)
	}
	return tx, p, pool
}

func TestATextGoesOutOnceItsTransactionCommits(t *testing.T) {
	texter, p, pool := setup(t)
	onMyWayText := sms.Define(files, "on-my-way", sample)

	ctx, commit := pgdb.WithAfterCommit(context.Background())
	if err := onMyWayText.Send(ctx, begin(t, pool), texter, "614-555-0142", sample); err != nil {
		t.Fatal(err)
	}
	texter.Wait()
	if len(p.all()) != 0 {
		t.Fatal("a text went out before its transaction committed")
	}
	commit(context.Background())
	texter.Wait()
	want := sms.Message{To: "+16145550142", Body: "Rosa Diaz from Northside Plumbing is on the way, arriving about 2:15 PM"}
	if got := p.all(); len(got) != 1 || got[0] != want {
		t.Fatalf("sent %+v, want %+v", got, want)
	}
	var to, providerID, body string
	var at time.Time
	if err := pool.QueryRow(context.Background(), `select to_number, provider_id, body, sent_at from roux_sms_message`).
		Scan(&to, &providerID, &body, &at); err != nil {
		t.Fatal(err)
	}
	if to != want.To || providerID != "SM1" || body != want.Body || !at.Equal(noon) {
		t.Fatalf("recorded %s %s %q %v", to, providerID, body, at)
	}
}

func TestARolledBackSendSendsNothing(t *testing.T) {
	texter, p, pool := setup(t)
	onMyWayText := sms.Define(files, "on-my-way", sample)
	ctx, _ := pgdb.WithAfterCommit(context.Background())
	if err := onMyWayText.Send(ctx, begin(t, pool), texter, "614-555-0142", sample); err != nil {
		t.Fatal(err)
	}
	texter.Wait()
	if len(p.all()) != 0 {
		t.Fatal("a rolled back text went out")
	}
}

func TestSendOutsideATransactionIsRefused(t *testing.T) {
	texter, _, pool := setup(t)
	err := sms.Define(files, "on-my-way", sample).Send(context.Background(), begin(t, pool), texter, "614-555-0142", sample)
	if !errors.Is(err, pgdb.ErrNoTransaction) {
		t.Fatalf("got %v", err)
	}
}

func TestANumberThatOptedOutIsNotTexted(t *testing.T) {
	texter, p, pool := setup(t)
	onMyWayText := sms.Define(files, "on-my-way", sample)
	if err := texter.OptOut(context.Background(), "+16145550142", "STOP"); err != nil {
		t.Fatal(err)
	}
	ctx, commit := pgdb.WithAfterCommit(context.Background())
	err := onMyWayText.Send(ctx, begin(t, pool), texter, "(614) 555-0142", sample)
	if !errors.Is(err, sms.ErrOptedOut) || !strings.Contains(err.Error(), "+16145550142") {
		t.Fatalf("got %v, want ErrOptedOut naming the number", err)
	}
	commit(context.Background())
	texter.Wait()
	if len(p.all()) != 0 {
		t.Fatal("an opted-out number was texted")
	}

	if err := texter.OptIn(context.Background(), "+16145550142"); err != nil {
		t.Fatal(err)
	}
	ctx, commit = pgdb.WithAfterCommit(context.Background())
	if err := onMyWayText.Send(ctx, begin(t, pool), texter, "614-555-0142", sample); err != nil {
		t.Fatal(err)
	}
	commit(context.Background())
	texter.Wait()
	if len(p.all()) != 1 {
		t.Fatal("a number that opted back in was not texted")
	}
}

func TestADeliveryStatusIsRecorded(t *testing.T) {
	texter, _, pool := setup(t)
	ctx, commit := pgdb.WithAfterCommit(context.Background())
	if err := sms.Define(files, "on-my-way", sample).Send(ctx, begin(t, pool), texter, "614-555-0142", sample); err != nil {
		t.Fatal(err)
	}
	commit(context.Background())
	texter.Wait()
	if err := texter.Status(context.Background(), "SM1", "delivered"); err != nil {
		t.Fatal(err)
	}
	var status string
	if err := pool.QueryRow(context.Background(), `select status from roux_sms_message where provider_id = 'SM1'`).Scan(&status); err != nil || status != "delivered" {
		t.Fatalf("status %q, %v", status, err)
	}
}

func TestAFailedDeliveryIsNotTheCommandsError(t *testing.T) {
	texter, p, pool := setup(t)
	p.fail = errors.New("carrier unreachable")
	ctx, commit := pgdb.WithAfterCommit(context.Background())
	if err := sms.Define(files, "on-my-way", sample).Send(ctx, begin(t, pool), texter, "614-555-0142", sample); err != nil {
		t.Fatal(err)
	}
	commit(context.Background())
	texter.Wait()
	var n int
	if err := pool.QueryRow(context.Background(), `select count(*) from roux_sms_message`).Scan(&n); err != nil || n != 0 {
		t.Fatalf("recorded %d, %v", n, err)
	}
}

func TestDefinePanicsNamingTheFix(t *testing.T) {
	long := onMyWay{Plumber: strings.Repeat("R", 300), At: "2:15 PM"}
	cases := []struct {
		name  string
		files fstest.MapFS
		value onMyWay
		want  []string
	}{
		{"no file", fstest.MapFS{}, sample, []string{"texts/on-my-way.txt", "//go:embed texts"}},
		{"a missing value", fstest.MapFS{"texts/on-my-way.txt": {Data: []byte("{{.Values.Nope}}")}}, sample, []string{"Nope"}},
		{"too long", files, long, []string{"320"}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			defer func() {
				msg, _ := recover().(string)
				for _, w := range c.want {
					if !strings.Contains(msg, w) {
						t.Errorf("panic %q does not name %q", msg, w)
					}
				}
			}()
			sms.Define(c.files, "on-my-way", c.value)
		})
	}
}

func TestSendWithNoTexterNamesTheFix(t *testing.T) {
	ctx, _ := pgdb.WithAfterCommit(context.Background())
	err := sms.Define(files, "on-my-way", sample).Send(ctx, nil, nil, "614-555-0142", sample)
	if err == nil || !strings.Contains(err.Error(), "Kit.SMS") {
		t.Fatalf("got %v", err)
	}
}

func TestSendToWhatIsNotANumberIsAnError(t *testing.T) {
	texter, _, pool := setup(t)
	ctx, _ := pgdb.WithAfterCommit(context.Background())
	err := sms.Define(files, "on-my-way", sample).Send(ctx, begin(t, pool), texter, "call me", sample)
	if err == nil || !strings.Contains(err.Error(), "+16145550142") {
		t.Fatalf("got %v", err)
	}
}

func TestTheOptOutIsReadInTheCommandsTransaction(t *testing.T) {
	texter, p, pool := setup(t)
	tx, err := pool.Begin(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	defer pgdb.Rollback(context.Background(), tx)
	// A STOP this command itself recorded, not yet committed: only the command's transaction sees it.
	if _, err := tx.Exec(context.Background(), `insert into roux_sms_opt_out (number, at, word) values ('+16145550142', now(), 'STOP')`); err != nil {
		t.Fatal(err)
	}
	ctx, _ := withTx()
	if err := sms.Define(files, "on-my-way", sample).Send(ctx, tx, texter, "614-555-0142", sample); !errors.Is(err, sms.ErrOptedOut) {
		t.Fatalf("Send = %v, want ErrOptedOut", err)
	}
	if len(p.all()) != 0 {
		t.Fatalf("sent %+v", p.all())
	}
}

// stalled is a provider that never answers: it waits until it is given up on.
type stalled struct{ gaveUp chan struct{} }

func (s stalled) Send(ctx context.Context, _ sms.Message) (string, error) {
	<-ctx.Done()
	close(s.gaveUp)
	return "", ctx.Err()
}

func TestADeliveryThatNeverAnswersIsGivenUp(t *testing.T) {
	_, _, pool := setup(t)
	s := stalled{gaveUp: make(chan struct{})}
	texter, err := sms.New(sms.Config{App: "Northside Plumbing", Region: "US", Sender: s, Pool: pool, Clock: func() time.Time { return noon },
		SendTimeout: time.Millisecond})
	if err != nil {
		t.Fatal(err)
	}
	ctx, commit := withTx()
	if err := sms.Define(files, "on-my-way", sample).Send(ctx, begin(t, pool), texter, "614-555-0142", sample); err != nil {
		t.Fatal(err)
	}
	commit(context.Background())
	texter.Wait()
	<-s.gaveUp
}

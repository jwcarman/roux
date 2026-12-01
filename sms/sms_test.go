package sms_test

import (
	"context"
	"errors"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/jwcarman/roux/outbox"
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

var noon = time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC)

var job = outbox.About{Kind: "job", ID: uuid.MustParse("0b8f7c2e-5d4a-4f3b-9c1e-7a6d5e4f3a21")}

// world is a texter on a started outbox whose provider is the inbox.
type world struct {
	texter *sms.Texter
	outbox *outbox.Outbox
	inbox  *outbox.Inbox
	pool   *pgxpool.Pool
}

func setup(t *testing.T) world {
	t.Helper()
	pool := pgtest.Pool(t, "sms")
	if err := pgdb.Migrate(context.Background(), pool, outbox.Migration, sms.Migration); err != nil {
		t.Fatal(err)
	}
	clock := func() time.Time { return noon }
	inbox := &outbox.Inbox{Pool: pool, Clock: clock}
	o := outbox.New(outbox.Config{Clock: clock, PollOnly: true, Workers: 2})
	o.UseText(inbox)
	if err := o.Open(context.Background(), pool); err != nil {
		t.Fatal(err)
	}
	if err := o.Start(context.Background()); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = o.Stop(context.Background()) })
	texter, err := sms.New(sms.Config{App: "Northside Plumbing", Region: "US", Outbox: o})
	if err != nil {
		t.Fatal(err)
	}
	return world{texter: texter, outbox: o, inbox: inbox, pool: pool}
}

// begin is a transaction for a test's Send, rolled back when the test ends unless committed.
func (w world) begin(t *testing.T) pgx.Tx {
	t.Helper()
	tx, err := w.pool.Begin(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { pgdb.Rollback(context.Background(), tx) })
	return tx
}

// send sends the on-my-way text to the number in a transaction of its own and commits it.
func (w world) send(t *testing.T, to string) error {
	t.Helper()
	tx := w.begin(t)
	if err := sms.Define(files, "on-my-way", sample).Send(context.Background(), tx, w.texter, to, job, sample); err != nil {
		return err
	}
	return tx.Commit(context.Background())
}

// texts waits for the outbox and returns what the inbox received, newest first.
func (w world) texts(t *testing.T) []outbox.InboxMessage {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := w.outbox.Wait(ctx); err != nil {
		t.Fatal(err)
	}
	got, err := w.inbox.Messages(ctx, "")
	if err != nil {
		t.Fatal(err)
	}
	return got
}

func TestATextGoesOutOnceItsTransactionCommits(t *testing.T) {
	w := setup(t)
	tx := w.begin(t)
	if err := sms.Define(files, "on-my-way", sample).Send(context.Background(), tx, w.texter, "614-555-0142", job, sample); err != nil {
		t.Fatal(err)
	}
	if len(w.texts(t)) != 0 {
		t.Fatal("a text went out before its transaction committed")
	}
	if err := tx.Commit(context.Background()); err != nil {
		t.Fatal(err)
	}
	got := w.texts(t)
	if len(got) != 1 || got[0].To != "+16145550142" || got[0].Text != "Rosa Diaz from Northside Plumbing is on the way, arriving about 2:15 PM" {
		t.Fatalf("sent %+v", got)
	}
	var kind, channel, status string
	if err := w.pool.QueryRow(context.Background(), `select about_kind, channel, status from roux_message where id = $1`, got[0].MessageID).
		Scan(&kind, &channel, &status); err != nil || kind != "job" || channel != "text" || status != "sent" {
		t.Fatalf("message %s %s %s, %v", kind, channel, status, err)
	}
}

func TestARolledBackSendSendsNothing(t *testing.T) {
	w := setup(t)
	if err := sms.Define(files, "on-my-way", sample).Send(context.Background(), w.begin(t), w.texter, "614-555-0142", job, sample); err != nil {
		t.Fatal(err)
	}
	if len(w.texts(t)) != 0 {
		t.Fatal("an uncommitted text went out")
	}
}

func TestSendOutsideATransactionIsRefused(t *testing.T) {
	w := setup(t)
	err := sms.Define(files, "on-my-way", sample).Send(context.Background(), nil, w.texter, "614-555-0142", job, sample)
	if !errors.Is(err, pgdb.ErrNoTransaction) {
		t.Fatalf("got %v", err)
	}
}

func TestANumberThatOptedOutIsNotTexted(t *testing.T) {
	w := setup(t)
	if err := w.texter.OptOut(context.Background(), "+16145550142", "STOP"); err != nil {
		t.Fatal(err)
	}
	err := w.send(t, "(614) 555-0142")
	if !errors.Is(err, sms.ErrOptedOut) || !strings.Contains(err.Error(), "+16145550142") {
		t.Fatalf("got %v, want ErrOptedOut naming the number", err)
	}
	if len(w.texts(t)) != 0 {
		t.Fatal("an opted-out number was texted")
	}
	if err := w.texter.OptIn(context.Background(), "+16145550142"); err != nil {
		t.Fatal(err)
	}
	if err := w.send(t, "614-555-0142"); err != nil {
		t.Fatal(err)
	}
	if len(w.texts(t)) != 1 {
		t.Fatal("a number that opted back in was not texted")
	}
}

func TestReplyAnswersHelpAndHandlesStopAndStart(t *testing.T) {
	w := setup(t)
	answer, err := w.texter.Reply(context.Background(), "+16145550142", " help ")
	if err != nil || !strings.HasPrefix(answer, "Northside Plumbing") || !strings.Contains(answer, "Reply STOP to stop") {
		t.Fatalf("HELP: %q, %v", answer, err)
	}
	if answer, err := w.texter.Reply(context.Background(), "+16145550142", "stop"); answer != "" || err != nil {
		t.Fatalf("STOP: %q, %v", answer, err)
	}
	if err := w.send(t, "614-555-0142"); !errors.Is(err, sms.ErrOptedOut) {
		t.Fatalf("after STOP: %v", err)
	}
	if _, err := w.texter.Reply(context.Background(), "+16145550142", "START"); err != nil {
		t.Fatal(err)
	}
	if err := w.send(t, "614-555-0142"); err != nil {
		t.Fatalf("after START: %v", err)
	}
	if answer, err := w.texter.Reply(context.Background(), "+16145550142", "Is 2pm ok?"); answer != "" || err != nil {
		t.Fatalf("another reply: %q, %v", answer, err)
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
	err := sms.Define(files, "on-my-way", sample).Send(context.Background(), nil, nil, "614-555-0142", job, sample)
	if err == nil || !strings.Contains(err.Error(), "Kit.SMS") {
		t.Fatalf("got %v", err)
	}
}

func TestSendToWhatIsNotANumberIsAnError(t *testing.T) {
	w := setup(t)
	err := sms.Define(files, "on-my-way", sample).Send(context.Background(), w.begin(t), w.texter, "call me", job, sample)
	if err == nil || !strings.Contains(err.Error(), "+16145550142") {
		t.Fatalf("got %v", err)
	}
}

func TestTheOptOutIsReadInTheCommandsTransaction(t *testing.T) {
	w := setup(t)
	tx, err := w.pool.Begin(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	defer pgdb.Rollback(context.Background(), tx)
	// A STOP this command itself recorded, not yet committed: only the command's transaction sees it.
	if _, err := tx.Exec(context.Background(), `insert into roux_sms_opt_out (number, at, word) values ('+16145550142', now(), 'STOP')`); err != nil {
		t.Fatal(err)
	}
	if err := sms.Define(files, "on-my-way", sample).Send(context.Background(), tx, w.texter, "614-555-0142", job, sample); !errors.Is(err, sms.ErrOptedOut) {
		t.Fatalf("Send = %v, want ErrOptedOut", err)
	}

}

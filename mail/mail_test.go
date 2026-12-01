package mail_test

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

	"github.com/jwcarman/roux/mail"
	"github.com/jwcarman/roux/outbox"
	"github.com/jwcarman/roux/pgdb"
	"github.com/jwcarman/roux/pgtest"
)

type sent struct {
	Number string
	Link   string
}

var files = fstest.MapFS{
	"emails/estimate-sent.txt":  {Data: []byte(`{{define "subject"}}Estimate {{.Values.Number}} from {{.App}}{{end}}See it: {{.Values.Link}}`)},
	"emails/estimate-sent.html": {Data: []byte(`{{define "body"}}<a href="{{.Values.Link}}" style="color:{{.BrandColor}}">Estimate {{.Values.Number}}</a>{{end}}`)},
}

var sample = sent{Number: "EST-0001", Link: "https://example.test/estimate/t"}

var noon = time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC)

var estimate = outbox.About{Kind: "estimate", ID: uuid.MustParse("6f0c1e7a-2b7c-4d0e-9a51-0d5c2f6b1a11")}

// world is a mailer on a started outbox whose provider is the inbox.
type world struct {
	pool   *pgxpool.Pool
	outbox *outbox.Outbox
	inbox  *outbox.Inbox
}

func setup(t *testing.T, schema string) world {
	t.Helper()
	pool := pgtest.Pool(t, schema)
	if err := pgdb.Migrate(context.Background(), pool, outbox.Migration, mail.Migration); err != nil {
		t.Fatal(err)
	}
	clock := func() time.Time { return noon }
	inbox := &outbox.Inbox{Pool: pool, Clock: clock}
	o := outbox.New(outbox.Config{Clock: clock, PollOnly: true, Workers: 2})
	o.UseEmail(inbox)
	if err := o.Open(context.Background(), pool); err != nil {
		t.Fatal(err)
	}
	if err := o.Start(context.Background()); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = o.Stop(context.Background()) })
	return world{pool: pool, outbox: o, inbox: inbox}
}

func (w world) mailer(t *testing.T, layout string) *mail.Mailer {
	t.Helper()
	m, err := mail.New(mail.Config{App: "Northside Plumbing", Layout: layout, Outbox: w.outbox})
	if err != nil {
		t.Fatal(err)
	}
	return m
}

// begin is a transaction for one Send, rolled back when the test ends unless committed.
func (w world) begin(t *testing.T) pgx.Tx {
	t.Helper()
	tx, err := w.pool.Begin(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { pgdb.Rollback(context.Background(), tx) })
	return tx
}

// delivered waits for the outbox and returns what the inbox received, oldest first.
func (w world) delivered(t *testing.T) []outbox.InboxMessage {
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
	for i, j := 0, len(got)-1; i < j; i, j = i+1, j-1 {
		got[i], got[j] = got[j], got[i]
	}
	return got
}

func TestAnEmailGoesOutOnceItsTransactionCommits(t *testing.T) {
	w := setup(t, "mail_commit")
	m := w.mailer(t, "")
	estimateSent := mail.Define(files, "estimate-sent", sample)

	tx := w.begin(t)
	if err := estimateSent.Send(context.Background(), tx, m, "dana@example.com", estimate, sent{Number: "EST-0042", Link: "https://x.test/e/abc"}); err != nil {
		t.Fatal(err)
	}
	if got := w.delivered(t); len(got) != 0 {
		t.Fatal("an email went out before its transaction committed")
	}
	if err := tx.Commit(context.Background()); err != nil {
		t.Fatal(err)
	}
	got := w.delivered(t)
	if len(got) != 1 {
		t.Fatalf("sent %d emails", len(got))
	}
	e := got[0]
	if e.To != "dana@example.com" || e.Subject != "Estimate EST-0042 from Northside Plumbing" {
		t.Fatalf("to %q, subject %q", e.To, e.Subject)
	}
	if e.Text != "See it: https://x.test/e/abc" {
		t.Fatalf("text %q", e.Text)
	}
	for _, want := range []string{`<a href="https://x.test/e/abc" style="color:#3b82f6">Estimate EST-0042</a>`, "Northside Plumbing", "<!DOCTYPE html>"} {
		if !strings.Contains(e.HTML, want) {
			t.Fatalf("the HTML has no %q:\n%s", want, e.HTML)
		}
	}
	var kind, name, status string
	if err := w.pool.QueryRow(context.Background(), `select about_kind, name, status from roux_message where id = $1`, e.MessageID).
		Scan(&kind, &name, &status); err != nil || kind != "estimate" || name != "estimate-sent" || status != "sent" {
		t.Fatalf("message %s %s %s, %v", kind, name, status, err)
	}
}

func TestAnEmailSentOutsideATransactionIsRefused(t *testing.T) {
	w := setup(t, "mail_notx")
	err := mail.Define(files, "estimate-sent", sample).Send(context.Background(), nil, w.mailer(t, ""), "dana@example.com", estimate, sample)
	if !errors.Is(err, pgdb.ErrNoTransaction) {
		t.Fatalf("want ErrNoTransaction, got %v", err)
	}
}

func TestAnEmailWithNoMailerSaysWhereOneComesFrom(t *testing.T) {
	err := mail.Define(files, "estimate-sent", sample).Send(context.Background(), nil, nil, "dana@example.com", estimate, sample)
	if err == nil || !strings.Contains(err.Error(), "Kit.Mail") {
		t.Fatalf("want an error naming Kit.Mail, got %v", err)
	}
}

func TestAnAddressThatIsNotOneIsRefused(t *testing.T) {
	w := setup(t, "mail_bad_address")
	err := mail.Define(files, "estimate-sent", sample).Send(context.Background(), w.begin(t), w.mailer(t, ""), "not an address", estimate, sample)
	if err == nil || !strings.Contains(err.Error(), "not an address") {
		t.Fatalf("want the address refused, got %v", err)
	}
}

func TestALayoutOfTheAppsOwnFramesEveryEmail(t *testing.T) {
	w := setup(t, "mail_layout")
	m := w.mailer(t, `<main>{{.App}}|{{template "body" .}}</main>`)
	tx := w.begin(t)
	if err := mail.Define(files, "estimate-sent", sample).Send(context.Background(), tx, m, "dana@example.com", estimate, sample); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(context.Background()); err != nil {
		t.Fatal(err)
	}
	if got := w.delivered(t); !strings.HasPrefix(got[0].HTML, "<main>Northside Plumbing|<a href=") {
		t.Fatalf("html %q", got[0].HTML)
	}
}

func TestALayoutWithNoBodyIsRefused(t *testing.T) {
	_, err := mail.New(mail.Config{App: "Northside", Layout: `<main>{{.App}}</main>`, Outbox: outbox.New(outbox.Config{Clock: time.Now})})
	if err == nil || !strings.Contains(err.Error(), `{{template "body" .}}`) {
		t.Fatalf("want the layout refused naming the fix, got %v", err)
	}
}

func TestSendToASuppressedAddressIsRefused(t *testing.T) {
	w := setup(t, "mail_suppressed")
	if err := mail.Suppress(context.Background(), w.pool, "dana@exmaple.com", "mailbox does not exist", noon); err != nil {
		t.Fatal(err)
	}
	err := mail.Define(files, "estimate-sent", sample).Send(context.Background(), w.begin(t), w.mailer(t, ""), "dana@exmaple.com", estimate, sample)
	if !errors.Is(err, mail.ErrSuppressed) || !strings.Contains(err.Error(), "dana@exmaple.com") || !strings.Contains(err.Error(), "mailbox does not exist") {
		t.Fatalf("got %v", err)
	}
	var n int
	if err := w.pool.QueryRow(context.Background(), `select count(*) from roux_message`).Scan(&n); err != nil || n != 0 {
		t.Fatalf("%d messages, %v", n, err)
	}
}

func TestSuppressionIgnoresCase(t *testing.T) {
	w := setup(t, "mail_suppressed_case")
	if err := mail.Suppress(context.Background(), w.pool, "Dana@Example.com", "mailbox does not exist", noon); err != nil {
		t.Fatal(err)
	}
	err := mail.Define(files, "estimate-sent", sample).Send(context.Background(), w.begin(t), w.mailer(t, ""), "dana@example.com", estimate, sample)
	if !errors.Is(err, mail.ErrSuppressed) {
		t.Fatalf("got %v", err)
	}
}

func TestADefinitionThatCannotRenderStopsTheProgramNamingItsFile(t *testing.T) {
	cases := map[string]struct {
		files fstest.MapFS
		want  string
	}{
		"no text file": {fstest.MapFS{"emails/estimate-sent.html": files["emails/estimate-sent.html"]}, "emails/estimate-sent.txt"},
		"no html file": {fstest.MapFS{"emails/estimate-sent.txt": files["emails/estimate-sent.txt"]}, "emails/estimate-sent.html"},
		"files outside the emails folder": {fstest.MapFS{
			"estimate-sent.txt":  files["emails/estimate-sent.txt"],
			"estimate-sent.html": files["emails/estimate-sent.html"],
		}, "//go:embed emails"},
		"no subject": {fstest.MapFS{
			"emails/estimate-sent.txt":  {Data: []byte(`See it`)},
			"emails/estimate-sent.html": files["emails/estimate-sent.html"],
		}, `{{define "subject"}}`},
		"no body": {fstest.MapFS{
			"emails/estimate-sent.txt":  files["emails/estimate-sent.txt"],
			"emails/estimate-sent.html": {Data: []byte(`<p>hi</p>`)},
		}, `{{define "body"}}`},
		"a text that does not parse": {fstest.MapFS{
			"emails/estimate-sent.txt":  {Data: []byte(`{{define "subject"}}Hi{{end`)},
			"emails/estimate-sent.html": files["emails/estimate-sent.html"],
		}, "estimate-sent.txt"},
		"an html that does not parse": {fstest.MapFS{
			"emails/estimate-sent.txt":  files["emails/estimate-sent.txt"],
			"emails/estimate-sent.html": {Data: []byte(`{{define "body"}}<p>hi{{end`)},
		}, "estimate-sent.html"},
		"a value the text body reads that does not exist": {fstest.MapFS{
			"emails/estimate-sent.txt":  {Data: []byte(`{{define "subject"}}Hi{{end}}{{.Values.Total}}`)},
			"emails/estimate-sent.html": files["emails/estimate-sent.html"],
		}, "Total"},
		"a value the html reads that does not exist": {fstest.MapFS{
			"emails/estimate-sent.txt":  files["emails/estimate-sent.txt"],
			"emails/estimate-sent.html": {Data: []byte(`{{define "body"}}{{.Values.Total}}{{end}}`)},
		}, "Total"},
		"a value that does not exist": {fstest.MapFS{
			"emails/estimate-sent.txt":  {Data: []byte(`{{define "subject"}}{{.Values.Total}}{{end}}`)},
			"emails/estimate-sent.html": files["emails/estimate-sent.html"],
		}, "Total"},
	}
	for name, c := range cases {
		t.Run(name, func(t *testing.T) {
			defer func() {
				r := recover()
				msg, _ := r.(string)
				if !strings.Contains(msg, c.want) || !strings.Contains(msg, "estimate-sent") {
					t.Fatalf("want a panic naming %q and the email, got %v", c.want, r)
				}
			}()
			mail.Define(c.files, "estimate-sent", sample)
		})
	}
}

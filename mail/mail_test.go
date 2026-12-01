package mail_test

import (
	"context"
	"errors"
	"strings"
	"sync"
	"testing"
	"testing/fstest"

	"github.com/jwcarman/roux/mail"
	"github.com/jwcarman/roux/pgdb"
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

type outbox struct {
	mu   sync.Mutex
	sent []mail.Message
}

func (o *outbox) Send(_ context.Context, m mail.Message) error {
	o.mu.Lock()
	defer o.mu.Unlock()
	o.sent = append(o.sent, m)
	return nil
}

func mailer(t *testing.T, o *outbox) *mail.Mailer {
	t.Helper()
	m, err := mail.New(mail.Config{App: "Northside Plumbing", Sender: o})
	if err != nil {
		t.Fatal(err)
	}
	return m
}

func TestAnEmailGoesOutOnceItsTransactionCommits(t *testing.T) {
	o := &outbox{}
	m := mailer(t, o)
	estimateSent := mail.Define(files, "estimate-sent", sample)

	ctx, commit := pgdb.WithAfterCommit(context.Background())
	if err := estimateSent.Send(ctx, m, "dana@example.com", sent{Number: "EST-0042", Link: "https://x.test/e/abc"}); err != nil {
		t.Fatal(err)
	}
	m.Wait()
	if len(o.sent) != 0 {
		t.Fatal("an email went out before its transaction committed")
	}
	commit(ctx)
	m.Wait()
	if len(o.sent) != 1 {
		t.Fatalf("sent %d emails", len(o.sent))
	}
	got := o.sent[0]
	if got.To != "dana@example.com" || got.Subject != "Estimate EST-0042 from Northside Plumbing" {
		t.Fatalf("to %q, subject %q", got.To, got.Subject)
	}
	if got.Text != "See it: https://x.test/e/abc" {
		t.Fatalf("text %q", got.Text)
	}
	for _, want := range []string{`<a href="https://x.test/e/abc" style="color:#3b82f6">Estimate EST-0042</a>`, "Northside Plumbing", "<!DOCTYPE html>"} {
		if !strings.Contains(got.HTML, want) {
			t.Fatalf("the HTML has no %q:\n%s", want, got.HTML)
		}
	}
}

func TestAnEmailSentOutsideATransactionIsRefused(t *testing.T) {
	m := mailer(t, &outbox{})
	err := mail.Define(files, "estimate-sent", sample).Send(context.Background(), m, "dana@example.com", sample)
	if !errors.Is(err, pgdb.ErrNoTransaction) {
		t.Fatalf("want ErrNoTransaction, got %v", err)
	}
}

func TestAnEmailWithNoMailerSaysWhereOneComesFrom(t *testing.T) {
	ctx, _ := pgdb.WithAfterCommit(context.Background())
	err := mail.Define(files, "estimate-sent", sample).Send(ctx, nil, "dana@example.com", sample)
	if err == nil || !strings.Contains(err.Error(), "Kit.Mail") {
		t.Fatalf("want an error naming Kit.Mail, got %v", err)
	}
}

func TestAnAddressThatIsNotOneIsRefused(t *testing.T) {
	ctx, _ := pgdb.WithAfterCommit(context.Background())
	err := mail.Define(files, "estimate-sent", sample).Send(ctx, mailer(t, &outbox{}), "not an address", sample)
	if err == nil || !strings.Contains(err.Error(), "not an address") {
		t.Fatalf("want the address refused, got %v", err)
	}
}

func TestALayoutOfTheAppsOwnFramesEveryEmail(t *testing.T) {
	o := &outbox{}
	m, err := mail.New(mail.Config{App: "Northside", Layout: `<main>{{.App}}|{{template "body" .}}</main>`, Sender: o})
	if err != nil {
		t.Fatal(err)
	}
	ctx, commit := pgdb.WithAfterCommit(context.Background())
	if err := mail.Define(files, "estimate-sent", sample).Send(ctx, m, "dana@example.com", sample); err != nil {
		t.Fatal(err)
	}
	commit(ctx)
	m.Wait()
	if !strings.HasPrefix(o.sent[0].HTML, "<main>Northside|<a href=") {
		t.Fatalf("html %q", o.sent[0].HTML)
	}
}

func TestALayoutWithNoBodyIsRefused(t *testing.T) {
	_, err := mail.New(mail.Config{App: "Northside", Layout: `<main>{{.App}}</main>`, Sender: &outbox{}})
	if err == nil || !strings.Contains(err.Error(), `{{template "body" .}}`) {
		t.Fatalf("want the layout refused naming the fix, got %v", err)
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

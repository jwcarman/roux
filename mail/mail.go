// Package mail is an app's own emails: an estimate sent to a customer, a reminder. Each is defined
// once, in the feature that sends it, from two files in the feature's emails folder:
// emails/<name>.txt, a {{define "subject"}} then the text body, and emails/<name>.html, a
// {{define "body"}} that roux's email layout frames (the app's own layout.html in cmd/server/emails,
// when it has one). Templates read .App, .BrandColor and .Values, the values the email is sent with.
//
//	//go:embed emails
//	var emails embed.FS
//	var estimateSent = mail.Define(emails, "estimate-sent", EstimateSent{Number: "EST-0001", Link: "https://example.test"})
//
//	err := estimateSent.Send(ctx, k.Mail, customer.Email, EstimateSent{Number: ref, Link: link})
//
// Send renders the email at once, so one that cannot render fails the command, and delivers it once
// the command's transaction commits: a refused or failed command sends nothing.
package mail

import (
	"bytes"
	"cmp"
	"context"
	"errors"
	"fmt"
	htmltemplate "html/template"
	"io/fs"
	"log/slog"
	netmail "net/mail"
	"strings"
	"sync"
	texttemplate "text/template"

	"github.com/jwcarman/roux/authn/emaillink"
	"github.com/jwcarman/roux/pgdb"
)

// Config is a Mailer's settings. The email module (app.EmailLinkFromEnv) makes the app's Mailer from
// its own, so an app never builds one.
type Config struct {
	// App is what the emails call the app.
	App string
	// BrandColor is the emails' accent colour, "#rrggbb" (default blue).
	BrandColor string
	// Layout is the HTML every email sits in, calling {{template "body" .}} (default roux's).
	Layout string
	// Sender delivers the emails. Required.
	Sender emaillink.Sender
}

// Mailer sends an app's emails: Kit.Mail.
type Mailer struct {
	cfg      Config
	layout   *htmltemplate.Template
	inFlight sync.WaitGroup
}

// New makes a Mailer, refusing a layout that has no place for the body.
func New(cfg Config) (*Mailer, error) {
	cfg.BrandColor = cmp.Or(cfg.BrandColor, "#3b82f6")
	if cfg.Sender == nil {
		return nil, errors.New("mail: Sender is required: there must be a way to deliver the emails")
	}
	if cfg.Layout == "" {
		stock, err := emaillink.Layout(nil)
		if err != nil {
			return nil, err
		}
		cfg.Layout = stock
	}
	layout, err := htmltemplate.New("layout.html").Option("missingkey=error").Parse(cfg.Layout)
	if err != nil {
		return nil, fmt.Errorf("mail: the layout: %w", err)
	}
	if !strings.Contains(cfg.Layout, `{{template "body" .}}`) {
		return nil, errors.New(`mail: the layout has no place for the email: put {{template "body" .}} where the body goes`)
	}
	return &Mailer{cfg: cfg, layout: layout}, nil
}

// Wait waits for the emails handed to the mail server a moment ago to go out (or fail, which is
// logged). The email module's Drain calls it as the app stops; a test calls it before it reads what
// was sent.
func (m *Mailer) Wait() { m.inFlight.Wait() }

// Email is one of an app's emails, which Values fill in.
type Email[Values any] struct {
	name string
	text *texttemplate.Template
	body string
}

// data is what an email's templates read.
type data[Values any] struct {
	App        string
	BrandColor string
	Values     Values
}

// Define reads the email called name from files' emails folder (emails/name.txt and emails/name.html:
// embed the folder with //go:embed emails) and renders it with sample,
// a Values with every field set. It panics, naming the file and the fix, when the email cannot be
// read or rendered, so a mistake stops the app as it starts and fails the feature's tests.
func Define[Values any](files fs.FS, name string, sample Values) Email[Values] {
	e, err := define(files, name, sample)
	if err != nil {
		panic(fmt.Sprintf("mail: the %s email: %v", name, err))
	}
	return e
}

func define[Values any](files fs.FS, name string, sample Values) (Email[Values], error) {
	txt, err := fs.ReadFile(files, "emails/"+name+".txt")
	if err != nil {
		return Email[Values]{}, fmt.Errorf("%w: write emails/%s.txt beside the feature's code, a {{define \"subject\"}}...{{end}} "+
			"then the text body, and embed the folder (//go:embed emails)", err, name)
	}
	body, err := fs.ReadFile(files, "emails/"+name+".html")
	if err != nil {
		return Email[Values]{}, fmt.Errorf("%w: write emails/%s.html beside the feature's code, a {{define \"body\"}}...{{end}}, "+
			"and embed the folder (//go:embed emails)", err, name)
	}
	text, err := texttemplate.New(name + ".txt").Option("missingkey=error").Parse(string(txt))
	if err != nil {
		return Email[Values]{}, err
	}
	if text.Lookup("subject") == nil {
		return Email[Values]{}, fmt.Errorf(`%s.txt has no subject: start it with {{define "subject"}}...{{end}}`, name)
	}
	e := Email[Values]{name: name, text: text, body: string(body)}
	check, err := htmltemplate.New("layout.html").Parse(`{{template "body" .}}`)
	if err != nil {
		return Email[Values]{}, err
	}
	if _, err := e.render(check, "check@example.test", data[Values]{App: "App", BrandColor: "#3b82f6", Values: sample}); err != nil {
		return Email[Values]{}, err
	}
	return e, nil
}

// render fills the email in, its body framed by layout.
func (e Email[Values]) render(layout *htmltemplate.Template, to string, d data[Values]) (emaillink.Message, error) {
	page, err := layout.Clone()
	if err != nil {
		return emaillink.Message{}, err
	}
	if _, err := page.New(e.name + ".html").Parse(e.body); err != nil {
		return emaillink.Message{}, err
	}
	if page.Lookup("body") == nil {
		return emaillink.Message{}, fmt.Errorf(`%s.html has no body: write it as {{define "body"}}...{{end}}`, e.name)
	}
	var subject, text, html bytes.Buffer
	if err := e.text.ExecuteTemplate(&subject, "subject", d); err != nil {
		return emaillink.Message{}, err
	}
	if err := e.text.Execute(&text, d); err != nil {
		return emaillink.Message{}, err
	}
	if err := page.ExecuteTemplate(&html, "layout.html", d); err != nil {
		return emaillink.Message{}, err
	}
	// A subject is one header line: a line break in it would end the header.
	oneLine := strings.Join(strings.Fields(subject.String()), " ")
	return emaillink.Message{To: to, Subject: oneLine, Text: strings.TrimSpace(text.String()), HTML: html.String()}, nil
}

// Send renders the email to the address now and hands it to the mail server once the transaction in
// ctx commits (a command's Run's): a command that fails or is refused sends nothing. Outside such a
// transaction it is pgdb.ErrNoTransaction. A failed delivery is logged, not returned: the change
// stands.
func (e Email[Values]) Send(ctx context.Context, m *Mailer, to string, values Values) error {
	if m == nil {
		return fmt.Errorf("mail: no mailer to send the %s email: Kit.Mail is set by the email module (app.EmailLinkFromEnv), "+
			"which mounts first; take it from the kit in Mount", e.name)
	}
	if _, err := netmail.ParseAddress(to); err != nil {
		return fmt.Errorf("mail: the %s email: %q is not an address to send to", e.name, to)
	}
	msg, err := e.render(m.layout, to, data[Values]{App: m.cfg.App, BrandColor: m.cfg.BrandColor, Values: values})
	if err != nil {
		return fmt.Errorf("mail: the %s email: %w", e.name, err)
	}
	return pgdb.AfterCommit(ctx, func(ctx context.Context) {
		ctx = context.WithoutCancel(ctx)
		m.inFlight.Go(func() {
			if err := m.cfg.Sender.Send(ctx, msg); err != nil {
				slog.ErrorContext(ctx, "an email did not go out", "email", e.name, "err", err)
			}
		})
	})
}

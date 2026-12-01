// Package sms is an app's texts. A text is a file in the feature's texts folder, defined once
// (sms.Define) and sent in the command's transaction (Text.Send with Kit.SMS); it goes out once the
// transaction commits, through the provider the environment names (Twilio), or to Mailpit in
// development. A number that replied STOP gets no more texts until it replies START.
package sms

import (
	"bytes"
	"context"
	"embed"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"strings"
	"sync"
	"sync/atomic"
	texttemplate "text/template"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/jwcarman/roux/pgdb"
)

//go:embed migrations/*.sql
var migrations embed.FS

// Migration is the texts sent (roux_sms_message) and the numbers that opted out (roux_sms_opt_out).
var Migration = pgdb.Migration{Name: "roux-sms", FS: migrations, Dir: "migrations"}

// MaxLength is the most a text's sample may render to: two SMS segments, so what a text costs is known.
const MaxLength = 320

// Message is one text to send: To in E.164 (+16145550142).
type Message struct {
	To   string
	Body string
}

// Sender delivers texts: a provider (Twilio), Mailpit in development, a capture in tests. It returns
// the provider's id for the message, which its delivery reports name.
type Sender interface {
	Send(ctx context.Context, m Message) (providerID string, err error)
}

// ErrOptedOut is what Send returns for a number that replied STOP: tell the person another way.
var ErrOptedOut = errors.New("sms: the number has asked for no texts")

type optedOut struct{ number, word string }

func (e optedOut) Error() string {
	return fmt.Sprintf("sms: %s has asked for no texts (replied %s): reach them another way", e.number, e.word)
}

func (e optedOut) Is(target error) bool { return target == ErrOptedOut }

// Config is a Texter's settings. The SMS module (app.SMSFromEnv) makes the app's Texter, so an app
// never builds one.
type Config struct {
	// App is what the texts call the app.
	App string
	// Region is the organization's country ("US"): a number written without + is read in it.
	Region string
	// Sender delivers the texts. Required.
	Sender Sender
	// Pool keeps the texts sent and the opt-outs. Required.
	Pool *pgxpool.Pool
	// Clock is now (time.Now when nil).
	Clock func() time.Time
	// SendTimeout is how long one delivery may take before it is given up and logged (30 seconds when zero), so a
	// provider that never answers cannot hold shutdown up.
	SendTimeout time.Duration
}

// Texter sends an app's texts: Kit.SMS.
type Texter struct {
	cfg      Config
	inFlight sync.WaitGroup
}

// New makes a Texter.
func New(cfg Config) (*Texter, error) {
	switch {
	case cfg.Sender == nil:
		return nil, errors.New("sms: a Sender is required: there must be a way to deliver the texts")
	case cfg.Pool == nil:
		return nil, errors.New("sms: a Pool is required: the texts sent and the opt-outs are kept in the database")
	}
	if cfg.Region == "" {
		cfg.Region = "US"
	}
	if cfg.Clock == nil {
		cfg.Clock = time.Now
	}
	if cfg.SendTimeout == 0 {
		cfg.SendTimeout = 30 * time.Second
	}
	return &Texter{cfg: cfg}, nil
}

// Wait waits for the texts handed to the provider a moment ago to go out (or fail, which is logged).
// The SMS module's Drain calls it as the app stops; a test calls it before it reads what was sent.
func (t *Texter) Wait() { t.inFlight.Wait() }

// defined counts the texts Define has made, so the SMS module knows the app sends any.
var defined atomic.Int64

// Defined is how many texts the app defines: a deployed app that defines any needs SMS_PROVIDER.
func Defined() int { return int(defined.Load()) }

// Text is one of an app's texts, which Values fill in.
type Text[Values any] struct {
	name string
	tmpl *texttemplate.Template
}

type data[Values any] struct {
	App    string
	Values Values
}

// Define reads the text called name from files' texts folder (texts/name.txt: embed the folder with
// //go:embed texts) and renders it with sample, a Values with every field set. It panics, naming the
// file and the fix, when the text cannot be read or rendered, or renders past MaxLength, so a mistake
// stops the app as it starts and fails the feature's tests.
func Define[Values any](files fs.FS, name string, sample Values) Text[Values] {
	t, err := define(files, name, sample)
	if err != nil {
		panic(fmt.Sprintf("sms: the %s text: %v", name, err))
	}
	defined.Add(1)
	return t
}

func define[Values any](files fs.FS, name string, sample Values) (Text[Values], error) {
	src, err := fs.ReadFile(files, "texts/"+name+".txt")
	if err != nil {
		return Text[Values]{}, fmt.Errorf("%w: write texts/%s.txt beside the feature's code and embed the folder (//go:embed texts)", err, name)
	}
	tmpl, err := texttemplate.New(name + ".txt").Option("missingkey=error").Parse(string(src))
	if err != nil {
		return Text[Values]{}, err
	}
	t := Text[Values]{name: name, tmpl: tmpl}
	body, err := t.render("App", sample)
	if err != nil {
		return Text[Values]{}, err
	}
	if n := len([]rune(body)); n > MaxLength {
		return Text[Values]{}, fmt.Errorf("the sample renders to %d characters, past %d (two texts' worth): shorten it", n, MaxLength)
	}
	return t, nil
}

func (t Text[Values]) render(app string, values Values) (string, error) {
	var b bytes.Buffer
	if err := t.tmpl.Execute(&b, data[Values]{App: app, Values: values}); err != nil {
		return "", err
	}
	return strings.TrimSpace(b.String()), nil
}

// Send renders the text to the number now and hands it to the provider once the transaction in ctx
// commits (a command's Run's): a command that fails or is refused sends nothing. Outside such a
// transaction it is pgdb.ErrNoTransaction. tx is that transaction, the command's: the opt-outs are read in it.
// The number is read in the organization's country (ErrNotAPhoneNumber when it isn't one); one that replied
// STOP is ErrOptedOut. A failed delivery is logged, not returned: the change stands.
func (t Text[Values]) Send(ctx context.Context, tx pgx.Tx, texter *Texter, to string, values Values) error {
	if texter == nil {
		return fmt.Errorf("sms: no texter to send the %s text: Kit.SMS is set by the SMS module (app.SMSFromEnv), "+
			"which mounts first; take it from the kit in Mount", t.name)
	}
	number, err := Number(to, texter.cfg.Region)
	if err != nil {
		return err
	}
	var word string
	err = tx.QueryRow(ctx, `select word from roux_sms_opt_out where number = $1`, number).Scan(&word)
	switch {
	case err == nil:
		return optedOut{number: number, word: word}
	case !errors.Is(err, pgx.ErrNoRows):
		return err
	}
	body, err := t.render(texter.cfg.App, values)
	if err != nil {
		return fmt.Errorf("sms: the %s text: %w", t.name, err)
	}
	if n := len([]rune(body)); n > MaxLength {
		slog.WarnContext(ctx, "a text is longer than two segments: it costs more to send", "text", t.name, "characters", n)
	}
	msg := Message{To: number, Body: body}
	return pgdb.AfterCommit(ctx, func(ctx context.Context) {
		ctx = context.WithoutCancel(ctx)
		texter.inFlight.Go(func() { texter.deliver(ctx, t.name, msg) })
	})
}

func (t *Texter) deliver(ctx context.Context, name string, msg Message) {
	sending, cancel := context.WithTimeout(ctx, t.cfg.SendTimeout)
	defer cancel()
	id, err := t.cfg.Sender.Send(sending, msg)
	if err != nil {
		slog.ErrorContext(ctx, "a text did not go out", "text", name, "err", err)
		return
	}
	if _, err := t.cfg.Pool.Exec(ctx, `insert into roux_sms_message (provider_id, to_number, body, sent_at) values ($1, $2, $3, $4)`,
		id, msg.To, msg.Body, t.cfg.Clock()); err != nil {
		slog.ErrorContext(ctx, "a text went out but was not recorded", "text", name, "err", err)
	}
}

// OptOut stops texts to the number, which replied word (STOP): a provider's webhook calls it.
func (t *Texter) OptOut(ctx context.Context, number, word string) error {
	n, err := Number(number, t.cfg.Region)
	if err != nil {
		return err
	}
	_, err = t.cfg.Pool.Exec(ctx, `
		insert into roux_sms_opt_out (number, at, word) values ($1, $2, $3)
		on conflict (number) do update set at = excluded.at, word = excluded.word`, n, t.cfg.Clock(), word)
	return err
}

// OptIn lets texts go to the number again, which replied START: a provider's webhook calls it.
func (t *Texter) OptIn(ctx context.Context, number string) error {
	n, err := Number(number, t.cfg.Region)
	if err != nil {
		return err
	}
	_, err = t.cfg.Pool.Exec(ctx, `delete from roux_sms_opt_out where number = $1`, n)
	return err
}

// Status records what the provider last said of a text it sent (delivered, failed): a provider's
// webhook calls it.
func (t *Texter) Status(ctx context.Context, providerID, status string) error {
	_, err := t.cfg.Pool.Exec(ctx, `update roux_sms_message set status = $2 where provider_id = $1`, providerID, status)
	return err
}

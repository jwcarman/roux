// Package sms is an app's texts. A text is a file in the feature's texts folder, defined once
// (sms.Define) and sent in the command's transaction (Text.Send with Kit.SMS): it is queued in the
// outbox there and goes out once the transaction commits, through the provider the environment names
// (Twilio, or the inbox in development and test). A number that replied STOP gets no more texts until
// it replies START.
package sms

import (
	"bytes"
	"context"
	"embed"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"slices"
	"strings"
	"sync/atomic"
	texttemplate "text/template"

	"github.com/jackc/pgx/v5"

	"github.com/jwcarman/roux/outbox"
	"github.com/jwcarman/roux/pgdb"
)

//go:embed migrations/*.sql
var migrations embed.FS

// Migration is the numbers that opted out (roux_sms_opt_out).
var Migration = pgdb.Migration{Name: "roux-sms", FS: migrations, Dir: "migrations"}

// MaxLength is the most a text's sample may render to: two SMS segments, so what a text costs is known.
const MaxLength = 320

// Message is one text as a provider receives it: ID (its roux_message's), To in E.164 (+16145550142), Body.
type Message = outbox.Text

// Provider delivers texts on the far side of the outbox: Twilio, or the inbox in development and test.
type Provider = outbox.TextProvider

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
	// Outbox queues the texts for delivery, opened on the database that keeps the opt-outs. Required.
	Outbox *outbox.Outbox
}

// Texter sends an app's texts: Kit.SMS.
type Texter struct {
	cfg Config
}

// New makes a Texter.
func New(cfg Config) (*Texter, error) {
	if cfg.Outbox == nil {
		return nil, errors.New("sms: an Outbox is required: texts are queued in it for delivery")
	}
	if cfg.Region == "" {
		cfg.Region = "US"
	}
	return &Texter{cfg: cfg}, nil
}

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

// Send renders the text to the number now and queues it in tx, the command's transaction, as a message
// about the record: it goes out once tx commits, and a refused or failed command sends nothing. No tx is
// pgdb.ErrNoTransaction. The number is read in the organization's country (ErrNotAPhoneNumber when it
// isn't one); one that replied STOP is ErrOptedOut, read in tx, nothing queued. How delivery went is the
// message's status (roux_message, roux_delivery), not Send's error.
func (t Text[Values]) Send(ctx context.Context, tx pgx.Tx, texter *Texter, to string, about outbox.About, values Values) error {
	if texter == nil {
		return fmt.Errorf("sms: no texter to send the %s text: Kit.SMS is set by the SMS module (app.SMSFromEnv), "+
			"which mounts first; take it from the kit in Mount", t.name)
	}
	if tx == nil {
		return fmt.Errorf("sms: the %s text: %w: send it from a command's Run, with its transaction", t.name, pgdb.ErrNoTransaction)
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
	_, err = texter.cfg.Outbox.EnqueueText(ctx, tx, about, t.name, Message{To: number, Body: body})
	return err
}

// OptOut stops texts to the number, which replied word (STOP): a provider's webhook calls it.
func (t *Texter) OptOut(ctx context.Context, number, word string) error {
	n, err := Number(number, t.cfg.Region)
	if err != nil {
		return err
	}
	_, err = t.cfg.Outbox.Pool().Exec(ctx, `
		insert into roux_sms_opt_out (number, at, word) values ($1, $2, $3)
		on conflict (number) do update set at = excluded.at, word = excluded.word`, n, t.cfg.Outbox.Now(), word)
	return err
}

// OptIn lets texts go to the number again, which replied START: a provider's webhook calls it.
func (t *Texter) OptIn(ctx context.Context, number string) error {
	n, err := Number(number, t.cfg.Region)
	if err != nil {
		return err
	}
	_, err = t.cfg.Outbox.Pool().Exec(ctx, `delete from roux_sms_opt_out where number = $1`, n)
	return err
}

// Reply handles a text from the number to the business: a stop word opts the number out, a start word
// back in, a help word is answered (the answer to text back); anything else is dropped. Twilio's webhook
// and the inbox's Reply call it.
func (t *Texter) Reply(ctx context.Context, from, body string) (string, error) {
	switch word := strings.ToUpper(strings.TrimSpace(body)); {
	case slices.Contains(stopWords, word):
		return "", t.OptOut(ctx, from, word)
	case slices.Contains(startWords, word):
		return "", t.OptIn(ctx, from)
	case slices.Contains(helpWords, word):
		return t.cfg.App + ": texts about your work with us. Reply STOP to stop.", nil
	}
	return "", nil
}

package outbox

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/riverqueue/river"
	"github.com/riverqueue/river/riverdriver/riverpgxv5"
	"github.com/riverqueue/river/rivermigrate"
)

const (
	// maxAttempts bounds a message's tries: River's backoff spreads 8 over about an hour.
	maxAttempts = 8
	// retention is how long River keeps a finished job, and so the message's content in it: long enough
	// to look at, short enough that sign-in links and customer links do not linger.
	retention = time.Minute
	// pollInterval is how often a poll-only outbox looks for work: tests, which must not wait long.
	pollInterval = 25 * time.Millisecond
)

// ErrPermanent marks a provider's refusal that trying again cannot change (an address or number it
// will never accept): the message fails at once instead of being retried.
var ErrPermanent = errors.New("outbox: the provider refused the message")

// Permanent wraps a provider's refusal as ErrPermanent, keeping its words.
func Permanent(err error) error { return fmt.Errorf("%w: %w", ErrPermanent, err) }

// Config is an Outbox's settings.
type Config struct {
	// Clock stamps messages; time.Now outside tests.
	Clock func() time.Time
	// PollOnly makes River look for work every 25ms without a LISTEN connection: for tests, whose
	// pools are small and which must not wait.
	PollOnly bool
	// Workers is how many messages are delivered at once; 10 when zero.
	Workers int
}

// Outbox queues messages in the command's transaction and delivers them through the providers once it
// commits. New, then UseEmail/UseText, Open (migrates River's tables), Start, and Stop at shutdown.
type Outbox struct {
	cfg     Config
	email   EmailProvider
	text    TextProvider
	pool    *pgxpool.Pool
	client  *river.Client[pgx.Tx]
	started bool
}

// New is an outbox with no providers yet.
func New(cfg Config) *Outbox {
	if cfg.Workers == 0 {
		cfg.Workers = 10
	}
	return &Outbox{cfg: cfg}
}

// UseEmail sets the email provider. Before Start.
func (o *Outbox) UseEmail(p EmailProvider) { o.email = p }

// UseText sets the text provider. Before Start.
func (o *Outbox) UseText(p TextProvider) { o.text = p }

// EmailProvider is the email provider set, or nil.
func (o *Outbox) EmailProvider() EmailProvider { return o.email }

// TextProvider is the text provider set, or nil.
func (o *Outbox) TextProvider() TextProvider { return o.text }

// Pool is the database the outbox was opened on.
func (o *Outbox) Pool() *pgxpool.Pool { return o.pool }

// Now is the outbox's clock.
func (o *Outbox) Now() time.Time { return o.cfg.Clock() }

type emailArgs struct {
	Email Email `json:"email"`
}

func (emailArgs) Kind() string { return "roux_email" }

type textArgs struct {
	Text Text `json:"text"`
}

func (textArgs) Kind() string { return "roux_text" }

// Open migrates River's tables on pool and makes the client that works the queue. Before Enqueue.
func (o *Outbox) Open(ctx context.Context, pool *pgxpool.Pool) error {
	driver := riverpgxv5.New(pool)
	migrator, err := rivermigrate.New(driver, &rivermigrate.Config{Logger: quiet()})
	if err != nil {
		return err
	}
	if _, err := migrator.Migrate(ctx, rivermigrate.DirectionUp, nil); err != nil {
		return fmt.Errorf("outbox: migrating River's tables: %w", err)
	}
	workers := river.NewWorkers()
	river.AddWorker(workers, &emailWorker{o: o})
	river.AddWorker(workers, &textWorker{o: o})
	client, err := river.NewClient(driver, o.riverConfig(workers))
	if err != nil {
		return err
	}
	o.pool, o.client = pool, client
	return nil
}

// riverConfig is the client's settings. Every finished job, whatever its end, is kept only retention:
// a job holds its message's content, sign-in links included.
func (o *Outbox) riverConfig(workers *river.Workers) *river.Config {
	cfg := &river.Config{
		Logger:                      quiet(),
		MaxAttempts:                 maxAttempts,
		CompletedJobRetentionPeriod: retention,
		DiscardedJobRetentionPeriod: retention,
		CancelledJobRetentionPeriod: retention, // a provider's refusal: River's default keeps it a day
		Queues:                      map[string]river.QueueConfig{river.QueueDefault: {MaxWorkers: o.cfg.Workers}},
		Workers:                     workers,
	}
	if o.cfg.PollOnly {
		cfg.PollOnly, cfg.FetchPollInterval, cfg.FetchCooldown = true, pollInterval, pollInterval
	}
	return cfg
}

// quiet is River's logger: the app's, from WARN up, since River reports each retry at INFO.
func quiet() *slog.Logger {
	return slog.New(levelAtLeast{slog.Default().Handler(), slog.LevelWarn})
}

type levelAtLeast struct {
	slog.Handler
	min slog.Level
}

func (l levelAtLeast) Enabled(ctx context.Context, level slog.Level) bool {
	return level >= l.min && l.Handler.Enabled(ctx, level)
}

// Start begins delivering.
func (o *Outbox) Start(ctx context.Context) error {
	if o.client == nil {
		return errors.New("outbox: Open it on the database before Start")
	}
	if err := o.client.Start(ctx); err != nil {
		return err
	}
	o.started = true
	return nil
}

// Stop finishes the messages being delivered and stops. A message not yet taken stays queued for the
// next start.
func (o *Outbox) Stop(ctx context.Context) error {
	if !o.started {
		return nil
	}
	o.started = false
	return o.client.Stop(ctx)
}

// EnqueueEmail queues e, about the record, in tx: it goes out once tx commits, never if it rolls back.
// name is the email's (estimate-sent, sign-in). It returns the message's id.
func (o *Outbox) EnqueueEmail(ctx context.Context, tx pgx.Tx, about About, name string, e Email) (uuid.UUID, error) {
	return o.enqueue(ctx, tx, queued{about, name, "email", &e.ID, e.To, func() river.JobArgs { return emailArgs{e} }})
}

// EnqueueText queues t, about the record, in tx, as EnqueueEmail does.
func (o *Outbox) EnqueueText(ctx context.Context, tx pgx.Tx, about About, name string, t Text) (uuid.UUID, error) {
	return o.enqueue(ctx, tx, queued{about, name, "text", &t.ID, t.To, func() river.JobArgs { return textArgs{t} }})
}

// queued is one message to enqueue: what it is about, its name and channel, where its id goes (set
// before args is called, so the job carries it), its recipient, and its job.
type queued struct {
	about         About
	name, channel string
	id            *uuid.UUID
	to            string
	args          func() river.JobArgs
}

func (o *Outbox) enqueue(ctx context.Context, tx pgx.Tx, q queued) (uuid.UUID, error) {
	about, id := q.about, q.id
	if o.client == nil {
		return uuid.Nil, errors.New("outbox: not open: the email module opens it on the database when it mounts (Outbox.Open)")
	}
	if err := about.Check(); err != nil {
		return uuid.Nil, err
	}
	*id = uuid.New()
	now := o.cfg.Clock()
	if _, err := tx.Exec(ctx, `insert into roux_message (id, about_kind, about_id, channel, name, to_address, queued_at, updated_at)
		values ($1, $2, $3, $4, $5, $6, $7, $7)`, *id, about.Kind, about.ID, q.channel, q.name, q.to, now); err != nil {
		return uuid.Nil, err
	}
	if _, err := o.client.InsertTx(ctx, tx, q.args(), nil); err != nil {
		return uuid.Nil, err
	}
	return *id, nil
}

// Wait returns once no message is waiting or being delivered (a retry not yet due does not count), or
// with ctx's error. Tests read what was sent after it. A job is due by the app's clock, as River decides
// it: River stamps scheduled_at with that clock, and a database whose clock runs a moment behind (a
// container's) would take a message just queued for one not yet due.
func (o *Outbox) Wait(ctx context.Context) error {
	for {
		var busy bool
		err := o.pool.QueryRow(ctx, `select exists (select 1 from river_job
			where state = 'running' or (state in ('available', 'scheduled', 'retryable') and scheduled_at <= $1))`, time.Now()).Scan(&busy)
		if err != nil {
			return err
		}
		if !busy {
			return nil
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(pollInterval):
		}
	}
}

// delivered records what came of a try: sent with the provider's id, or, when it will not be tried again,
// failed with the reason. The error goes back to River, which retries it unless it is permanent.
func (o *Outbox) delivered(ctx context.Context, id uuid.UUID, provider, providerID string, err error, lastTry bool) error {
	if err == nil {
		_, uerr := o.pool.Exec(ctx, `update roux_message set provider = $2, provider_id = $3, updated_at = $4,
			status = case when status = 'queued' then 'sent' else status end where id = $1`, id, provider, providerID, o.cfg.Clock())
		return uerr
	}
	if errors.Is(err, ErrPermanent) || lastTry {
		if uerr := Update(ctx, o.pool, id, Failed, err.Error(), o.cfg.Clock()); uerr != nil {
			return uerr
		}
	}
	if errors.Is(err, ErrPermanent) {
		return river.JobCancel(err)
	}
	return err
}

type emailWorker struct {
	river.WorkerDefaults[emailArgs]
	o *Outbox
}

func (w *emailWorker) Work(ctx context.Context, job *river.Job[emailArgs]) error {
	e := job.Args.Email
	if w.o.email == nil {
		return w.o.delivered(ctx, e.ID, "", "", Permanent(errors.New("no email provider: the email module sets one (MAIL_PROVIDER)")), true)
	}
	id, err := w.o.email.SendEmail(ctx, e)
	return w.o.delivered(ctx, e.ID, w.o.email.Name(), id, err, job.Attempt >= job.MaxAttempts)
}

type textWorker struct {
	river.WorkerDefaults[textArgs]
	o *Outbox
}

func (w *textWorker) Work(ctx context.Context, job *river.Job[textArgs]) error {
	t := job.Args.Text
	if w.o.text == nil {
		return w.o.delivered(ctx, t.ID, "", "", Permanent(errors.New("no text provider: the SMS module sets one (SMS_PROVIDER)")), true)
	}
	id, err := w.o.text.SendText(ctx, t)
	return w.o.delivered(ctx, t.ID, w.o.text.Name(), id, err, job.Attempt >= job.MaxAttempts)
}

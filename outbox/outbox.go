// Package outbox is what stands between an app's Send and the providers that deliver: each email and
// text is queued in the command's transaction as a River job carrying its content, and recorded as a
// message (roux_message) whose status the provider's webhooks move forward. Content never stays in
// roux_message; it leaves with the job soon after delivery.
package outbox

import (
	"context"
	"embed"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/jwcarman/roux/pgdb"
)

//go:embed migrations/*.sql
var migrations embed.FS

// Migration is the messages sent (roux_message), the inbox (roux_inbox) and each record's delivery
// (the roux_delivery view).
var Migration = pgdb.Migration{Name: "roux-outbox", FS: migrations, Dir: "migrations"}

// About is the record a message is about: an estimate, an invoice, an account. Its delivery is the
// roux_delivery row of the same kind and id.
type About struct {
	Kind string
	ID   uuid.UUID
}

// Check refuses an About without a kind or an id: every message must be about a record.
func (a About) Check() error {
	if a.Kind == "" || a.ID == uuid.Nil {
		return errors.New(`outbox: a message must say what record it is about, with its kind and id: ` +
			`outbox.About{Kind: "estimate", ID: id}`)
	}
	return nil
}

// Email is an email as a provider receives it. ID is its message's, which the provider carries out and
// its webhooks bring back.
type Email struct {
	ID      uuid.UUID
	To      string
	Subject string
	Text    string
	HTML    string
}

// Text is a text as a provider receives it: To in E.164.
type Text struct {
	ID   uuid.UUID
	To   string
	Body string
}

// EmailProvider delivers emails: SMTP, Resend, the inbox. It returns the provider's id for the email.
type EmailProvider interface {
	// Name is what roux_message.provider records: smtp, resend, inbox.
	Name() string
	SendEmail(ctx context.Context, e Email) (string, error)
}

// TextProvider delivers texts: Twilio, the inbox. It returns the provider's id for the text.
type TextProvider interface {
	// Name is what roux_message.provider records: twilio, inbox.
	Name() string
	SendText(ctx context.Context, t Text) (string, error)
}

// Status is what is known of a message. It only moves forward: queued, then sent, then one of
// delivered, bounced or failed, which never change.
type Status string

const (
	Queued    Status = "queued"
	Sent      Status = "sent"
	Delivered Status = "delivered"
	Bounced   Status = "bounced"
	Failed    Status = "failed"
)

// DB is what Update needs: a pool, a transaction or a connection.
type DB interface {
	Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error)
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

// Update records what a provider said of message id, at: a status that would not move it forward (a
// late "sent" after "delivered") changes nothing, and so does an id no message has (a webhook for
// something sent before this table, or by another app).
func Update(ctx context.Context, db DB, id uuid.UUID, status Status, reason string, at time.Time) error {
	_, err := db.Exec(ctx, `update roux_message set status = $2, reason = nullif($3, ''), updated_at = $4
		where id = $1 and (case status when 'queued' then 0 when 'sent' then 1 else 2 end)
		                < (case $2::text when 'queued' then 0 when 'sent' then 1 else 2 end)`,
		id, string(status), reason, at)
	return err
}

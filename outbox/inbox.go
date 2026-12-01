package outbox

import (
	"context"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Inbox is the provider for development and test: it delivers nothing, and keeps each email and text
// whole in roux_inbox for the inbox page (/api/roux/inbox) and rouxtest to show. It is both the email
// and the text provider.
type Inbox struct {
	Pool  *pgxpool.Pool
	Clock func() time.Time
}

// InboxMessage is an email or a text the inbox received; MessageID is its roux_message's.
type InboxMessage struct {
	ID        uuid.UUID `json:"id"`
	MessageID uuid.UUID `json:"messageId"`
	Channel   string    `json:"channel"`
	To        string    `json:"to"`
	Subject   string    `json:"subject"`
	Text      string    `json:"text"`
	HTML      string    `json:"html"`
	At        time.Time `json:"at"`
}

// Name is the inbox's provider name in roux_message.
func (*Inbox) Name() string { return "inbox" }

// SendEmail keeps the email.
func (i *Inbox) SendEmail(ctx context.Context, e Email) (string, error) {
	return i.keep(ctx, InboxMessage{MessageID: e.ID, Channel: "email", To: e.To, Subject: e.Subject, Text: e.Text, HTML: e.HTML})
}

// SendText keeps the text.
func (i *Inbox) SendText(ctx context.Context, t Text) (string, error) {
	return i.keep(ctx, InboxMessage{MessageID: t.ID, Channel: "text", To: t.To, Text: t.Body})
}

func (i *Inbox) keep(ctx context.Context, m InboxMessage) (string, error) {
	id := uuid.New()
	_, err := i.Pool.Exec(ctx, `insert into roux_inbox (id, message_id, channel, to_address, subject, body_text, body_html, at)
		values ($1, $2, $3, $4, $5, $6, $7, $8)`, id, m.MessageID, m.Channel, m.To, m.Subject, m.Text, m.HTML, i.Clock())
	if err != nil {
		return "", err
	}
	return "inbox-" + id.String(), nil
}

// Messages is what the inbox received, newest first: all of it, or only what went to the address or
// number to (compared without case).
func (i *Inbox) Messages(ctx context.Context, to string) ([]InboxMessage, error) {
	rows, err := i.Pool.Query(ctx, `select id, message_id, channel, to_address, subject, body_text, body_html, at
		from roux_inbox where $1 = '' or lower(to_address) = lower($1) order by at desc, id`, to)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(r pgx.CollectableRow) (InboxMessage, error) {
		var m InboxMessage
		err := r.Scan(&m.ID, &m.MessageID, &m.Channel, &m.To, &m.Subject, &m.Text, &m.HTML, &m.At)
		return m, err
	})
}

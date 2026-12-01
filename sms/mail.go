package sms

import (
	"context"
	"strings"

	"github.com/google/uuid"

	"github.com/jwcarman/roux/mail"
)

// ToMail delivers each text as an email, for development and e2e: to <number>@sms.localhost (Mailpit
// shows it), its subject the text's start. The SMS module uses it when SMS_PROVIDER is not set.
func ToMail(s mail.Sender) Sender { return toMail{s} }

type toMail struct{ mail mail.Sender }

func (t toMail) Send(ctx context.Context, m Message) (string, error) {
	subject := []rune(m.Body)
	if len(subject) > 40 {
		subject = append(subject[:40], '…')
	}
	err := t.mail.Send(ctx, mail.Message{
		To:      strings.TrimPrefix(m.To, "+") + "@sms.localhost",
		Subject: "Text: " + string(subject),
		Text:    m.Body,
	})
	return "dev-" + uuid.NewString(), err
}

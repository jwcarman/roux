package customers

import (
	"context"
	"errors"

	"github.com/google/uuid"

	"github.com/jwcarman/roux/mail"
	"github.com/jwcarman/roux/page"
	"github.com/jwcarman/roux/problem"
	"github.com/jwcarman/roux/sms"
)

// NoWayToSendSuffix ends the refusal to send to a customer with no email address and no phone for texts.
const NoWayToSendSuffix = " has no email address or phone for texts: add one on their page, then send"

// RepliedStopSuffix ends the refusal to send to a customer whose only way is texts, after they replied STOP.
const RepliedStopSuffix = " replied STOP to texts and has no email address: add one on their page, then send"

// NotAPhoneSuffix ends the refusal to text a customer whose phone no text can go to (no area code: 555-0142).
const NotAPhoneSuffix = " has a phone number texts can't go to: write it with its area code (614-555-0142) on their page, then send"

// SuppressedSuffix ends the refusal to send to a customer whose email address bounced, when no text can go instead.
const SuppressedSuffix = " has an email address that bounced: correct it on their page, then send"

// Contact is how a customer is reached: their email address, and their phone when they agreed to texts.
type Contact struct {
	Name  string
	Email *string
	Phone *string // nil unless they take texts
}

// ContactOf is how the customer is reached; an unknown one is a 404.
func ContactOf(ctx context.Context, db page.Querier, customer uuid.UUID) (Contact, error) {
	var (
		c         Contact
		sendTexts bool
	)
	err := db.QueryRow(ctx, `select name, nullif(email, ''), nullif(phone, ''), send_texts from customer where id = $1`, customer).
		Scan(&c.Name, &c.Email, &c.Phone, &sendTexts)
	if err != nil {
		return Contact{}, err
	}
	if !sendTexts {
		c.Phone = nil
	}
	return c, nil
}

// Send emails the customer and texts them when they take texts, each through its function, which queues the
// message in the command's transaction. With neither way it is refused, naming the customer. An address that
// bounced is skipped, and a customer who replied STOP is not texted, when the other way still goes; with neither
// left it is refused, naming why. A phone no text can go to is refused, naming the fix, so the owner learns of
// it now rather than never.
func (c Contact) Send(email func(address string) error, text func(phone string) error) error {
	if c.Email == nil && c.Phone == nil {
		return problem.Conflict(c.Name + NoWayToSendSuffix)
	}
	emailed := false
	if c.Email != nil {
		err := email(*c.Email)
		if err != nil && !errors.Is(err, mail.ErrSuppressed) {
			return err
		}
		emailed = err == nil
	}
	bounced := c.Email != nil && !emailed
	if c.Phone == nil {
		if bounced {
			return problem.Conflict(c.Name + SuppressedSuffix)
		}
		return nil
	}
	err := text(*c.Phone)
	switch {
	case errors.Is(err, sms.ErrNotAPhoneNumber):
		return problem.Conflict(c.Name + NotAPhoneSuffix)
	case errors.Is(err, sms.ErrOptedOut) && emailed:
		return nil
	case errors.Is(err, sms.ErrOptedOut) && bounced:
		return problem.Conflict(c.Name + SuppressedSuffix)
	case errors.Is(err, sms.ErrOptedOut):
		return problem.Conflict(c.Name + RepliedStopSuffix)
	}
	return err
}

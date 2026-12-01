package customers

import (
	"context"
	"errors"

	"github.com/google/uuid"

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

// Send emails the customer and texts them when they take texts, each through its function, which sends once the
// command commits. With neither way it is refused, naming the customer. A customer who replied STOP is only
// emailed; with no email address that is refused too, naming STOP. A phone no text can go to is refused, naming
// the fix, so the owner learns of it now rather than never.
func (c Contact) Send(email func(address string) error, text func(phone string) error) error {
	if c.Email == nil && c.Phone == nil {
		return problem.Conflict(c.Name + NoWayToSendSuffix)
	}
	if c.Email != nil {
		if err := email(*c.Email); err != nil {
			return err
		}
	}
	if c.Phone == nil {
		return nil
	}
	err := text(*c.Phone)
	switch {
	case errors.Is(err, sms.ErrNotAPhoneNumber):
		return problem.Conflict(c.Name + NotAPhoneSuffix)
	case errors.Is(err, sms.ErrOptedOut) && c.Email != nil:
		return nil
	case errors.Is(err, sms.ErrOptedOut):
		return problem.Conflict(c.Name + RepliedStopSuffix)
	}
	return err
}

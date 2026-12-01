package sms

import (
	"errors"
	"fmt"
	"strings"

	"github.com/nyaruka/phonenumbers"
)

// ErrNotAPhoneNumber is what Number and Text.Send return for a number no provider can send to: not a number,
// or a local one with no area code (555-0142).
var ErrNotAPhoneNumber = errors.New("sms: not a phone number")

// Number is a phone number as people write it (614-555-0142, +44 20 7946 0958), read in region (the
// organization's country, "US") unless it starts with +, written in E.164 (+16145550142): the form
// providers send to and opt-outs are kept in.
func Number(raw, region string) (string, error) {
	n, err := phonenumbers.Parse(strings.TrimSpace(raw), region)
	if err != nil || phonenumbers.IsPossibleNumberWithReason(n) != phonenumbers.IS_POSSIBLE {
		return "", fmt.Errorf("%w: %q: write it with its area code (614-555-0142), or with its country (+16145550142)", ErrNotAPhoneNumber, raw)
	}
	return phonenumbers.Format(n, phonenumbers.E164), nil
}

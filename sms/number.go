package sms

import (
	"errors"
	"fmt"
	"strings"

	"github.com/jwcarman/roux/internal/phone"
)

// ErrNotAPhoneNumber is what Number and Text.Send return for a number no provider can send to: not a number,
// a local one with no area code (555-0142), or one from outside North America written without its country code.
var ErrNotAPhoneNumber = errors.New("sms: not a phone number")

// Number is a phone number as people write it (614-555-0142, +44 20 7946 0958) in E.164 (+16145550142): the
// form providers send to and opt-outs are kept in. A North American number needs its area code; any other is
// written with + and its country code. It takes what the contract's phone kind takes (problem.Phone).
func Number(raw string) (string, error) {
	n, ok := phone.E164(strings.TrimSpace(raw))
	if !ok {
		return "", fmt.Errorf("%w: %q: write it with its area code (614-555-0142), or with + and its country code (+44 20 7946 0958)", ErrNotAPhoneNumber, raw)
	}
	return n, nil
}

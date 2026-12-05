package problem

import (
	"regexp"

	"github.com/jwcarman/roux/internal/phone"
)

// email is the browser's rule for an address (zod's), word for word: contracts/email.json holds it.
var email = regexp.MustCompile(`^(?:[A-Za-z0-9_'+\-]+\.)*[A-Za-z0-9_'+\-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9\-]*\.)+[A-Za-z]{2,}$`)

// Email is the message for text that is not an email address: ValidEmail, or "" for one. The code roux generates
// for a contract's email kind calls it, on trimmed text; it takes what the browser's email() rule takes.
func Email(s string) string {
	if !email.MatchString(s) {
		return ValidEmail
	}
	return ""
}

// Phone is the message for text that is not a phone number a text can go to: ValidPhone, or "" for one. A
// North American number needs its area code (614-555-0142); any other is written with + and its country code
// (+44 20 7946 0958). The code roux generates for a contract's phone kind calls it, on trimmed text; it takes
// what the browser's phone() rule takes, and what sms.Number reads.
func Phone(s string) string {
	if _, ok := phone.E164(s); !ok {
		return ValidPhone
	}
	return ""
}

package problem

import "regexp"

// email is the browser's rule for an address (zod's), word for word: contracts/email.json holds it.
var email = regexp.MustCompile(`^(?:[A-Za-z0-9_'+\-]+\.)*[A-Za-z0-9_'+\-]*[A-Za-z0-9_+-]@(?:[A-Za-z0-9][A-Za-z0-9\-]*\.)+[A-Za-z]{2,}$`)

// phoneCharacters is what a phone number is written with; the browser's rule (contracts/phone.json) also asks for
// at least 7 digits, which Go's regexp cannot say, so Phone counts them.
var phoneCharacters = regexp.MustCompile(`^[0-9 +\-().]+$`)

// Email is the message for text that is not an email address: ValidEmail, or "" for one. The code roux generates
// for a contract's email kind calls it, on trimmed text; it takes what the browser's email() rule takes.
func Email(s string) string {
	if !email.MatchString(s) {
		return ValidEmail
	}
	return ""
}

// Phone is the message for text that is not a phone number (digits, spaces and + - ( ) ., at least 7 digits):
// BadFormat, or "" for one. The code roux generates for a contract's phone kind calls it, on trimmed text; it
// takes what the browser's phone() rule takes.
func Phone(s string) string {
	digits := 0
	for _, r := range s {
		if r >= '0' && r <= '9' {
			digits++
		}
	}
	if digits < 7 || !phoneCharacters.MatchString(s) {
		return BadFormat
	}
	return ""
}

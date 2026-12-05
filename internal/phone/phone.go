// Package phone is roux's one rule for a phone number, shared by the contract's phone kind (problem.Phone)
// and texting (sms.Number), so a number a form takes is one a text can go to. contracts/phone.json holds
// the cases, which roux-web's phone() passes too.
package phone

import (
	"regexp"
	"strings"
)

// A number is written with digits, + and the separators, which are dropped before it is read: any other
// character is left in, and no pattern below takes it.
var (
	separators = strings.NewReplacer(" ", "", "-", "", "(", "", ")", "", ".", "")
	// A North American number (area code and exchange don't start with 0 or 1), with or without its
	// country code, or + and another country's code and number: E.164's 15 digits at most.
	northAmerican = regexp.MustCompile(`^(?:\+1|1)?([2-9][0-9]{2}[2-9][0-9]{6})$`)
	international = regexp.MustCompile(`^\+[2-9][0-9]{7,14}$`)
)

// E164 is the number as people write it (614-555-0142, +44 20 7946 0958) in E.164 (+16145550142), and
// whether it is one. A number outside North America is written with + and its country code; "(0)", a
// national prefix, is refused, since dropping the parentheses would keep the 0 and make another number.
func E164(s string) (string, bool) {
	if strings.Contains(s, "(0)") {
		return "", false
	}
	compact := separators.Replace(s)
	if m := northAmerican.FindStringSubmatch(compact); m != nil {
		return "+1" + m[1], true
	}
	if international.MatchString(compact) {
		return compact, true
	}
	return "", false
}

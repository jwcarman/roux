package sms

import (
	"fmt"
	"strings"

	"github.com/nyaruka/phonenumbers"
)

// Number is a phone number as people write it (614-555-0142, +44 20 7946 0958), read in region (the
// organization's country, "US") unless it starts with +, written in E.164 (+16145550142): the form
// providers send to and opt-outs are kept in.
func Number(raw, region string) (string, error) {
	n, err := phonenumbers.Parse(strings.TrimSpace(raw), region)
	if err != nil || !phonenumbers.IsPossibleNumber(n) {
		return "", fmt.Errorf("sms: %q is not a phone number: write it as people do (614-555-0142), or with its country (+16145550142)", raw)
	}
	return phonenumbers.Format(n, phonenumbers.E164), nil
}

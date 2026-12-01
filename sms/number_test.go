package sms_test

import (
	"errors"
	"strings"
	"testing"

	"github.com/jwcarman/roux/sms"
)

func TestANumberIsReadInTheOrganizationsCountry(t *testing.T) {
	cases := []struct{ raw, region, want string }{
		{"614-555-0142", "US", "+16145550142"},
		{"+1 (614) 555-0142", "US", "+16145550142"},
		{"(614) 555 0142", "US", "+16145550142"},
		{"+44 20 7946 0958", "US", "+442079460958"},
		{"020 7946 0958", "GB", "+442079460958"},
	}
	for _, c := range cases {
		got, err := sms.Number(c.raw, c.region)
		if err != nil || got != c.want {
			t.Errorf("Number(%q, %q) = %q, %v; want %q", c.raw, c.region, got, err, c.want)
		}
	}
}

func TestWhatIsNotANumberIsRefusedNamingTheForm(t *testing.T) {
	// 555-0142 has no area code: a local number, which no provider can send to.
	for _, raw := range []string{"not a number", "", "12", "555-0142", "12345678"} {
		_, err := sms.Number(raw, "US")
		if !errors.Is(err, sms.ErrNotAPhoneNumber) || !strings.Contains(err.Error(), "+16145550142") {
			t.Errorf("Number(%q) = %v; want an error showing the form", raw, err)
		}
	}
}

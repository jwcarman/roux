package sms_test

import (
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
	for _, raw := range []string{"not a number", "", "12"} {
		_, err := sms.Number(raw, "US")
		if err == nil || !strings.Contains(err.Error(), "+16145550142") {
			t.Errorf("Number(%q) = %v; want an error showing the form", raw, err)
		}
	}
}

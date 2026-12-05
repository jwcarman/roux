package sms_test

import (
	"errors"
	"strings"
	"testing"

	"github.com/jwcarman/roux/sms"
)

// contracts/phone.json holds the full set of cases (internal/phone); these are Number's own: trimming, and
// an error that names the fix.
func TestANumberIsWrittenInE164(t *testing.T) {
	cases := map[string]string{
		" 614-555-0142 ":    "+16145550142",
		"+1 (614) 555-0142": "+16145550142",
		"+44 20 7946 0958":  "+442079460958",
	}
	for raw, want := range cases {
		if got, err := sms.Number(raw); err != nil || got != want {
			t.Errorf("Number(%q) = %q, %v; want %q", raw, got, err, want)
		}
	}
}

func TestWhatNoTextCanGoToIsRefusedNamingTheFix(t *testing.T) {
	// 555-0142 has no area code; 020 7946 0958 is a UK number written without its country code.
	for _, raw := range []string{"not a number", "", "555-0142", "020 7946 0958"} {
		_, err := sms.Number(raw)
		if !errors.Is(err, sms.ErrNotAPhoneNumber) || !strings.Contains(err.Error(), "+44 20 7946 0958") {
			t.Errorf("Number(%q) = %v; want an error showing both forms", raw, err)
		}
	}
}

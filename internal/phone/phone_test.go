package phone_test

import (
	"encoding/json"
	"os"
	"testing"

	"github.com/jwcarman/roux/internal/phone"
)

type fixture struct {
	E164    map[string]string `json:"e164"`
	Invalid []string          `json:"invalid"`
}

func read(t *testing.T) fixture {
	t.Helper()
	data, err := os.ReadFile("../../contracts/phone.json")
	if err != nil {
		t.Fatal(err)
	}
	var f fixture
	if err := json.Unmarshal(data, &f); err != nil {
		t.Fatal(err)
	}
	return f
}

func TestANumberIsWrittenInE164(t *testing.T) {
	for raw, want := range read(t).E164 {
		if got, ok := phone.E164(raw); !ok || got != want {
			t.Errorf("E164(%q) = %q, %v; want %q", raw, got, ok, want)
		}
	}
}

func TestWhatNoTextCanGoToIsRefused(t *testing.T) {
	for _, raw := range read(t).Invalid {
		if got, ok := phone.E164(raw); ok {
			t.Errorf("E164(%q) = %q; want it refused", raw, got)
		}
	}
}

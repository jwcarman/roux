package problem_test

import (
	"encoding/json"
	"os"
	"testing"

	"github.com/jwcarman/roux/problem"
)

type formatFixture struct {
	Message string   `json:"message"`
	Valid   []string `json:"valid"`
	Invalid []string `json:"invalid"`
	// E164 is phone.json's valid numbers, each with what it is in E.164.
	E164 map[string]string `json:"e164"`
}

func readFormat(t *testing.T, name string) formatFixture {
	t.Helper()
	data, err := os.ReadFile("../contracts/" + name)
	if err != nil {
		t.Fatal(err)
	}
	var f formatFixture
	if err := json.Unmarshal(data, &f); err != nil {
		t.Fatal(err)
	}
	return f
}

// Email and Phone take what the browser's email() and phone() take (contracts/email.json, contracts/phone.json;
// web/roux-web/src/form/rules.contract.test.ts reads the same files).
func TestFormatsMatchTheFixtures(t *testing.T) {
	for name, check := range map[string]func(string) string{"email.json": problem.Email, "phone.json": problem.Phone} {
		f := readFormat(t, name)
		for s := range f.E164 {
			f.Valid = append(f.Valid, s)
		}
		for _, s := range f.Valid {
			if m := check(s); m != "" {
				t.Errorf("%s: %q refused: %s", name, s, m)
			}
		}
		for _, s := range f.Invalid {
			if m := check(s); m != f.Message {
				t.Errorf("%s: %q: got %q, want %q", name, s, m, f.Message)
			}
		}
	}
}

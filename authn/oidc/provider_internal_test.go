package oidc

import (
	"encoding/json"
	"testing"
)

func TestStringOfSpellsASubjectAttribute(t *testing.T) {
	for name, tc := range map[string]struct {
		in   any
		want string
	}{
		"text":                    {"abc", "abc"},
		"a whole number":          {float64(12345678901), "12345678901"},
		"a number from a decoder": {json.Number("42"), "42"},
		"anything else":           {true, ""},
		"nothing":                 {nil, ""},
	} {
		t.Run(name, func(t *testing.T) {
			if got := stringOf(tc.in); got != tc.want {
				t.Fatalf("stringOf(%v) = %q, want %q", tc.in, got, tc.want)
			}
		})
	}
}

func TestAnAccountOfAProviderNoLongerConfiguredIsNamedByItsIssuer(t *testing.T) {
	m := &Method{
		providers: map[string]*runtime{"google": {p: Provider{Issuer: "https://accounts.google.com"}}},
		order:     []string{"google"},
	}
	if got := m.providerOf("https://accounts.google.com"); got != "google" {
		t.Errorf("a configured provider is named by its id: got %q", got)
	}
	if got := m.providerOf("https://gone.example.test"); got != "https://gone.example.test" {
		t.Errorf("an unknown issuer names itself: got %q", got)
	}
}

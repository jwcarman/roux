package problem_test

import (
	"encoding/json"
	"os"
	"strings"
	"testing"

	"github.com/jwcarman/roux/problem"
)

type limitCase struct {
	Name     string          `json:"name"`
	Kind     string          `json:"kind"`
	Optional bool            `json:"optional"`
	Min      *int64          `json:"min"`
	Max      *int64          `json:"max"`
	Value    json.RawMessage `json:"value"`
	Message  *string         `json:"message"`
}

// messageOf is what the generated Validate says about one value, the way it calls the helpers.
func messageOf(t *testing.T, c limitCase) string {
	t.Helper()
	switch c.Kind {
	case "text":
		var s string
		if err := json.Unmarshal(c.Value, &s); err != nil {
			t.Fatal(err)
		}
		s = strings.TrimSpace(s)
		least := 1
		if c.Optional {
			least = 0
		}
		switch {
		case s == "" && !c.Optional:
			return problem.MustNotBeBlank
		case s == "":
			return ""
		case c.Max == nil:
			return ""
		}
		if c.Min != nil {
			least = int(*c.Min)
		}
		return problem.TextLength(s, least, int(*c.Max))
	case "list":
		var items []string
		if err := json.Unmarshal(c.Value, &items); err != nil {
			t.Fatal(err)
		}
		if len(items) == 0 && c.Min != nil {
			return problem.MustNotBeEmpty
		}
		return problem.Range(float64(len(items)), c.Min, c.Max)
	default:
		var n float64
		if err := json.Unmarshal(c.Value, &n); err != nil {
			t.Fatal(err)
		}
		return problem.Range(n, c.Min, c.Max)
	}
}

// The browser's rules are tested against the same file (web/roux-web/src/form/rules.contract.test.ts).
func TestLimitsMatchTheFixture(t *testing.T) {
	data, err := os.ReadFile("../contracts/limits.json")
	if err != nil {
		t.Fatal(err)
	}
	var fixture struct{ Cases []limitCase }
	if err := json.Unmarshal(data, &fixture); err != nil {
		t.Fatal(err)
	}
	if len(fixture.Cases) == 0 {
		t.Fatal("no cases")
	}
	for _, c := range fixture.Cases {
		t.Run(c.Name, func(t *testing.T) {
			want := ""
			if c.Message != nil {
				want = *c.Message
			}
			if got := messageOf(t, c); got != want {
				t.Errorf("got %q, want %q", got, want)
			}
		})
	}
}

func TestRangeWithNoBounds(t *testing.T) {
	if got := problem.Range(5, nil, nil); got != "" {
		t.Errorf("got %q", got)
	}
}

func TestRangeAtItsBounds(t *testing.T) {
	least, most := int64(1), int64(3)
	for _, n := range []float64{1, 3} {
		if got := problem.Range(n, &least, &most); got != "" {
			t.Errorf("%v: got %q", n, got)
		}
	}
}

func TestTextLengthCountsCodePoints(t *testing.T) {
	if got := problem.TextLength("😀😀", 1, 2); got != "" {
		t.Errorf("got %q", got)
	}
	if got := problem.TextLength("abc", 1, 2); got != problem.MustBeBetween(1, 2) {
		t.Errorf("got %q", got)
	}
	if got := problem.TextLength("a", 2, 3); got != problem.MustBeBetween(2, 3) {
		t.Errorf("got %q", got)
	}
}

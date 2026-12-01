package contract_test

import (
	"strings"
	"testing"

	"github.com/jwcarman/roux/internal/contract"
)

// withInput is a contract whose one command, addThing, takes input (a JSON object's body).
func withInput(input string) string {
	return `{
  "permissions": { "things.write": "Change things" },
  "types": { "Added": { "id": "id" } },
  "commands": {
    "addThing": { "permission": "things.write", "emits": ["thingsChanged"], "input": {` + input + `}, "result": "Added" }
  }
}`
}

func TestFieldObjectFormReadsLimits(t *testing.T) {
	root := t.TempDir()
	feature(t, root, "internal/things", withInput(`
      "title": { "type": "text", "max": 120 },
      "notes": { "type": "text", "max": 2000, "optional": true },
      "ids": { "type": "id[]", "min": 1, "max": 50 },
      "count": { "type": "integer", "min": 0 },
      "plain": "text?"`))
	set, err := contract.Load(root)
	if err != nil {
		t.Fatal(err)
	}
	in := set.Features[0].Commands[0].Input
	byName := map[string]contract.TypeRef{}
	for _, f := range in {
		byName[f.Name] = f.Type
	}
	check := func(name string, kind contract.Kind, optional, list bool, least, most *int64) {
		t.Helper()
		got := byName[name]
		if got.Kind != kind || got.Optional != optional || got.List != list || !same(got.Min, least) || !same(got.Max, most) {
			t.Errorf("%s = %+v", name, got)
		}
	}
	check("title", contract.Text, false, false, nil, n(120))
	check("notes", contract.Text, true, false, nil, n(2000))
	check("ids", contract.ID, false, true, n(1), n(50))
	check("count", contract.Integer, false, false, n(0), nil)
	check("plain", contract.Text, true, false, nil, nil)
}

func TestLimitsRefusedWhereTheyDontApply(t *testing.T) {
	cases := []struct{ name, input, want string }{
		{"a date", `"day": { "type": "date", "max": 3 }`, "field day: min and max apply to text, integer, number and lists"},
		{"an email address", `"mail": { "type": "email", "max": 80 }`, "field mail: min and max apply to text, integer, number and lists, not email"},
		{"a phone number", `"call": { "type": "phone", "min": 7 }`, "field call: min and max apply to text, integer, number and lists, not phone"},
		{"a text min alone", `"title": { "type": "text", "min": 2 }`, "field title: text's min needs a max"},
		{"a text max of 0", `"title": { "type": "text", "max": 0 }`, "field title: max must be at least 1"},
		{"a min over the max", `"count": { "type": "integer", "min": 5, "max": 4 }`, "field count: min must not be more than max"},
		{"optional twice", `"title": { "type": "text?", "optional": true }`, `field title: write optional once: "text" with "optional": true, or "text?"`},
		{"an optional list", `"ids": { "type": "id[]", "optional": true }`, `field ids: a list is never optional: an empty list is none; drop "optional"`},
		{"an unknown key", `"title": { "type": "text", "maxLength": 3 }`, `unknown key "maxLength"`},
		{"no type", `"title": { "max": 3 }`, `field title: an object field names its "type"`},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			root := t.TempDir()
			feature(t, root, "internal/things", withInput(c.input))
			_, err := contract.Load(root)
			if err == nil || !strings.Contains(err.Error(), c.want) {
				t.Errorf("err = %v, want %q", err, c.want)
			}
		})
	}
}

func TestLimitsOnQueryArgsAndTypesRefused(t *testing.T) {
	cases := map[string]string{
		"a type's field": `{ "types": { "Thing": { "title": { "type": "text", "max": 3 } } } }`,
		"a query's arg": `{ "permissions": { "things.read": "See things" }, "types": { "Row": { "id": "id" } },
		  "queries": { "things": { "permission": "things.read", "args": { "q": { "type": "text", "max": 3 } },
		  "row": "Row", "sorts": ["ID"], "defaultSort": "ID" } } }`,
	}
	for name, text := range cases {
		t.Run(name, func(t *testing.T) {
			root := t.TempDir()
			feature(t, root, "internal/things", text)
			_, err := contract.Load(root)
			if err == nil || !strings.Contains(err.Error(), "limits apply to a command's input") {
				t.Errorf("err = %v", err)
			}
		})
	}
}

func n(v int64) *int64 { return &v }

func same(a, b *int64) bool { return (a == nil && b == nil) || (a != nil && b != nil && *a == *b) }

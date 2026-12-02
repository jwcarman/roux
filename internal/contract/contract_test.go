package contract_test

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/jwcarman/roux/internal/contract"
)

// feature writes a contract for the package in dir, beside a Go file naming the package.
func feature(t *testing.T, root, dir, text string) {
	t.Helper()
	full := filepath.Join(root, dir)
	if err := os.MkdirAll(full, 0o750); err != nil {
		t.Fatal(err)
	}
	pkg := filepath.Base(dir)
	if err := os.WriteFile(filepath.Join(full, pkg+".go"), []byte("package "+pkg+"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(full, pkg+".contract.json"), []byte(text), 0o600); err != nil {
		t.Fatal(err)
	}
}

const items = `{
  "permissions": { "items.read": "See items", "items.write": "Change items" },
  "types": {
    "ItemRow": { "id": "id", "title": "text", "at": "time?", "names": "text[]", "status": { "choice": ["Open", "Done"] } },
    "Added": { "id": "id" }
  },
  "queries": {
    "items": { "permission": "items.read", "dependsOn": ["itemsChanged"], "args": { "from": "date?" },
      "row": "ItemRow", "sorts": ["DAY", "TITLE"], "defaultSort": "DAY", "search": true }
  },
  "lookups": {
    "assignees": { "permission": "users.read", "result": "users.Member[]" }
  },
  "commands": {
    "addItem": { "permission": "items.write", "emits": ["itemsChanged"], "input": { "title": "text" }, "result": "Added",
      "activity": { "type": "item.added", "text": "Added {input.title}", "anchor": "result.id" } }
  }
}`

func TestLoadReadsAFeature(t *testing.T) {
	root := t.TempDir()
	feature(t, root, "internal/items", items)
	set, err := contract.Load(root)
	if err != nil {
		t.Fatal(err)
	}
	if len(set.Features) != 1 {
		t.Fatalf("features = %d", len(set.Features))
	}
	f := set.Features[0]
	if f.Package != "items" || f.Dir != filepath.Join("internal", "items") {
		t.Errorf("package %q dir %q", f.Package, f.Dir)
	}
	wantFirstType(t, f)
	wantEndpoints(t, f)
}

func wantFirstType(t *testing.T, f contract.Feature) {
	t.Helper()
	var fields []string
	for _, fl := range f.Types[0].Fields {
		fields = append(fields, fl.Name)
	}
	if f.Types[0].Name != "ItemRow" || !slices.Equal(fields, []string{"id", "title", "at", "names", "status"}) {
		t.Errorf("first type %s %v, want ItemRow in the file's order", f.Types[0].Name, fields)
	}
	at := f.Types[0].Fields[2].Type
	if at.Kind != contract.Time || !at.Optional || at.List {
		t.Errorf("at = %+v, want an optional time", at)
	}
	if status := f.Types[0].Fields[4].Type; status.Kind != contract.Choice || !slices.Equal(status.Choice, []string{"Open", "Done"}) {
		t.Errorf("status = %+v", status)
	}
}

func wantEndpoints(t *testing.T, f contract.Feature) {
	t.Helper()
	q := f.Queries[0]
	if q.Name != "items" || !slices.Equal(q.Sorts, []string{"DAY", "TITLE"}) || !q.Search || q.Row != "ItemRow" {
		t.Errorf("query %+v", q)
	}
	if r := f.Lookups[0].Result; r.Kind != contract.Named || r.Package != "users" || r.Name != "Member" || !r.List {
		t.Errorf("lookup result %+v", r)
	}
	a := f.Commands[0].Activity
	if a == nil || !slices.Equal(a.Placeholders, []contract.Path{{Source: "input", Field: "title"}}) || a.Anchor != (contract.Path{Source: "result", Field: "id"}) {
		t.Errorf("activity %+v", a)
	}
}

func TestLoadRefuses(t *testing.T) {
	cases := []struct{ name, text, want string }{
		{"an unknown key", `{"queries": {"items": {"permission": "users.read", "dependOn": [], "row": "R", "sorts": ["A"], "defaultSort": "A"}}, "types": {"R": {"id": "id"}}}`, `unknown key "dependOn"`},
		{"an unknown type word", `{"types": {"R": {"id": "uuid"}}}`, `"uuid" is not a type`},
		{"a command with no result", `{"commands": {"add": {"permission": "users.read", "input": {}}}}`, `command add has no result: name the type it answers, as "result": "ThingChanged" with a "ThingChanged": {"id": "id"} under "types"`},
		{"a lookup with no result", `{"lookups": {"thing": {"permission": "users.read"}}}`, `lookup thing has no result: name the type it answers`},
		{"a missing named type", `{"lookups": {"thing": {"permission": "users.read", "result": "Thing"}}}`, `no type named Thing`},
		{"a lower-case type name", `{"types": {"row": {"id": "id"}}}`, `type names are PascalCase`},
		{"an inline object", `{"types": {"R": {"inner": {"a": "text"}}}}`, `name the object in "types"`},
		{"a permission no one declares", `{"lookups": {"thing": {"permission": "things.read", "result": "users.Member"}}}`, `permission "things.read" is not declared`},
		{"a default sort outside the sorts", `{"types": {"R": {"id": "id"}}, "queries": {"rows": {"permission": "users.read", "row": "R", "sorts": ["A"], "defaultSort": "B"}}}`, `defaultSort "B" is not one of its sorts`},
		{"a lower-case sort", `{"types": {"R": {"id": "id"}}, "queries": {"rows": {"permission": "users.read", "row": "R", "sorts": ["a"], "defaultSort": "a"}}}`, `sorts are UPPER_CASE`},
		{"a list arg", `{"lookups": {"thing": {"permission": "users.read", "args": {"ids": "id[]"}, "result": "users.Member"}}}`, `args are single values`},
		{"an event not camelCase", `{"types": {"R": {"id": "id"}}, "commands": {"add": {"permission": "users.read", "emits": ["Changed"], "input": {}, "result": "R"}}}`, `events are camelCase`},
		{"a placeholder naming no field", `{"types": {"R": {"id": "id"}}, "commands": {"add": {"permission": "users.read", "input": {}, "result": "R", "activity": {"type": "thing.added", "text": "Added {input.name}", "anchor": "result.id"}}}}`, `{input.name} is not a field`},
		{"an anchor that is not an id", `{"types": {"R": {"id": "id", "name": "text"}}, "commands": {"add": {"permission": "users.read", "input": {}, "result": "R", "activity": {"type": "thing.added", "text": "Added", "anchor": "result.name"}}}}`, `the anchor must be an id field`},
		{"an activity type not dotted", `{"types": {"R": {"id": "id"}}, "commands": {"add": {"permission": "users.read", "input": {}, "result": "R", "activity": {"type": "Added", "text": "Added", "anchor": "result.id"}}}}`, `activity type "Added" must be lower case and dotted`},
		{"an endpoint not camelCase", `{"lookups": {"Thing": {"permission": "users.read", "result": "users.Member"}}}`, `endpoint names are camelCase`},
		{"a roux type it doesn't know", `{"lookups": {"thing": {"permission": "users.read", "result": "users.Person"}}}`, `the roux types a contract may name are activity.Entry and users.Member`},
		{"a roux row it doesn't know", `{"queries": {"rows": {"permission": "users.read", "row": "activity.Nope"}}}`, `the roux types a contract may name`},
		{"a page size above its most", `{"types": {"R": {"id": "id"}}, "queries": {"rows": {"permission": "users.read", "row": "R", "pageSize": 50, "maxPageSize": 10}}}`, `pageSize 50 is above maxPageSize 10`},
		{"a page size above roux's most", `{"types": {"R": {"id": "id"}}, "queries": {"rows": {"permission": "users.read", "row": "R", "pageSize": 500}}}`, `pageSize 500 is above maxPageSize 100`},
		{"a default sort with no sorts", `{"types": {"R": {"id": "id"}}, "queries": {"rows": {"permission": "users.read", "row": "R", "defaultSort": "A"}}}`, `defaultSort "A" needs sorts`},
		{"a list of amounts", `{"types": {"R": {"id": "id", "prices": "money[]"}}}`, `a list of amounts of money is not supported`},
		{"an amount as a placeholder", `{"types": {"R": {"id": "id"}}, "commands": {"add": {"permission": "users.read", "input": {"price": "money"}, "result": "R", "activity": {"type": "thing.added", "text": "Added {input.price}", "anchor": "result.id"}}}}`, `{input.price} is an amount of money`},
		{"an input named like a Priced method", `{"types": {"R": {"id": "id"}}, "commands": {"add": {"permission": "users.read", "input": {"amounts": "text"}, "result": "R"}}}`, `"amounts" is the name of a method of an input that takes money`},
		{"a permission and a link", `{"lookups": {"thing": {"permission": "users.read", "link": "thing", "result": "users.Member"}}}`, `it has a permission and a link`},
		{"neither permission nor link", `{"lookups": {"thing": {"result": "users.Member"}}}`, `it names no permission`},
		{"a link that is not a word", `{"types": {"R": {"id": "id"}}, "commands": {"like": {"link": "Thing Link", "input": {}, "result": "R"}}}`, `link "Thing Link" is a kind of link`},
		{"types that are not an object", `{"types": 5}`, `types: must be an object`},
		{"a field name not camelCase", `{"types": {"R": {"Id": "id"}}}`, `field names are camelCase`},
		{"a choice with no words", `{"types": {"R": {"state": {"choice": []}}}}`, `a choice needs at least one word`},
		{"a choice with an unknown key", `{"types": {"R": {"state": {"choice": ["Open"], "bogus": 1}}}}`, `unknown key "bogus"`},
		{"a row that is a list", `{"types": {"R": {"id": "id"}}, "queries": {"rows": {"permission": "users.read", "row": "R[]"}}}`, `a row is one type's name`},
		{"a negative page size", `{"types": {"R": {"id": "id"}}, "queries": {"rows": {"permission": "users.read", "row": "R", "pageSize": -1}}}`, `counts of rows, not below 0`},
		{"an object as an input field", `{"types": {"R": {"id": "id"}}, "commands": {"add": {"permission": "users.read", "input": {"item": "R"}, "result": "R"}}}`, `an input field is a single value`},
		{"a blank activity text", `{"types": {"R": {"id": "id"}}, "commands": {"add": {"permission": "users.read", "input": {}, "result": "R", "activity": {"type": "thing.added", "text": " ", "anchor": "result.id"}}}}`, `the text is the sentence the log shows`},
		{"an anchor that is not a path", `{"types": {"R": {"id": "id"}}, "commands": {"add": {"permission": "users.read", "input": {}, "result": "R", "activity": {"type": "thing.added", "text": "Added", "anchor": "id"}}}}`, `the anchor is input.<field> or result.<field>`},
		{"a related field that is not an id", `{"types": {"R": {"id": "id"}}, "commands": {"add": {"permission": "users.read", "input": {"title": "text"}, "result": "R", "activity": {"type": "thing.added", "text": "Added", "anchor": "result.id", "related": ["input.title"]}}}}`, `related input.title must be an id`},
		{"a list as a placeholder", `{"types": {"R": {"id": "id"}}, "commands": {"add": {"permission": "users.read", "input": {"ids": "id[]"}, "result": "R", "activity": {"type": "thing.added", "text": "Added {input.ids}", "anchor": "result.id"}}}}`, `{input.ids} is not a single value`},
		{"a list of deliveries", `{"types": {"R": {"id": "id", "deliveries": "delivery[]"}}}`, `a delivery is one record's state`},
		{"a default sort direction in lower case", `{"types": {"R": {"id": "id"}}, "queries": {"rows": {"permission": "users.read", "row": "R", "sorts": ["A"], "defaultSort": "A", "defaultSortDirection": "desc"}}}`, `defaultSortDirection "desc" is ASC or DESC`},
		{"a default sort direction with no sorts", `{"types": {"R": {"id": "id"}}, "queries": {"rows": {"permission": "users.read", "row": "R", "defaultSortDirection": "DESC"}}}`, `defaultSortDirection "DESC" needs sorts`},
		{"sorts with no default", `{"types": {"R": {"id": "id"}}, "queries": {"rows": {"permission": "users.read", "row": "R", "sorts": ["A"]}}}`, `defaultSort "" is not one of its sorts`},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			root := t.TempDir()
			feature(t, root, "things", c.text)
			_, err := contract.Load(root)
			if err == nil || !strings.Contains(err.Error(), c.want) || !strings.Contains(err.Error(), "things.contract.json") {
				t.Fatalf("error = %v, want one naming things.contract.json and %q", err, c.want)
			}
		})
	}
}

func TestLoadRefusesANameTwoFeaturesShare(t *testing.T) {
	root := t.TempDir()
	one := `{"lookups": {"thing": {"permission": "users.read", "result": "users.Member"}}}`
	feature(t, root, "a", one)
	feature(t, root, "b", one)
	if _, err := contract.Load(root); err == nil || !strings.Contains(err.Error(), `"thing" is also an endpoint of a`) {
		t.Fatalf("error = %v", err)
	}
}

func TestLoadRefusesAContractWithNoGoBesideIt(t *testing.T) {
	root := t.TempDir()
	if err := os.WriteFile(filepath.Join(root, "lone.contract.json"), []byte(`{}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := contract.Load(root); err == nil || !strings.Contains(err.Error(), "no Go package") {
		t.Fatalf("error = %v", err)
	}
}

// every is a command whose input takes each kind of field the generated Go converts, and whose
// activity names one of each kind of placeholder.
const every = `{
  "permissions": {"things.write": "Add things"},
  "types": {"Done": {"id": "id", "count": "integer", "at": "moment", "day": "date"}},
  "commands": {
    "addThing": {
      "permission": "things.write",
      "input": {
        "title": "text", "ids": "integer[]", "ratios": "number[]", "flags": "boolean[]", "qty": "integer",
        "weight": "number?", "on": "boolean?", "day": "date", "when": "moment?", "size": {"choice": ["small", "large"]},
        "owner": "id?", "boss": "id", "ownerIds": "id[]", "note": {"type": "text", "min": 2, "max": 5}, "count": "integer"
      },
      "result": "Done",
      "activity": {
        "type": "thing.added",
        "text": "{input.title} {input.qty} {input.weight} {input.on} {input.day} {input.when} {input.size} {input.owner} {input.count} {result.count} {result.at} {result.day}",
        "anchor": "result.id",
        "related": ["input.boss", "input.ownerIds"]
      }
    }
  }
}`

func TestGoIsGeneratedForEveryKindOfFieldAndPlaceholder(t *testing.T) {
	root := t.TempDir()
	feature(t, root, "things", every)
	set, err := contract.Load(root)
	if err != nil {
		t.Fatal(err)
	}
	src, err := contract.GoFile(set.Features[0])
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{"strconv.FormatInt", "strconv.FormatFloat", "strconv.FormatBool", "time.DateOnly", "time.RFC3339", "related = append(related, w.clean.Boss"} {
		if !strings.Contains(string(src), want) {
			t.Errorf("the generated Go has no %q", want)
		}
	}
}

func TestDeliveryIsRouxDeliveryStates(t *testing.T) {
	root := t.TempDir()
	feature(t, root, "things", `{"types": {"R": {"id": "id", "delivery": "delivery?", "sent": "delivery"}}}`)
	set, err := contract.Load(root)
	if err != nil {
		t.Fatal(err)
	}
	fields := set.Features[0].Types[0].Fields
	states := []string{"delivered", "sent", "sending", "not_delivered"}
	for i, optional := range map[int]bool{1: true, 2: false} {
		ref := fields[i].Type
		if ref.Kind != contract.Choice || !slices.Equal(ref.Choice, states) || ref.Optional != optional {
			t.Errorf("%s: %+v", fields[i].Name, ref)
		}
	}
}

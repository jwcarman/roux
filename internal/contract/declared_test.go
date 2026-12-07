package contract_test

import (
	"bytes"
	"encoding/json"
	"reflect"
	"testing"

	"github.com/jwcarman/roux/internal/contract"
)

const customers = `{
  "permissions": { "customers.read": "See customers", "customers.write": "Change customers" },
  "types": {
    "CustomerRow": { "id": "id", "name": "text", "address": "Address", "tags": "text[]", "owed": "money", "visits": "Visit[]" },
    "Address": { "street": "text", "city": "text" },
    "Visit": { "on": "date" },
    "Customer": { "id": "id", "name": "text", "version": "integer", "owner": "users.Member" },
    "Added": { "id": "id" },
    "Unused": { "x": "text" }
  },
  "queries": {
    "customers": { "permission": "customers.read", "args": { "status": "text?" }, "row": "CustomerRow",
      "sorts": ["NAME"], "defaultSort": "NAME", "search": true },
    "visits": { "permission": "customers.read", "row": "Visit", "sorts": ["ON"], "defaultSort": "ON" }
  },
  "lookups": {
    "customer": { "permission": "customers.read", "args": { "id": "id" }, "result": "Customer" },
    "names": { "permission": "customers.read", "result": "text[]" },
    "owner": { "permission": "customers.read", "result": "users.Member" }
  },
  "commands": {
    "addCustomer": { "permission": "customers.write", "input": { "name": "text", "phone": "phone" }, "result": "Added" }
  }
}`

func loadCustomers(t *testing.T) (string, contract.Set) {
	t.Helper()
	root := t.TempDir()
	feature(t, root, "internal/customers", customers)
	set, err := contract.Load(root)
	if err != nil {
		t.Fatal(err)
	}
	return root, set
}

func compact(t *testing.T, text string) string {
	t.Helper()
	var out bytes.Buffer
	if err := json.Compact(&out, []byte(text)); err != nil {
		t.Fatal(err)
	}
	return out.String()
}

func TestDeclaredIsTheEntryAndEachTypeItNamesAsWritten(t *testing.T) {
	root, set := loadCustomers(t)
	cases := []struct {
		kind, name, entry string
		types             []string
	}{
		{"query", "customers", `{ "permission": "customers.read", "args": { "status": "text?" }, "row": "CustomerRow",
      "sorts": ["NAME"], "defaultSort": "NAME", "search": true }`, []string{"Address", "CustomerRow", "Visit"}},
		{"args", "customers", `{ "permission": "customers.read", "args": { "status": "text?" }, "row": "CustomerRow",
      "sorts": ["NAME"], "defaultSort": "NAME", "search": true }`, []string{"Address", "CustomerRow", "Visit"}},
		{"lookup", "customer", `{ "permission": "customers.read", "args": { "id": "id" }, "result": "Customer" }`, []string{"Customer"}},
		{"command", "addCustomer", `{ "permission": "customers.write", "input": { "name": "text", "phone": "phone" }, "result": "Added" }`, []string{"Added"}},
	}
	written := map[string]string{
		"CustomerRow": `{ "id": "id", "name": "text", "address": "Address", "tags": "text[]", "owed": "money", "visits": "Visit[]" }`,
		"Address":     `{ "street": "text", "city": "text" }`,
		"Visit":       `{ "on": "date" }`,
		"Customer":    `{ "id": "id", "name": "text", "version": "integer", "owner": "users.Member" }`,
		"Added":       `{ "id": "id" }`,
	}
	for _, c := range cases {
		d, err := contract.Declared(root, set, c.kind, c.name)
		if err != nil || d == nil {
			t.Fatalf("%s %s: %v, %v", c.kind, c.name, d, err)
		}
		if d.File != "internal/customers/customers.contract.json" || compact(t, string(d.Declaration)) != compact(t, c.entry) {
			t.Errorf("%s %s: file %q, declaration %s", c.kind, c.name, d.File, d.Declaration)
		}
		var names []string
		for name, text := range d.Types {
			names = append(names, name)
			if compact(t, string(text)) != compact(t, written[name]) {
				t.Errorf("%s %s: type %s is %s", c.kind, c.name, name, text)
			}
		}
		if !sameNames(names, c.types) {
			t.Errorf("%s %s: types %v, want %v", c.kind, c.name, names, c.types)
		}
	}
}

func sameNames(got, want []string) bool {
	seen := map[string]bool{}
	for _, name := range got {
		seen[name] = true
	}
	if len(seen) != len(want) {
		return false
	}
	for _, name := range want {
		if !seen[name] {
			return false
		}
	}
	return true
}

func TestDeclaredIsNilForANameNoContractDeclares(t *testing.T) {
	root, set := loadCustomers(t)
	for _, kind := range []string{"query", "lookup", "args", "command"} {
		if d, err := contract.Declared(root, set, kind, "nope"); d != nil || err != nil {
			t.Errorf("%s nope: %v, %v", kind, d, err)
		}
	}
}

func TestMissingIsEachPathTheDeclarationDoesNotHold(t *testing.T) {
	_, set := loadCustomers(t)
	cases := []struct {
		kind, name   string
		paths, wants []string
	}{
		{"query", "customers",
			[]string{"data/*/name", "data/*/address/city", "data/*/email", "data/*/tags/*", "data/*/owed", "data/*/visits/*/on", "data/*/visits/*/by"},
			[]string{"data/*/email", "data/*/visits/*/by"}},
		{"lookup", "customer", []string{"owner/name", "version", "nick", "name/first"}, []string{"name/first", "nick"}},
		{"args", "customers", []string{"status", "nope"}, []string{"nope"}},
		{"args", "customer", []string{"id"}, nil},
		{"command", "addCustomer", []string{"name", "phone", "email"}, []string{"email"}},
		{"query", "customer", []string{"data/*/name"}, []string{"data/*/name"}},
		{"lookup", "names", []string{"*", "first"}, []string{"first"}},
		{"command", "nope", []string{"name"}, nil},
		{"args", "customers", []string{"search"}, nil},
		{"args", "visits", []string{"search"}, []string{"search"}},
		{"lookup", "owner", []string{"id", "name"}, nil},
	}
	for _, c := range cases {
		if got := contract.Missing(set, c.kind, c.name, c.paths); !reflect.DeepEqual(got, c.wants) {
			t.Errorf("%s %s: missing %v, want %v", c.kind, c.name, got, c.wants)
		}
	}
}

func TestMissingSortsIsEachSortTheQueryLacks(t *testing.T) {
	_, set := loadCustomers(t)
	cases := []struct {
		name         string
		sorts, wants []string
	}{
		{"customers", []string{"NAME"}, nil},
		{"customers", []string{"STATUS", "NAME", "CITY"}, []string{"CITY", "STATUS"}},
		{"customer", []string{"NAME"}, nil},
		{"nope", []string{"NAME"}, nil},
	}
	for _, c := range cases {
		if got := contract.MissingSorts(set, c.name, c.sorts); !reflect.DeepEqual(got, c.wants) {
			t.Errorf("%s %v: missing %v, want %v", c.name, c.sorts, got, c.wants)
		}
	}
}

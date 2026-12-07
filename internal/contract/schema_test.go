package contract_test

import (
	"encoding/json"
	"reflect"
	"testing"

	"github.com/jwcarman/roux/internal/contract"
)

// proofSchemas is the proof feature's contract.gen.json, decoded.
func proofSchemas(t *testing.T) map[string]any {
	t.Helper()
	set, err := contract.Load("proof")
	if err != nil {
		t.Fatal(err)
	}
	file, err := contract.SchemaFile(set)
	if err != nil {
		t.Fatal(err)
	}
	golden(t, "testdata/proof.contract.gen.json", file)
	var out map[string]any
	if err := json.Unmarshal(file, &out); err != nil {
		t.Fatal(err)
	}
	return out
}

// at is the value at keys in a decoded JSON object.
func at(t *testing.T, v any, keys ...string) any {
	t.Helper()
	for _, k := range keys {
		m, ok := v.(map[string]any)
		if !ok {
			t.Fatalf("no %q: %v is not an object", k, v)
		}
		v = m[k]
	}
	return v
}

func TestSchemaFileTypesAQueryAndALookup(t *testing.T) {
	s := proofSchemas(t)
	if got := at(t, s, "version"); got != float64(1) {
		t.Errorf("version = %v", got)
	}
	things := at(t, s, "queries", "things")
	if at(t, things, "kind") != "query" {
		t.Errorf("things kind = %v", at(t, things, "kind"))
	}
	answer := at(t, things, "answer")
	if !reflect.DeepEqual(at(t, answer, "required"), []any{"data", "pagination"}) {
		t.Errorf("a page answers data and pagination: %v", answer)
	}
	if at(t, answer, "properties", "pagination", "title") != "Pagination" {
		t.Errorf("pagination is roux's Pagination: %v", at(t, answer, "properties", "pagination"))
	}
	row := at(t, answer, "properties", "data", "items")
	if at(t, row, "properties", "name", "type") != "string" || at(t, row, "properties", "count", "type") != "integer" {
		t.Errorf("row = %v", row)
	}
	if !reflect.DeepEqual(at(t, row, "properties", "size", "enum"), []any{"small", "large"}) {
		t.Errorf("a choice is an enum: %v", at(t, row, "properties", "size"))
	}
	if !reflect.DeepEqual(at(t, row, "properties", "at", "type"), []any{"string", "null"}) {
		t.Errorf("an optional answer field may be null: %v", at(t, row, "properties", "at"))
	}
	cost, _ := at(t, row, "properties", "cost", "anyOf").([]any)
	if len(cost) != 2 || at(t, cost[0], "title") != "Money" || at(t, cost[1], "type") != "null" {
		t.Errorf("optional money is Money or null: %v", cost)
	}
	thing := at(t, s, "queries", "thing")
	if at(t, thing, "kind") != "lookup" || at(t, thing, "answer", "properties", "madeOn", "type") != "string" {
		t.Errorf("a lookup answers its record: %v", thing)
	}
	if !reflect.DeepEqual(at(t, things, "args", "properties", "size", "enum"), []any{"small", "large"}) {
		t.Errorf("args = %v", at(t, things, "args"))
	}
	if at(t, things, "args", "required") != nil {
		t.Errorf("optional args are not required: %v", at(t, things, "args"))
	}
}

func TestSchemaFileNamesAQuerysSortsAndWhetherItSearches(t *testing.T) {
	s := proofSchemas(t)
	things := at(t, s, "queries", "things")
	if !reflect.DeepEqual(at(t, things, "sorts"), []any{"NAME"}) || at(t, things, "search") != true {
		t.Errorf("a query names its sorts and whether it searches: %v", things)
	}
	if shared := at(t, s, "queries", "sharedThings"); at(t, shared, "search") != false {
		t.Errorf("a query that doesn't search says so: %v", shared)
	}
	if thing := at(t, s, "queries", "thing"); at(t, thing, "sorts") != nil || at(t, thing, "search") != nil {
		t.Errorf("a lookup has no sorts: %v", thing)
	}
}

func TestSchemaFileTypesACommandInput(t *testing.T) {
	s := proofSchemas(t)
	input := at(t, s, "commands", "priceThing", "input")
	if !reflect.DeepEqual(at(t, input, "required"), []any{"name", "price"}) {
		t.Errorf("required = %v", at(t, input, "required"))
	}
	if at(t, input, "properties", "price", "title") != "Money" {
		t.Errorf("money is roux's Money: %v", at(t, input, "properties", "price"))
	}
	tags := at(t, s, "commands", "addThing", "input", "properties", "tags")
	if at(t, tags, "type") != "array" || at(t, tags, "items", "type") != "string" {
		t.Errorf("a list is an array: %v", tags)
	}
}

func TestSchemaFileAgreesWithTheTypeScript(t *testing.T) {
	s := proofSchemas(t)
	shape := at(t, s, "commands", "shapeThing", "input", "properties")
	want := map[string]string{"day": "string", "at": "string", "count": "integer", "weight": "number", "flag": "boolean",
		"owner": "string", "when": "string", "label": "string", "mail": "string", "call": "string"}
	for field, typ := range want {
		if got := at(t, shape, field, "type"); got != typ {
			t.Errorf("%s is %v, want %s (as contract.gen.ts has it)", field, got, typ)
		}
	}
	if at(t, s, "queries", "thingHistory", "answer", "properties", "data", "items", "properties", "actorName", "type") != "string" {
		t.Errorf("roux's own types are typed too: %v", at(t, s, "queries", "thingHistory"))
	}
}

package scaffold

import (
	"bytes"
	"encoding/json"
	"strings"
	"testing"
)

func TestRecordOfALabelMatchesItsGoldenFiles(t *testing.T) {
	page, err := New(labels(t), Request{Route: "/labels/$labelId", Lookup: "label", Command: "editLabel"})
	if err != nil {
		t.Fatal(err)
	}
	matchesGolden(t, "record", page, []string{
		"frontend/src/labels/label.surface.json",
		"frontend/src/labels/label.binding.ts",
		"frontend/src/routes/_signedIn/labels/$labelId.tsx",
		"frontend/src/routes/_signedIn/labels/-$labelId.test.tsx",
	})
	if len(page.Next) != 2 || page.Next[0] != "cd frontend && npm run surfaces" {
		t.Errorf("next = %q: a record's page has no nav entry", page.Next)
	}
}

func TestRecordReadsItsIdFromTheRoute(t *testing.T) {
	page, err := New(labels(t), Request{Route: "/labels/$labelId", Lookup: "label", Command: "editLabel"})
	if err != nil {
		t.Fatal(err)
	}
	binding := contentOf(t, page, "label.binding.ts")
	for _, want := range []string{
		`label: query("label", { id: param("labelId") }),`,
		`labelDraft: draft(query("label", { id: param("labelId") })),`,
		`(label, route) => ({ ...label, id: route.labelId })`,
	} {
		if !strings.Contains(binding, want) {
			t.Errorf("the binding lacks %s:\n%s", want, binding)
		}
	}
	var compact bytes.Buffer
	if err := json.Compact(&compact, []byte(contentOf(t, page, "label.surface.json"))); err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{
		`"version":{"@path":"/labelDraft/version"}`,
		`"title":{"@path":"/label/name"},"back":{"to":"/labels","label":"All labels"}`,
	} {
		if !strings.Contains(compact.String(), want) {
			t.Errorf("the surface lacks %s:\n%s", want, compact.String())
		}
	}
}

func TestRecordWithoutACommandHasNoEdit(t *testing.T) {
	page, err := New(labels(t), Request{Route: "/labels/$labelId", Lookup: "label"})
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(contentOf(t, page, "label.surface.json"), "Dialog") ||
		strings.Contains(contentOf(t, page, "label.binding.ts"), "draft") {
		t.Error("a record's page without --command edits")
	}
}

func TestRecordRefuses(t *testing.T) {
	for _, c := range []struct {
		name string
		req  Request
		want string
	}{
		{"a list's route", Request{Route: "/labels", Lookup: "label"},
			"a record's route has one $param: /labels/$labelId"},
		{"a query as a lookup", Request{Route: "/labels/$labelId", Lookup: "labels"},
			"labels is a query: a list is --query labels"},
		{"an unknown lookup", Request{Route: "/labels/$labelId", Lookup: "lable"},
			"no lookup named lable: the lookups are label, pair, tally"},
		{"a lookup of two args", Request{Route: "/labels/$labelId", Lookup: "pair"},
			"the pair lookup takes id, other: a record's page reads one id from its route"},
		{"an edit without a version", Request{Route: "/labels/$labelId", Lookup: "label", Command: "addLabel"},
			`addLabel doesn't take version: a record's edit sends the version it was loaded at; add "version": "integer" to its input`},
		{"an input the record lacks", Request{Route: "/labels/$labelId", Lookup: "label", Command: "renameLabel"},
			"renameLabel's input title isn't a field of Label: the draft is a copy of the record; add it to Label or leave it out of the command"},
	} {
		t.Run(c.name, func(t *testing.T) {
			_, err := New(labels(t), c.req)
			if err == nil || err.Error() != c.want {
				t.Errorf("error = %v, want %q", err, c.want)
			}
		})
	}
}

func TestRecordFixtureHoldsWhatTheEditInputTakes(t *testing.T) {
	page, err := New(labels(t), Request{Route: "/labels/$labelId", Lookup: "label", Command: "editLabel"})
	if err != nil {
		t.Fatal(err)
	}
	// Label's contact is text, editLabel's an email: the record must hold one the email field submits.
	test := contentOf(t, page, "-$labelId.test.tsx")
	fixture := test[strings.Index(test, "const RECORD"):]
	if fixture = fixture[:strings.Index(fixture, "\n")]; !strings.Contains(fixture, `contact: "pat@example.com"`) {
		t.Errorf("the fixture's contact isn't an email:\n%s", test)
	}
}

func TestRecordReadsItsLookupArgByName(t *testing.T) {
	page, err := New(labels(t), Request{Route: "/tallies/$tallyId", Lookup: "tally", Command: "editTally"})
	if err != nil {
		t.Fatal(err)
	}
	binding := contentOf(t, page, "tally.binding.ts")
	for _, want := range []string{
		`tally: query("tally", { tallyId: param("tallyId") }),`,
		`(tally, route) => ({ ...tally, id: route.tallyId })`,
	} {
		if !strings.Contains(binding, want) {
			t.Errorf("the binding lacks %s:\n%s", want, binding)
		}
	}
}

func TestRecordWithoutTextWaitsForAValueItShows(t *testing.T) {
	page, err := New(labels(t), Request{Route: "/tallies/$tallyId", Lookup: "tally", Command: "editTally"})
	if err != nil {
		t.Fatal(err)
	}
	test := contentOf(t, page, "-$tallyId.test.tsx")
	if strings.Contains(test, `findByRole("table"`) || !strings.Contains(test, `findByText("5", {}, { timeout: 5000 })`) {
		t.Errorf("a record page has no table; it waits for the seats it shows:\n%s", test)
	}
}

func TestMatchersInTheSentBodyAreTypedUnknown(t *testing.T) {
	page, err := New(labels(t), Request{Route: "/tallies/$tallyId", Lookup: "tally", Command: "editTally"})
	if err != nil {
		t.Fatal(err)
	}
	// An asymmetric matcher is any; in an object literal it fails no-unsafe-assignment.
	test := contentOf(t, page, "-$tallyId.test.tsx")
	if !strings.Contains(test, `total: expect.objectContaining({ minorUnits: 1250 }) as unknown`) {
		t.Errorf("the money matcher isn't unknown:\n%s", test)
	}
}

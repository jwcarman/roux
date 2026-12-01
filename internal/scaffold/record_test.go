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
		`"text":{"@path":"/label/name"}`,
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
			"no lookup named lable: the lookups are label, pair"},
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

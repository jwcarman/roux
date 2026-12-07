package scaffold

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"
)

// dataOf is the data block of the surface the page writes at the path ending suffix.
func dataOf(t *testing.T, page Page, suffix string) map[string]map[string]any {
	t.Helper()
	var surface struct {
		Data map[string]map[string]any `json:"data"`
	}
	if err := json.Unmarshal([]byte(contentOf(t, page, suffix)), &surface); err != nil {
		t.Fatal(err)
	}
	return surface.Data
}

func TestAListPageNamesWhatFillsEachPath(t *testing.T) {
	page, err := New(labels(t), Request{Route: "/labels", Query: "labels", Command: "addLabel"})
	if err != nil {
		t.Fatal(err)
	}
	want := map[string]map[string]any{
		"labels":     {"query": "labels"},
		"labelsArgs": {"argsOf": "labels"},
		"draft":      {"sends": "addLabel"},
	}
	if got := dataOf(t, page, "labels.surface.json"); !reflect.DeepEqual(got, want) {
		t.Errorf("data = %v, want %v", got, want)
	}
	page, err = New(labels(t), Request{Route: "/labels", Query: "labels"})
	if err != nil {
		t.Fatal(err)
	}
	if got := dataOf(t, page, "labels.surface.json"); len(got) != 2 || got["draft"] != nil {
		t.Errorf("without a command, data = %v", got)
	}
}

func TestARecordPageNamesItsLookupAndItsDraft(t *testing.T) {
	page, err := New(labels(t), Request{Route: "/labels/$labelId", Lookup: "label", Command: "editLabel"})
	if err != nil {
		t.Fatal(err)
	}
	record := map[string]any{"query": "label", "args": map[string]any{"id": "/labelId"}}
	want := map[string]map[string]any{"labelId": {"param": "labelId"}, "label": record, "labelDraft": {"draft": "label"}}
	if got := dataOf(t, page, "label.surface.json"); !reflect.DeepEqual(got, want) {
		t.Errorf("data = %v, want %v", got, want)
	}
	page, err = New(labels(t), Request{Route: "/labels/$labelId", Lookup: "label"})
	if err != nil {
		t.Fatal(err)
	}
	if got := dataOf(t, page, "label.surface.json"); !reflect.DeepEqual(got, map[string]map[string]any{"labelId": {"param": "labelId"}, "label": record}) {
		t.Errorf("without a command, data = %v", got)
	}
}

func TestABindingTakesItsSurfacesGeneratedType(t *testing.T) {
	for _, c := range []struct {
		req           Request
		binding, name string
	}{
		{Request{Route: "/labels", Query: "labels", Command: "addLabel"}, "labels.binding.ts", "Labels"},
		{Request{Route: "/labels/$labelId", Lookup: "label", Command: "editLabel"}, "label.binding.ts", "Label"},
	} {
		page, err := New(labels(t), c.req)
		if err != nil {
			t.Fatal(err)
		}
		binding := contentOf(t, page, c.binding)
		for _, want := range []string{"import type { " + c.name + "Surface } from", "bind<" + c.name + "Surface>("} {
			if !strings.Contains(binding, want) {
				t.Errorf("no %q in %s", want, binding)
			}
		}
	}
}

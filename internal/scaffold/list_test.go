package scaffold

import (
	"bytes"
	"encoding/json"
	"flag"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

var update = flag.Bool("update", false, "rewrite the golden files from what the scaffold writes")

// matchesGolden checks each file the page writes against testdata/golden/<dir>/<base name>, or
// rewrites them with -update.
func matchesGolden(t *testing.T, dir string, page Page, want []string) {
	t.Helper()
	var paths []string
	for _, f := range page.Files {
		paths = append(paths, f.Path)
	}
	if !slices.Equal(paths, want) {
		t.Fatalf("files = %v, want %v", paths, want)
	}
	for _, f := range page.Files {
		golden := filepath.Join("testdata", "golden", dir, path.Base(f.Path))
		if *update {
			if err := os.MkdirAll(filepath.Dir(golden), 0o755); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(golden, f.Content, 0o644); err != nil {
				t.Fatal(err)
			}
			continue
		}
		want, err := os.ReadFile(golden)
		if err != nil {
			t.Fatal(err)
		}
		if string(f.Content) != string(want) {
			t.Errorf("%s differs from %s:\n%s", f.Path, golden, f.Content)
		}
	}
}

func contentOf(t *testing.T, page Page, suffix string) string {
	t.Helper()
	for _, f := range page.Files {
		if strings.HasSuffix(f.Path, suffix) {
			return string(f.Content)
		}
	}
	t.Fatalf("no file ending %s", suffix)
	return ""
}

func TestListOfLabelsMatchesItsGoldenFiles(t *testing.T) {
	page, err := New(labels(t), Request{Route: "/labels", Query: "labels", Command: "addLabel"})
	if err != nil {
		t.Fatal(err)
	}
	matchesGolden(t, "list", page, []string{
		"frontend/src/labels/labels.surface.json",
		"frontend/src/labels/labels.binding.ts",
		"frontend/src/routes/_signedIn/labels/index.tsx",
		"frontend/src/routes/_signedIn/labels/-index.test.tsx",
	})
}

func TestListLeavesOutAnOptionalFilter(t *testing.T) {
	page, err := New(labels(t), Request{Route: "/labels", Query: "labels"})
	if err != nil {
		t.Fatal(err)
	}
	binding := contentOf(t, page, "labels.binding.ts")
	if strings.Contains(binding, "colour") {
		t.Errorf("the binding reads the optional colour filter:\n%s", binding)
	}
	if strings.Contains(contentOf(t, page, "labels.surface.json"), "Dialog") {
		t.Error("a list without --command has an add Dialog")
	}
}

func TestListStartsInTheContractsDefaultSortDirection(t *testing.T) {
	set := labels(t)
	set.Features[0].Queries[0].DefaultSortDirection = "DESC"
	page, err := New(set, Request{Route: "/labels", Query: "labels"})
	if err != nil {
		t.Fatal(err)
	}
	if binding := contentOf(t, page, "labels.binding.ts"); !strings.Contains(binding, `sortDirection: "DESC"`) {
		t.Errorf("the binding doesn't start newest first:\n%s", binding)
	}
	if test := contentOf(t, page, "-index.test.tsx"); !strings.Contains(test, `sortDirection: "DESC"`) {
		t.Errorf("the route test doesn't expect DESC:\n%s", test)
	}
}

func TestListRefuses(t *testing.T) {
	for _, c := range []struct {
		name string
		req  Request
		want string
	}{
		{"an unknown query", Request{Route: "/labels", Query: "lables"},
			"no query named lables: the queries are history, labels, notes"},
		{"a lookup as a query", Request{Route: "/labels", Query: "label"},
			"label is a lookup: a record's page is --lookup label"},
		{"a query needing an arg the route lacks", Request{Route: "/notes", Query: "notes"},
			"the notes query takes labelId, which the route /notes doesn't have: scaffold the list on that record's page, as a Card"},
		{"a query in a fixed order", Request{Route: "/history", Query: "history"},
			"the history query is in a fixed order (no sorts), and a DataTable sorts: give it sorts, or show it another way (an ActivityList for a history)"},
		{"an id input", Request{Route: "/labels", Query: "labels", Command: "addNote"},
			"addNote's labelId is an id the page can't offer without a choices lookup: draw its Select after scaffolding, or scaffold without --command"},
		{"an unknown command", Request{Route: "/labels", Query: "labels", Command: "addLable"},
			"no command named addLable: the commands are addLabel, addNote, editLabel, editTally, renameLabel"},
		{"a deeper route", Request{Route: "/a/b/c", Query: "labels"},
			"/a/b/c is neither a list (/labels) nor a record (/labels/$labelId): a child list goes in a Card on its parent's page"},
		{"a list on a record's route", Request{Route: "/labels/$labelId", Query: "labels"},
			"a list's route has no $param: /labels"},
		{"neither", Request{Route: "/labels"},
			"name what the page shows: --query for a list, --lookup for one record"},
		{"both", Request{Route: "/labels", Query: "labels", Lookup: "label"},
			"name what the page shows: --query for a list, --lookup for one record"},
	} {
		t.Run(c.name, func(t *testing.T) {
			_, err := New(labels(t), c.req)
			if err == nil || err.Error() != c.want {
				t.Errorf("error = %v, want %q", err, c.want)
			}
		})
	}
}

func TestListNextSteps(t *testing.T) {
	page, err := New(labels(t), Request{Route: "/labels", Query: "labels", Command: "addLabel"})
	if err != nil {
		t.Fatal(err)
	}
	want := []string{
		"cd frontend && npm run surfaces && npm run build (TanStack Router adds the page to routeTree.gen.ts)",
		`app.json: the Labels sidebar entry has icon "list" and a stand-in description; change both to fit (a Lucide icon name, one sentence)`,
		"go tool roux generate (app.gen.ts), then the gates: npm run lint && npm run coverage && npm run build",
	}
	if !slices.Equal(page.Next, want) {
		t.Errorf("next = %q, want %q", page.Next, want)
	}
}

func TestListFixtureHoldsAMemberAsRouxAnswersOne(t *testing.T) {
	page, err := New(labels(t), Request{Route: "/labels", Query: "labels", Command: "addLabel"})
	if err != nil {
		t.Fatal(err)
	}
	if test := contentOf(t, page, "-index.test.tsx"); !strings.Contains(test, `owner: { id: "owner-1", name: "Example owner", active: true }`) {
		t.Errorf("the row's owner isn't a Member:\n%s", test)
	}
}

func TestAListAlreadyInTheSidebarLeavesAppJSONAsItIs(t *testing.T) {
	app := `{"name": "L", "roles": [{"id": "superadmin", "name": "Owner", "start": "/"}],
  "nav": [{"label": "Labels", "to": "/labels", "icon": "tag", "description": "The labels."}]}`
	existing := func(path string) ([]byte, bool) {
		if path == "app.json" {
			return []byte(app), true
		}
		return nil, false
	}
	page, err := New(labels(t), Request{Route: "/labels", Query: "labels", Existing: existing})
	if err != nil {
		t.Fatal(err)
	}
	if page.AppJSON != nil || !strings.Contains(page.Next[1], "app.json's sidebar has Labels already") {
		t.Errorf("app.json %s, next %q", page.AppJSON, page.Next)
	}
	missing := func(string) ([]byte, bool) { return nil, false }
	if _, err := New(labels(t), Request{Route: "/labels", Query: "labels", Existing: missing}); err == nil || !strings.Contains(err.Error(), "no app.json") {
		t.Errorf("no app.json: %v", err)
	}
}

// emptyTextOf is the list table's emptyText, as JSON.
func emptyTextOf(t *testing.T, page Page) string {
	t.Helper()
	var surface struct {
		Components []map[string]json.RawMessage `json:"components"`
	}
	if err := json.Unmarshal([]byte(contentOf(t, page, "labels.surface.json")), &surface); err != nil {
		t.Fatal(err)
	}
	for _, c := range surface.Components {
		if string(c["id"]) == `"table"` {
			var compact bytes.Buffer
			if err := json.Compact(&compact, c["emptyText"]); err != nil {
				t.Fatal(err)
			}
			return compact.String()
		}
	}
	t.Fatal("no table")
	return ""
}

func TestAListWithSearchSaysWhenNothingMatches(t *testing.T) {
	page, err := New(labels(t), Request{Route: "/labels", Query: "labels"})
	if err != nil {
		t.Fatal(err)
	}
	want := `[{"if":{"@call":"required","args":{"value":{"@path":"/labelsArgs/search"}}},` +
		`"then":{"@call":"formatString","args":{"value":"No labels match \"${/labelsArgs/search}\""}}},` +
		`{"then":"No labels yet"}]`
	if got := emptyTextOf(t, page); got != want {
		t.Errorf("emptyText is\n%s\nnot\n%s", got, want)
	}
}

func TestAListWithoutSearchSaysOnlyThatThereAreNone(t *testing.T) {
	set := labels(t)
	set.Features[0].Queries[0].Search = false
	page, err := New(set, Request{Route: "/labels", Query: "labels"})
	if err != nil {
		t.Fatal(err)
	}
	if got := emptyTextOf(t, page); got != `"No labels yet"` {
		t.Errorf("emptyText is %s, not \"No labels yet\"", got)
	}
}

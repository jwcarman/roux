package main

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"github.com/jwcarman/roux/internal/appfile"
	"github.com/jwcarman/roux/internal/contract"
)

// labelsRequire is a front end whose surfaces are right and require a page of labels, a command
// the contract declares and one it doesn't.
func labelsRequire(string) (surfaceRequires, error) {
	return surfaceRequires{Requires: []requirement{
		{Kind: "query", Name: "labels", Files: []string{"frontend/src/labels/labels.surface.json"}, Fields: []requiredField{
			{Path: "data/*/color", Types: []string{"text", "number"}},
			{Path: "data/*/hint", Types: []string{"text"}, Optional: true},
			{Path: "data/*/name", Types: []string{"text"}},
		}, Sorts: []string{"COLOUR", "NAME"}},
		{Kind: "command", Name: "addLabel", Files: []string{"frontend/src/labels/labels.surface.json"}, Fields: []requiredField{
			{Path: "name", Types: []string{"text"}},
		}},
		{Kind: "command", Name: "removeLabel", Files: []string{"frontend/src/labels/label.surface.json"}, Fields: []requiredField{
			{Path: "id", Types: []string{}},
		}},
		{Kind: "query", Name: "stars", Files: []string{"frontend/src/stars/stars.surface.json"}, Fields: []requiredField{
			{Path: "data/*/count", Types: []string{"number"}},
		}, Sorts: []string{"COUNT"}},
	}}, nil
}

// required is roux requires with args on root, its surfaces read by requirer.
func required(t *testing.T, root string, requirer SurfaceRequirer, args ...string) (int, string) {
	t.Helper()
	var out, errs bytes.Buffer
	code := runWith(append([]string{"requires"}, args...), root, &out, &errs, noFormat, frontEnd{check: noSurfaces, require: requirer})
	return code, out.String() + errs.String()
}

func TestRequiresPrintsWhatTheContractsMustSupply(t *testing.T) {
	code, out := required(t, labelsModule(t), labelsRequire)
	want := "surfaces are right. The contracts must supply:\n" +
		"  query labels (internal/labels/labels.contract.json): add data/*/color (text or number); sorts COLOUR\n" +
		"  command addLabel (internal/labels/labels.contract.json): supplied\n" +
		"  command removeLabel (not declared): id (any)\n" +
		"  query stars (not declared): data/*/count (number); sorts COUNT\n"
	if code != 0 || out != want {
		t.Errorf("exit %d:\n%s\nwant:\n%s", code, out, want)
	}
}

// clientRequire is a front end whose client page, drawn before its route, lists dogs that take
// nothing from the page's $clientId.
func clientRequire(string) (surfaceRequires, error) {
	file := "frontend/src/clients/client.surface.json"
	return surfaceRequires{
		Requires: []requirement{
			{Kind: "query", Name: "dogs", Files: []string{file}, Fields: []requiredField{
				{Path: "data/*/name", Types: []string{"text"}},
			}, UntakenParams: []string{"clientId"}},
			{Kind: "args", Name: "client", Files: []string{file}, Fields: []requiredField{
				{Path: "id", Types: []string{"text"}},
			}},
		},
		Surfaces: []surfaceParams{
			{File: file, Params: []string{"clientId"}, Routes: []string{}},
			{File: "frontend/src/clients/routed.surface.json", Params: []string{"clientId"}, Routes: []string{"/clients/$clientId"}},
		},
	}, nil
}

func TestRequiresNamesTheRouteParamsAQueryTakesNothingFromAndTheRoutesStillToMake(t *testing.T) {
	code, out := required(t, labelsModule(t), clientRequire)
	want := "surfaces are right. The contracts must supply:\n" +
		"  query dogs (not declared): data/*/name (text); takes nothing from the page's $clientId\n" +
		"  args client (not declared): id (text)\n" +
		"Each route must give its surface's params:\n" +
		"  frontend/src/clients/client.surface.json: its route must have $clientId (no route file imports it yet)\n"
	if code != 0 || out != want {
		t.Errorf("exit %d:\n%s\nwant:\n%s", code, out, want)
	}
	code, out = required(t, labelsModule(t), clientRequire, "--json")
	var report struct {
		Requires []struct {
			UntakenParams []string `json:"untakenParams"`
		} `json:"requires"`
		Surfaces []surfaceParams `json:"surfaces"`
	}
	if err := json.Unmarshal([]byte(out), &report); err != nil || code != 0 {
		t.Fatalf("exit %d, %v:\n%s", code, err, out)
	}
	if !reflect.DeepEqual(report.Requires[0].UntakenParams, []string{"clientId"}) || len(report.Surfaces) != 2 ||
		report.Surfaces[0].File != "frontend/src/clients/client.surface.json" {
		t.Errorf("report = %+v", report)
	}
}

func TestRequireSurfacesNamesEachSurfaceFromTheModuleRoot(t *testing.T) {
	report := surfaceRequires{Surfaces: []surfaceParams{{File: "src/clients/client.surface.json", Params: []string{"clientId"}}}}
	inModule(&report)
	if report.Surfaces[0].File != "frontend/src/clients/client.surface.json" {
		t.Errorf("surfaces = %+v", report.Surfaces)
	}
}

// requiresJSON is roux requires --json, as a tool reads it.
type requiresJSON struct {
	Version  int               `json:"version"`
	Findings []appfile.Finding `json:"findings"`
	Requires []struct {
		Kind     string `json:"kind"`
		Name     string `json:"name"`
		Declared *struct {
			File        string                     `json:"file"`
			Declaration json.RawMessage            `json:"declaration"`
			Types       map[string]json.RawMessage `json:"types"`
		} `json:"declared"`
		Missing      []string `json:"missing"`
		Sorts        []string `json:"sorts"`
		MissingSorts []string `json:"missingSorts"`
	} `json:"requires"`
	App struct {
		Roles []struct {
			ID     string   `json:"id"`
			Name   string   `json:"name"`
			Grants []string `json:"grants"`
		} `json:"roles"`
		Permissions []struct {
			Name string `json:"name"`
			File string `json:"file"`
		} `json:"permissions"`
	} `json:"app"`
}

// requiredJSON is roux requires --json on the labels module, its surfaces read by labelsRequire.
func requiredJSON(t *testing.T) requiresJSON {
	t.Helper()
	code, out := required(t, labelsModule(t), labelsRequire, "--json")
	var report requiresJSON
	if err := json.Unmarshal([]byte(out), &report); err != nil || code != 0 {
		t.Fatalf("exit %d, %v:\n%s", code, err, out)
	}
	if report.Version != 1 || report.Findings == nil || len(report.Findings) != 0 || len(report.Requires) != 4 {
		t.Fatalf("report = %+v", report)
	}
	return report
}

func TestRequiresJSONAddsDeclarationsAndWhatTheyLack(t *testing.T) {
	report := requiredJSON(t)
	labels, add, remove := report.Requires[0], report.Requires[1], report.Requires[2]
	if labels.Declared == nil || labels.Declared.File != "internal/labels/labels.contract.json" ||
		!strings.Contains(compacted(t, labels.Declared.Declaration), `"row":"LabelRow"`) ||
		compacted(t, labels.Declared.Types["LabelRow"]) != `{"id":"id","name":"text","version":"integer"}` ||
		!reflect.DeepEqual(labels.Missing, []string{"data/*/color"}) ||
		!reflect.DeepEqual(labels.Sorts, []string{"COLOUR", "NAME"}) || !reflect.DeepEqual(labels.MissingSorts, []string{"COLOUR"}) {
		t.Errorf("labels = %+v", labels)
	}
	if add.Declared == nil || add.Missing == nil || len(add.Missing) != 0 || add.Sorts != nil || add.MissingSorts != nil {
		t.Errorf("addLabel = %+v", add)
	}
	if remove.Declared != nil || remove.Missing == nil || len(remove.Missing) != 0 {
		t.Errorf("removeLabel = %+v", remove)
	}
}

func TestRequiresJSONAddsTheAppsRolesAndPermissions(t *testing.T) {
	app := requiredJSON(t).App
	if len(app.Roles) != 1 || app.Roles[0].ID != "superadmin" || app.Roles[0].Name != "Owner" || app.Roles[0].Grants == nil {
		t.Errorf("roles = %+v", app.Roles)
	}
	files := map[string]string{}
	for _, p := range app.Permissions {
		files[p.Name] = p.File
	}
	if files["labels.manage"] != "internal/labels/labels.contract.json" || files["labels.read"] != "internal/labels/labels.contract.json" {
		t.Errorf("permissions = %+v", app.Permissions)
	}
	if file, ok := files["users.read"]; !ok || file != "" {
		t.Errorf("roux's users.read = %q, %v", file, ok)
	}
}

func TestRequiresWithAFindingPrintsOnlyIt(t *testing.T) {
	finding := func(string) (surfaceRequires, error) {
		return surfaceRequires{Findings: []appfile.Finding{noteFinding}}, nil
	}
	code, out := required(t, labelsModule(t), finding)
	want := "surfaces are wrong:\n  " + noteFinding.String() + "\n"
	if code != 1 || out != want {
		t.Errorf("exit %d:\n%s\nwant:\n%s", code, out, want)
	}
}

func TestRequireSurfacesRunsTheFrontEndsRouxSurfaceTypes(t *testing.T) {
	frontend := t.TempDir()
	bin := filepath.Join(frontend, "node_modules", ".bin")
	if err := os.MkdirAll(bin, 0o750); err != nil {
		t.Fatal(err)
	}
	script := "#!/bin/sh\n[ \"$*\" = \"--requires\" ] || exit 9\n" +
		`echo '{"version": 1, "findings": [], "requires": [{"kind": "lookup", "name": "label", "files": ["src/labels/label.surface.json"], ` +
		`"fields": [{"path": "name", "types": ["text"]}]}]}'` + "\n"
	if err := os.WriteFile(filepath.Join(bin, "roux-surface-types"), []byte(script), 0o700); err != nil {
		t.Fatal(err)
	}
	got, err := requireSurfaces(frontend)
	want := surfaceRequires{Findings: []appfile.Finding{}, Requires: []requirement{{Kind: "lookup", Name: "label", Files: []string{"frontend/src/labels/label.surface.json"},
		Fields: []requiredField{{Path: "name", Types: []string{"text"}}}}}}
	if err != nil || !reflect.DeepEqual(got, want) {
		t.Errorf("got %+v, %v", got, err)
	}
}

func TestRequireSurfacesWithoutRouxWebSaysToInstallIt(t *testing.T) {
	got, err := requireSurfaces(t.TempDir())
	if err != nil || len(got.Findings) != 1 || got.Findings[0].Code != "noRouxWeb" || got.Requires != nil {
		t.Errorf("got %+v, %v", got, err)
	}
}

func TestRequiresUsage(t *testing.T) {
	code, out := required(t, labelsModule(t), labelsRequire, "--x")
	if code != 2 || !strings.Contains(out, "roux requires [--json]") {
		t.Errorf("exit %d: %s", code, out)
	}
}

func compacted(t *testing.T, text json.RawMessage) string {
	t.Helper()
	var out bytes.Buffer
	if err := json.Compact(&out, text); err != nil {
		t.Fatal(err)
	}
	return out.String()
}

func TestOwedNamesOnlyTheSortsWhenEveryFieldIsSupplied(t *testing.T) {
	r := requirement{Kind: "query", Name: "labels", Fields: []requiredField{{Path: "data/*/name", Types: []string{"text"}}},
		Sorts: []string{"NAME"}, Declared: &contract.Declaration{File: "labels.contract.json"}, Missing: []string{}, MissingSorts: []string{"NAME"}}
	if got := owed(r); got != "(labels.contract.json): add sorts NAME" {
		t.Errorf("owed = %q", got)
	}
}

// brokenLabels is the labels module with a query naming a permission nobody declares.
func brokenLabels(t *testing.T) string {
	t.Helper()
	root := labelsModule(t)
	write(t, root, "internal/labels/labels.contract.json", `{
  "permissions": {"labels.read": "See labels"},
  "types": {"LabelRow": {"id": "id", "name": "text"}},
  "queries": {"labels": {"permission": "labels.nope", "row": "LabelRow", "sorts": ["NAME"], "defaultSort": "NAME"}}
}`)
	return root
}

func TestRequiresReportsContractsThatDontLoadOnceTheSurfacesAreRight(t *testing.T) {
	root := brokenLabels(t)
	message := `labels: permission "labels.nope" is not declared: add it under "permissions" in its feature's contract`
	code, out := required(t, root, labelsRequire)
	if code != 1 || out != "contracts are wrong:\n  internal/labels/labels.contract.json: "+message+"\n" {
		t.Errorf("exit %d: %q", code, out)
	}
	code, out = required(t, root, labelsRequire, "--json")
	var report requiresJSON
	if err := json.Unmarshal([]byte(out), &report); err != nil || code != 1 {
		t.Fatalf("exit %d, %v: %s", code, err, out)
	}
	want := []appfile.Finding{{File: "internal/labels/labels.contract.json", Code: "contractInvalid", Message: message}}
	if report.Version != 1 || !reflect.DeepEqual(report.Findings, want) || report.Requires == nil || len(report.Requires) != 0 ||
		report.App.Roles == nil || report.App.Permissions == nil {
		t.Errorf("report = %+v", report)
	}
}

func TestRequiresReportsASurfacesOwnProblemsBeforeTheContracts(t *testing.T) {
	finding := func(string) (surfaceRequires, error) {
		return surfaceRequires{Findings: []appfile.Finding{noteFinding}}, nil
	}
	code, out := required(t, brokenLabels(t), finding)
	if code != 1 || out != "surfaces are wrong:\n  "+noteFinding.String()+"\n" {
		t.Errorf("exit %d: %q", code, out)
	}
}

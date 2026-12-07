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
)

// labelsRequire is a front end whose surfaces are right and require a page of labels, a command
// the contract declares and one it doesn't.
func labelsRequire(string) (surfaceRequires, error) {
	return surfaceRequires{Requires: []requirement{
		{Kind: "query", Name: "labels", Files: []string{"frontend/src/labels/labels.surface.json"}, Fields: []requiredField{
			{Path: "data/*/color", Types: []string{"text", "number"}},
			{Path: "data/*/hint", Types: []string{"text"}, Optional: true},
			{Path: "data/*/name", Types: []string{"text"}},
		}},
		{Kind: "command", Name: "addLabel", Files: []string{"frontend/src/labels/labels.surface.json"}, Fields: []requiredField{
			{Path: "name", Types: []string{"text"}},
		}},
		{Kind: "command", Name: "removeLabel", Files: []string{"frontend/src/labels/label.surface.json"}, Fields: []requiredField{
			{Path: "id", Types: []string{}},
		}},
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
		"  query labels (internal/labels/labels.contract.json): add data/*/color (text or number)\n" +
		"  command addLabel (internal/labels/labels.contract.json): supplied\n" +
		"  command removeLabel (not declared): id (any)\n"
	if code != 0 || out != want {
		t.Errorf("exit %d:\n%s\nwant:\n%s", code, out, want)
	}
}

func TestRequiresJSONAddsDeclarationsMissingAndApp(t *testing.T) {
	code, out := required(t, labelsModule(t), labelsRequire, "--json")
	var report struct {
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
			Missing []string `json:"missing"`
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
	if err := json.Unmarshal([]byte(out), &report); err != nil || code != 0 {
		t.Fatalf("exit %d, %v:\n%s", code, err, out)
	}
	if report.Version != 1 || report.Findings == nil || len(report.Findings) != 0 || len(report.Requires) != 3 {
		t.Fatalf("report = %+v", report)
	}
	labels, add, remove := report.Requires[0], report.Requires[1], report.Requires[2]
	if labels.Declared == nil || labels.Declared.File != "internal/labels/labels.contract.json" ||
		!strings.Contains(compacted(t, labels.Declared.Declaration), `"row":"LabelRow"`) ||
		compacted(t, labels.Declared.Types["LabelRow"]) != `{"id":"id","name":"text","version":"integer"}` ||
		!reflect.DeepEqual(labels.Missing, []string{"data/*/color"}) {
		t.Errorf("labels = %+v", labels)
	}
	if add.Declared == nil || add.Missing == nil || len(add.Missing) != 0 {
		t.Errorf("addLabel = %+v", add)
	}
	if remove.Declared != nil || remove.Missing == nil || len(remove.Missing) != 0 {
		t.Errorf("removeLabel = %+v", remove)
	}
	if len(report.App.Roles) != 1 || report.App.Roles[0].ID != "superadmin" || report.App.Roles[0].Name != "Owner" || report.App.Roles[0].Grants == nil {
		t.Errorf("roles = %+v", report.App.Roles)
	}
	files := map[string]string{}
	for _, p := range report.App.Permissions {
		files[p.Name] = p.File
	}
	if files["labels.manage"] != "internal/labels/labels.contract.json" || files["labels.read"] != "internal/labels/labels.contract.json" {
		t.Errorf("permissions = %+v", report.App.Permissions)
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

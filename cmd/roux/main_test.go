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

func module(t *testing.T) string {
	t.Helper()
	root := t.TempDir()
	write := func(path, text string) {
		full := filepath.Join(root, path)
		if err := os.MkdirAll(filepath.Dir(full), 0o750); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(full, []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	write("go.mod", "module example.com/app\n")
	write("internal/labels/labels.go", "package labels\n")
	write("internal/labels/labels.contract.json", `{"permissions": {"labels.read": "See labels"}, "lookups": {"labelNames": {"permission": "labels.read", "result": "users.Member[]"}}}`)
	return root
}

func TestGenerateWritesTheFilesFromAnywhereInTheModule(t *testing.T) {
	root := module(t)
	var out, errs bytes.Buffer
	if code := run([]string{"generate"}, filepath.Join(root, "internal"), &out, &errs); code != 0 {
		t.Fatalf("exit %d: %s", code, errs.String())
	}
	if !strings.Contains(out.String(), "wrote internal/labels/contract.gen.go") {
		t.Errorf("out = %q", out.String())
	}
	if _, err := os.Stat(filepath.Join(root, "internal/labels/contract.gen.go")); err != nil {
		t.Error(err)
	}
}

func TestCheckNamesAStaleFileAndWritesNothing(t *testing.T) {
	root := module(t)
	var out, errs bytes.Buffer
	if code := run([]string{"generate", "-check"}, root, &out, &errs); code != 1 {
		t.Fatalf("exit %d", code)
	}
	if !strings.Contains(errs.String(), "internal/labels/contract.gen.go") || !strings.Contains(errs.String(), "make generate") {
		t.Errorf("errs = %q", errs.String())
	}
	if _, err := os.Stat(filepath.Join(root, "internal/labels/contract.gen.go")); !os.IsNotExist(err) {
		t.Errorf("check wrote a file")
	}
}

func TestABadContractIsReportedWithItsFile(t *testing.T) {
	root := module(t)
	if err := os.WriteFile(filepath.Join(root, "internal/labels/labels.contract.json"), []byte(`{"lookup": {}}`), 0o600); err != nil {
		t.Fatal(err)
	}
	var out, errs bytes.Buffer
	if code := run([]string{"generate"}, root, &out, &errs); code != 1 || !strings.Contains(errs.String(), `labels.contract.json: unknown key "lookup"`) {
		t.Fatalf("exit %d: %q", code, errs.String())
	}
}

func TestAnUnknownCommandSaysWhatThereIs(t *testing.T) {
	var out, errs bytes.Buffer
	if code := run([]string{"build"}, t.TempDir(), &out, &errs); code != 2 || !strings.Contains(errs.String(), "roux generate [-check]") {
		t.Fatalf("exit %d: %q", code, errs.String())
	}
}

func TestAFileWhoseContractIsGoneIsReportedRemoved(t *testing.T) {
	root := module(t)
	var out, errs bytes.Buffer
	if code := run([]string{"generate"}, root, &out, &errs); code != 0 {
		t.Fatalf("exit %d: %s", code, errs.String())
	}
	if err := os.Remove(filepath.Join(root, "internal/labels/labels.contract.json")); err != nil {
		t.Fatal(err)
	}
	out.Reset()
	if code := run([]string{"generate"}, root, &out, &errs); code != 0 || !strings.Contains(out.String(), "removed internal/labels/contract.gen.go") {
		t.Fatalf("exit %d: %q", code, out.String())
	}
}

// labelsModule is a module whose contract has a list and a record to scaffold.
func labelsModule(t *testing.T) string {
	t.Helper()
	root := t.TempDir()
	for _, f := range []struct{ path, text string }{
		{"go.mod", "module example.com/app\n"},
		{"app.json", `{"name": "Labels", "roles": [{"id": "superadmin", "name": "Owner", "start": "/"}],
  "nav": [{"label": "Home", "to": "/", "icon": "house", "description": "A welcome page."}]}`},
		{"internal/labels/labels.go", "package labels\n"},
		{"internal/labels/labels.contract.json", `{
  "permissions": {"labels.read": "See labels", "labels.manage": "Add labels"},
  "types": {"LabelRow": {"id": "id", "name": "text", "version": "integer"}, "Added": {"id": "id"}},
  "queries": {"labels": {"permission": "labels.read", "row": "LabelRow", "sorts": ["NAME"], "defaultSort": "NAME"}},
  "commands": {"addLabel": {"permission": "labels.manage", "input": {"name": "text"}, "result": "Added"}}
}`},
	} {
		full := filepath.Join(root, f.path)
		if err := os.MkdirAll(filepath.Dir(full), 0o750); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(full, []byte(f.text), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	return root
}

func noFormat(string, []string) error { return nil }

// noSurfaces is a front end whose surfaces are all right.
func noSurfaces(string) ([]appfile.Finding, error) { return nil, nil }

func TestNewSurfaceWritesAListPageAndSaysWhatIsNext(t *testing.T) {
	root := labelsModule(t)
	var out, errs bytes.Buffer
	args := []string{"new", "surface", "/labels", "--query", "labels", "--command", "addLabel"}
	if code := runWith(args, root, &out, &errs, noFormat, frontEnd{check: noSurfaces}); code != 0 {
		t.Fatalf("exit %d: %s", code, errs.String())
	}
	for _, want := range []string{
		"wrote frontend/src/labels/labels.surface.json",
		"wrote frontend/src/routes/_signedIn/labels/-index.test.tsx",
		"next: cd frontend && npm run surfaces && npm run build",
	} {
		if !strings.Contains(out.String(), want) {
			t.Errorf("out lacks %q:\n%s", want, out.String())
		}
	}
	if _, err := os.Stat(filepath.Join(root, "frontend/src/labels/labels.binding.ts")); err != nil {
		t.Error(err)
	}
	app, err := os.ReadFile(filepath.Join(root, "app.json"))
	if err != nil || !strings.Contains(string(app), `"to": "/labels"`) || !strings.Contains(string(app), `"permission": "labels.read"`) {
		t.Errorf("app.json: %s %v", app, err)
	}
	// Scaffolding the list again (its files kept) leaves the sidebar as it is and says so.
	out.Reset()
	errs.Reset()
	if code := runWith(args, root, &out, &errs, noFormat, frontEnd{check: noSurfaces}); code != 1 || !strings.Contains(errs.String(), "already exists") {
		t.Fatalf("again: exit %d: %s", code, errs.String())
	}
}

func TestNewSurfaceKeepsASurfaceThatExistsAndWritesTheRestFromIt(t *testing.T) {
	root := labelsModule(t)
	surface := filepath.Join(root, "frontend/src/labels/labels.surface.json")
	drawn := `{"id":"labels","components":[{"id":"root","component":"Column","children":["table"]},` +
		`{"id":"table","component":"DataTable","rows":{"@path":"/labels"},"pageIndex":{"@path":"/labelsArgs/pageIndex"},` +
		`"sortBy":{"@path":"/labelsArgs/sortBy"},"sortDirection":{"@path":"/labelsArgs/sortDirection"},` +
		`"columns":[{"header":"Label","field":"name","sort":"NAME"}]}]}`
	if err := os.MkdirAll(filepath.Dir(surface), 0o750); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(surface, []byte(drawn), 0o600); err != nil {
		t.Fatal(err)
	}
	var out, errs bytes.Buffer
	if code := runWith([]string{"new", "surface", "/labels", "--query", "labels"}, root, &out, &errs, noFormat, frontEnd{check: noSurfaces}); code != 0 {
		t.Fatalf("exit %d: %s", code, errs.String())
	}
	if !strings.Contains(out.String(), "kept frontend/src/labels/labels.surface.json: the rest is written from it") ||
		strings.Contains(out.String(), "wrote frontend/src/labels/labels.surface.json") {
		t.Errorf("out = %s", out.String())
	}
	if got, _ := os.ReadFile(surface); string(got) != drawn {
		t.Errorf("the surface changed:\n%s", got)
	}
	if _, err := os.Stat(filepath.Join(root, "frontend/src/labels/labels.binding.ts")); err != nil {
		t.Error(err)
	}
}

func TestNewSurfaceRefusesNamingTheFix(t *testing.T) {
	var out, errs bytes.Buffer
	args := []string{"new", "surface", "/labels", "--query", "lables"}
	if code := runWith(args, labelsModule(t), &out, &errs, noFormat, frontEnd{check: noSurfaces}); code != 1 {
		t.Fatalf("exit %d", code)
	}
	if !strings.Contains(errs.String(), "no query named lables: the queries are labels") {
		t.Errorf("errs = %q", errs.String())
	}
}

func TestNewSurfaceUsage(t *testing.T) {
	for _, args := range [][]string{
		{"new", "surface"},
		{"new", "surface", "/labels", "--qery", "labels"},
		{"new", "page", "/labels"},
		{"new", "surface", "/labels", "--query", "labels", "extra"},
	} {
		var out, errs bytes.Buffer
		if code := runWith(args, labelsModule(t), &out, &errs, noFormat, frontEnd{check: noSurfaces}); code != 2 {
			t.Errorf("%v: exit %d", args, code)
		}
		if !strings.Contains(errs.String(), "roux new surface <route> --query <query> [--command <command>]") {
			t.Errorf("%v: errs = %q", args, errs.String())
		}
	}
}

// app is a module with a front end, a route tree and an app.json.
func app(t *testing.T, appJSON string) string {
	t.Helper()
	root := module(t)
	for path, text := range map[string]string{
		"app.json":                      appJSON,
		"frontend/src/routeTree.gen.ts": "export interface FileRoutesByTo {\n  '/': typeof A\n  '/labels': typeof A\n}\n",
	} {
		full := filepath.Join(root, path)
		if err := os.MkdirAll(filepath.Dir(full), 0o750); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(full, []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	return root
}

const labelsApp = `{"name": "Labels", "roles": [
  {"id": "superadmin", "name": "Owner", "start": "/"},
  {"id": "user", "name": "Team member", "grants": ["labels.read"], "start": "/labels"}],
  "nav": [{"label": "Home", "to": "/", "icon": "house", "description": "A welcome page."},
          {"label": "Labels", "to": "/labels", "icon": "tag", "permission": "labels.read", "description": "The labels."}]}`

// generatedApp is app with its generated files written, as an app is after make generate.
func generatedApp(t *testing.T, appJSON string) string {
	t.Helper()
	root := app(t, appJSON)
	var out, errs bytes.Buffer
	if code := run([]string{"generate"}, root, &out, &errs); code != 0 {
		t.Fatalf("generate: exit %d: %s", code, errs.String())
	}
	return root
}

// checked is roux check with args on root, its surfaces checked by surfaces.
func checked(t *testing.T, root string, surfaces SurfaceChecker, args ...string) (int, string) {
	t.Helper()
	var out, errs bytes.Buffer
	code := runWith(append([]string{"check"}, args...), root, &out, &errs, noFormat, frontEnd{check: surfaces})
	return code, out.String() + errs.String()
}

var noteFinding = appfile.Finding{File: "frontend/src/notes/notes.surface.json", Code: "unnamedPath", Component: "note",
	Prop: "text", Path: "/note", Message: "notes's note binds /note, which data does not name"}

func TestCheckReportsTheRolesAndWhatOnlySuperadminHolds(t *testing.T) {
	code, out := checked(t, generatedApp(t, labelsApp), noSurfaces)
	if code != 0 {
		t.Fatalf("exit %d: %s", code, out)
	}
	for _, want := range []string{"app.json is right", "user (Team member) starts on /labels, holds labels.read", "Only superadmin holds: theme.manage"} {
		if !strings.Contains(out, want) {
			t.Errorf("no %q in %s", want, out)
		}
	}
}

func TestCheckJSONIsVersionTwo(t *testing.T) {
	code, out := checked(t, generatedApp(t, labelsApp), noSurfaces, "--json")
	if code != 0 {
		t.Fatalf("exit %d: %s", code, out)
	}
	if !strings.HasPrefix(out, "{\n  \"version\": 2,\n  \"findings\": [],") || !strings.Contains(out, `"inSidebar": true`) {
		t.Errorf("out = %s", out)
	}
}

func TestCheckFoldsInEverySurfaceFinding(t *testing.T) {
	root := generatedApp(t, labelsApp)
	asked := ""
	surfaces := func(frontend string) ([]appfile.Finding, error) {
		asked = frontend
		return []appfile.Finding{noteFinding}, nil
	}
	code, out := checked(t, root, surfaces, "--json")
	if code != 1 || asked != filepath.Join(root, "frontend") {
		t.Fatalf("exit %d, asked %q: %s", code, asked, out)
	}
	var report struct {
		Version  int               `json:"version"`
		Findings []appfile.Finding `json:"findings"`
	}
	if err := json.Unmarshal([]byte(out), &report); err != nil {
		t.Fatal(err)
	}
	if report.Version != 2 || len(report.Findings) != 1 || report.Findings[0] != noteFinding {
		t.Errorf("report = %+v", report)
	}
	if !strings.Contains(out, `"component": "note",`) || !strings.Contains(out, `"prop": "text",`) {
		t.Errorf("out = %s", out)
	}
	code, out = checked(t, root, surfaces)
	want := "surfaces are wrong:\n  frontend/src/notes/notes.surface.json: note's text: notes's note binds /note"
	if code != 1 || !strings.Contains(out, want) || strings.Contains(out, "app.json is right") {
		t.Errorf("exit %d: %s", code, out)
	}
}

func TestCheckNamesAnAppJSONFindingsFileAndField(t *testing.T) {
	root := app(t, strings.Replace(labelsApp, `"to": "/labels", "icon"`, `"to": "/lables", "icon"`, 1))
	code, out := checked(t, root, noSurfaces, "--json")
	if code != 1 {
		t.Fatalf("exit %d", code)
	}
	for _, want := range []string{`"file": "app.json",`, `"code": "navUnknownRoute",`, `"field": "nav[1].to",`} {
		if !strings.Contains(out, want) {
			t.Errorf("no %s in %s", want, out)
		}
	}
	var report struct {
		Findings []map[string]string `json:"findings"`
	}
	if err := json.Unmarshal([]byte(out), &report); err != nil {
		t.Fatal(err)
	}
	for _, key := range []string{"component", "prop", "path"} {
		if _, ok := report.Findings[0][key]; ok {
			t.Errorf("an app.json finding has no %s: %v", key, report.Findings[0])
		}
	}
}

func TestCheckExitsOneOnAFinding(t *testing.T) {
	root := app(t, strings.Replace(labelsApp, `"to": "/labels", "icon"`, `"to": "/lables", "icon"`, 1))
	code, out := checked(t, root, noSurfaces)
	if code != 1 {
		t.Fatalf("exit %d", code)
	}
	if !strings.Contains(out, "app.json is wrong:\n  nav[1].to: \"/lables\" is not a page of the app") {
		t.Errorf("out = %s", out)
	}
	if code, _ := checked(t, root, noSurfaces, "--yaml"); code != 2 {
		t.Errorf("a bad flag: exit %d", code)
	}
}

func TestCheckSaysStaleGeneratedFilesAndChecksNoSurface(t *testing.T) {
	root := app(t, labelsApp)
	surfaces := func(string) ([]appfile.Finding, error) {
		t.Error("surfaces checked against stale contracts")
		return nil, nil
	}
	code, out := checked(t, root, surfaces, "--json")
	if code != 1 || strings.Count(out, `"code": "stale"`) != 1 || !strings.Contains(out, "go tool roux generate") {
		t.Errorf("exit %d: %s", code, out)
	}
}

func TestCheckSurfacesRunsTheFrontEndsRouxSurfaceTypes(t *testing.T) {
	frontend := t.TempDir()
	bin := filepath.Join(frontend, "node_modules", ".bin")
	if err := os.MkdirAll(bin, 0o750); err != nil {
		t.Fatal(err)
	}
	script := "#!/bin/sh\n[ \"$*\" = \"--json\" ] && [ \"$(pwd)\" = \"" + frontend + "\" ] || exit 9\n" +
		`echo '{"version": 1, "findings": [{"file": "src/notes/notes.surface.json", "code": "unnamedPath", ` +
		`"component": "note", "prop": "text", "path": "/note", "message": "notes'"'"'s note binds /note, which data does not name"}]}'` +
		"\nexit 1\n"
	if err := os.WriteFile(filepath.Join(bin, "roux-surface-types"), []byte(script), 0o700); err != nil {
		t.Fatal(err)
	}
	findings, err := checkSurfaces(frontend)
	if err != nil || len(findings) != 1 || findings[0] != noteFinding {
		t.Errorf("findings = %+v, err = %v", findings, err)
	}
}

func TestCheckSurfacesWithoutRouxWebSaysToInstallIt(t *testing.T) {
	findings, err := checkSurfaces(t.TempDir())
	want := appfile.Finding{File: "frontend", Code: "noRouxWeb",
		Message: "frontend has no roux-web installed, so its surfaces were not checked: run npm ci in frontend, then go tool roux check again"}
	if err != nil || len(findings) != 1 || findings[0] != want {
		t.Errorf("findings = %+v, err = %v", findings, err)
	}
}

func TestCheckSurfacesSaysToInstallAMatchingRouxWebWhenItDoesNotReport(t *testing.T) {
	frontend := t.TempDir()
	bin := filepath.Join(frontend, "node_modules", ".bin")
	if err := os.MkdirAll(bin, 0o750); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(bin, "roux-surface-types"), []byte("#!/bin/sh\necho boom >&2\nexit 1\n"), 0o700); err != nil {
		t.Fatal(err)
	}
	findings, err := checkSurfaces(frontend)
	want := appfile.Finding{File: "frontend", Code: "surfaceCheckFailed",
		Message: "frontend's roux-surface-types did not report on the surfaces (exit status 1: boom): " +
			"install the roux-web that matches this roux (npm ci in frontend), then go tool roux check again"}
	if err != nil || len(findings) != 1 || findings[0] != want {
		t.Errorf("findings = %+v, err = %v", findings, err)
	}
}

func TestGenerateRefusesABadAppJSON(t *testing.T) {
	root := app(t, strings.Replace(labelsApp, `"labels.read"]`, `"labels.raed"]`, 1))
	var out, errs bytes.Buffer
	if code := run([]string{"generate"}, root, &out, &errs); code != 1 {
		t.Fatalf("exit %d", code)
	}
	if !strings.Contains(errs.String(), "roles[1].grants[0]") {
		t.Errorf("errs = %s", errs.String())
	}
}

// write puts text at path under root.
func write(t *testing.T, root, path, text string) {
	t.Helper()
	full := filepath.Join(root, path)
	if err := os.MkdirAll(filepath.Dir(full), 0o750); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(full, []byte(text), 0o600); err != nil {
		t.Fatal(err)
	}
}

// noCheck is a front end whose surfaces must not be checked.
func noCheck(t *testing.T) SurfaceChecker {
	return func(string) ([]appfile.Finding, error) {
		t.Error("surfaces checked against contracts that don't load")
		return nil, nil
	}
}

func TestCheckReportsEachContractProblemAsAFinding(t *testing.T) {
	root := labelsModule(t)
	write(t, root, "internal/labels/labels.contract.json", `{
  "permissions": {"labels.read": "See labels"},
  "types": {"LabelRow": {"id": "id", "name": "text"}},
  "queries": {"labels": {"permission": "labels.nope", "row": "LabelRow", "sorts": ["NAME"], "defaultSort": "NAME"}}
}`)
	code, out := checked(t, root, noCheck(t), "--json")
	var report struct {
		Version  int               `json:"version"`
		Findings []appfile.Finding `json:"findings"`
	}
	if err := json.Unmarshal([]byte(out), &report); err != nil || code != 1 {
		t.Fatalf("exit %d, %v: %s", code, err, out)
	}
	want := []appfile.Finding{{File: "internal/labels/labels.contract.json", Code: "contractInvalid",
		Message: `labels: permission "labels.nope" is not declared: add it under "permissions" in its feature's contract`}}
	if report.Version != 2 || !reflect.DeepEqual(report.Findings, want) {
		t.Errorf("report = %+v", report)
	}
	code, out = checked(t, root, noCheck(t))
	if code != 1 || out != "contracts are wrong:\n  internal/labels/labels.contract.json: "+want[0].Message+"\n" {
		t.Errorf("exit %d: %q", code, out)
	}
}

func TestCheckReportsTwoFeaturesTypesOfOneNameWhenThereIsAFrontEnd(t *testing.T) {
	root := labelsModule(t)
	write(t, root, "internal/notes/notes.go", "package notes\n")
	write(t, root, "internal/notes/notes.contract.json", `{
  "permissions": {"notes.write": "Write notes"},
  "types": {"Added": {"id": "id"}},
  "commands": {"addNote": {"permission": "notes.write", "input": {"text": "text"}, "result": "Added"}}
}`)
	if _, out := checked(t, root, noSurfaces, "--json"); strings.Contains(out, "contractInvalid") {
		t.Errorf("without a front end: %s", out)
	}
	write(t, root, "frontend/src/main.tsx", "")
	code, out := checked(t, root, noCheck(t), "--json")
	if code != 1 || !strings.Contains(out, `"file": "internal/notes/notes.contract.json",`) || !strings.Contains(out, `"code": "contractInvalid",`) ||
		!strings.Contains(out, "has a type named Added, as internal/labels/labels.contract.json does, and the front end's contract has one namespace: rename one") {
		t.Errorf("exit %d: %s", code, out)
	}
}

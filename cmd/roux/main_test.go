package main

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"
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

func TestNewSurfaceWritesAListPageAndSaysWhatIsNext(t *testing.T) {
	root := labelsModule(t)
	var out, errs bytes.Buffer
	args := []string{"new", "surface", "/labels", "--query", "labels", "--command", "addLabel"}
	if code := runWith(args, root, &out, &errs, noFormat); code != 0 {
		t.Fatalf("exit %d: %s", code, errs.String())
	}
	for _, want := range []string{
		"wrote frontend/src/labels/labels.surface.json",
		"wrote frontend/src/routes/_signedIn/labels/-index.test.tsx",
		"next: cd frontend && npm run surfaces",
	} {
		if !strings.Contains(out.String(), want) {
			t.Errorf("out lacks %q:\n%s", want, out.String())
		}
	}
	if _, err := os.Stat(filepath.Join(root, "frontend/src/labels/labels.binding.ts")); err != nil {
		t.Error(err)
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
	if code := runWith([]string{"new", "surface", "/labels", "--query", "labels"}, root, &out, &errs, noFormat); code != 0 {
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
	if code := runWith(args, labelsModule(t), &out, &errs, noFormat); code != 1 {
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
		if code := runWith(args, labelsModule(t), &out, &errs, noFormat); code != 2 {
			t.Errorf("%v: exit %d", args, code)
		}
		if !strings.Contains(errs.String(), "roux new surface <route> --query <query> [--command <command>]") {
			t.Errorf("%v: errs = %q", args, errs.String())
		}
	}
}

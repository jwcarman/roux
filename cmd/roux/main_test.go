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

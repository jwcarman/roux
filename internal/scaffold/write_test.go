package scaffold

import (
	"errors"
	"os"
	"path/filepath"
	"slices"
	"testing"
)

func aPage() Page {
	return Page{Files: []File{
		{"frontend/src/labels/labels.surface.json", []byte("{}\n")},
		{"frontend/src/labels/labels.binding.ts", []byte("// binding\n")},
		{"frontend/src/routes/_signedIn/labels/index.tsx", []byte("// route\n")},
	}}
}

func TestWriteMakesTheFilesAndFormatsThem(t *testing.T) {
	root := t.TempDir()
	var formatted []string
	var in string
	err := Write(root, aPage(), func(frontend string, files []string) error {
		in, formatted = frontend, files
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if in != filepath.Join(root, "frontend") {
		t.Errorf("formatted in %s", in)
	}
	want := []string{"src/labels/labels.surface.json", "src/labels/labels.binding.ts", "src/routes/_signedIn/labels/index.tsx"}
	if !slices.Equal(formatted, want) {
		t.Errorf("formatted %v, want %v", formatted, want)
	}
	got, err := os.ReadFile(filepath.Join(root, "frontend/src/routes/_signedIn/labels/index.tsx"))
	if err != nil || string(got) != "// route\n" {
		t.Errorf("the route is %q, %v", got, err)
	}
}

func TestWriteRefusesAnExistingFileAndWritesNothing(t *testing.T) {
	root := t.TempDir()
	existing := filepath.Join(root, "frontend/src/labels/labels.binding.ts")
	if err := os.MkdirAll(filepath.Dir(existing), 0o750); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(existing, []byte("mine\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	called := false
	err := Write(root, aPage(), func(string, []string) error { called = true; return nil })
	want := "frontend/src/labels/labels.binding.ts already exists: roux new surface writes a page's binding, route and test once; edit them (a surface that exists is kept, and the rest written from it)"
	if err == nil || err.Error() != want {
		t.Fatalf("error = %v, want %q", err, want)
	}
	if called {
		t.Error("formatted after refusing")
	}
	if _, err := os.Stat(filepath.Join(root, "frontend/src/labels/labels.surface.json")); !os.IsNotExist(err) {
		t.Error("wrote a file after refusing")
	}
}

func TestWriteSaysWhenFormattingFails(t *testing.T) {
	err := Write(t.TempDir(), aPage(), func(string, []string) error { return errors.New("prettier: not found") })
	if err == nil || err.Error() != "the page is written, but formatting it failed (run npm run format in frontend): prettier: not found" {
		t.Errorf("error = %v", err)
	}
}

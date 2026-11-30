package contract_test

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/jwcarman/roux/internal/contract"
)

// app is a module with one feature and a front end.
func app(t *testing.T) string {
	t.Helper()
	root := t.TempDir()
	feature(t, root, "internal/items", items)
	if err := os.MkdirAll(filepath.Join(root, "frontend", "src"), 0o750); err != nil {
		t.Fatal(err)
	}
	return root
}

func TestWriteWritesEveryFileAndThenNothingIsStale(t *testing.T) {
	root := app(t)
	written, err := contract.Write(root)
	if err != nil {
		t.Fatal(err)
	}
	want := []string{"wrote frontend/src/contract.gen.ts", "wrote frontend/src/permissions.gen.ts", "wrote internal/items/contract.gen.go"}
	if !slices.Equal(written, want) {
		t.Errorf("written = %v, want %v", written, want)
	}
	stale, err := contract.Stale(root)
	if err != nil || len(stale) != 0 {
		t.Errorf("stale = %v, %v", stale, err)
	}
	if again, _ := contract.Write(root); len(again) != 0 {
		t.Errorf("a second write wrote %v", again)
	}
}

func TestStaleNamesAChangedFileAndOneWhoseContractIsGone(t *testing.T) {
	root := app(t)
	if _, err := contract.Write(root); err != nil {
		t.Fatal(err)
	}
	feature(t, root, "internal/old", `{}`)
	if _, err := contract.Write(root); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "frontend/src/contract.gen.ts"), []byte("// edited\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(filepath.Join(root, "internal/old/old.contract.json")); err != nil {
		t.Fatal(err)
	}
	stale, err := contract.Stale(root)
	if err != nil {
		t.Fatal(err)
	}
	if len(stale) != 2 || !strings.Contains(stale[0], "contract.gen.ts") || !strings.Contains(stale[1], "internal/old/contract.gen.go") || !strings.Contains(stale[1], "no contract") {
		t.Errorf("stale = %v", stale)
	}
	if _, err := contract.Write(root); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(root, "internal/old/contract.gen.go")); !os.IsNotExist(err) {
		t.Errorf("the orphan is still there: %v", err)
	}
}

func TestAModuleInsideTheModuleIsLeftToItsOwnGenerate(t *testing.T) {
	root := app(t)
	feature(t, root, "examples/other/internal/notes", `{"permissions": {"notes.read": "See notes"}}`)
	if err := os.WriteFile(filepath.Join(root, "examples/other/go.mod"), []byte("module example.com/other\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	written, err := contract.Write(root)
	if err != nil {
		t.Fatal(err)
	}
	for _, path := range written {
		if strings.Contains(path, "examples/") {
			t.Errorf("wrote %s, inside another module", path)
		}
	}
}

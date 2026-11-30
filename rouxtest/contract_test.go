package rouxtest_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/jwcarman/roux/rouxtest"
)

func TestGeneratedFailsNamingTheStaleFileAndWhatToRun(t *testing.T) {
	root := t.TempDir()
	dir := filepath.Join(root, "labels")
	if err := os.MkdirAll(dir, 0o750); err != nil {
		t.Fatal(err)
	}
	for name, text := range map[string]string{
		"labels.go":            "package labels\n",
		"labels.contract.json": `{"permissions": {"labels.read": "See labels"}}`,
	} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	inner := &recorder{}
	runIn(inner, func(tt rouxtest.T) { rouxtest.Generated(tt, root) })
	if !inner.Failed() || len(inner.msgs) != 1 || !strings.Contains(inner.msgs[0], "labels/contract.gen.go is missing") || !strings.Contains(inner.msgs[0], "make generate") {
		t.Fatalf("messages = %v", inner.msgs)
	}
}

func TestGeneratedFailsOnABadContract(t *testing.T) {
	root := t.TempDir()
	if err := os.WriteFile(filepath.Join(root, "a.go"), []byte("package a\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, "a.contract.json"), []byte(`{"nope": 1}`), 0o600); err != nil {
		t.Fatal(err)
	}
	inner := &recorder{}
	runIn(inner, func(tt rouxtest.T) { rouxtest.Generated(tt, root) })
	if !inner.Failed() || !strings.Contains(strings.Join(inner.msgs, ""), `unknown key "nope"`) {
		t.Fatalf("messages = %v", inner.msgs)
	}
}

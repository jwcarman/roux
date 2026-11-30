package contract_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/jwcarman/roux/internal/contract"
)

// generated is what generating root's one feature says: its Go file's error, else its TypeScript's.
func generated(t *testing.T, root string) error {
	t.Helper()
	_, err := contract.Files(root)
	return err
}

func TestANameTheGeneratedGoWouldDeclareTwiceIsRefused(t *testing.T) {
	for name, c := range map[string]struct{ text, want string }{
		"an event and an activity kind": {`{"types": {"R": {"id": "id"}}, "commands": {"addThing": {"permission": "users.read", "emits": ["thingAdded"], "input": {}, "result": "R",
			"activity": {"type": "thing.added", "text": "Added", "anchor": "result.id"}}}}`, "ThingAdded"},
		"a type and a command":         {`{"types": {"AddC": {"id": "id"}}, "commands": {"addC": {"permission": "users.read", "input": {}, "result": "AddC"}}}`, "AddC"},
		"a type named Handlers":        {`{"types": {"Handlers": {"id": "id"}}}`, "Handlers"},
		"two choice words of one name": {`{"types": {"R": {"size": {"choice": ["in progress", "in-progress"]}}}}`, "RSizeInProgress"},
	} {
		t.Run(name, func(t *testing.T) {
			root := t.TempDir()
			feature(t, root, "things", c.text)
			err := generated(t, root)
			if err == nil || !strings.Contains(err.Error(), c.want) || !strings.Contains(err.Error(), "things.contract.json") || !strings.Contains(err.Error(), "rename") {
				t.Fatalf("error = %v, want one naming things.contract.json, %s and what to rename", err, c.want)
			}
		})
	}
}

func TestAFieldNamedLikeAGeneratedMethodIsRefused(t *testing.T) {
	for name, c := range map[string]struct{ text, want string }{
		"an input field validate": {`{"types": {"R": {"id": "id"}}, "commands": {"add": {"permission": "users.read", "input": {"validate": "text"}, "result": "R"}}}`, `"validate"`},
		"a placeholder type": {`{"types": {"R": {"id": "id"}}, "commands": {"add": {"permission": "users.read", "input": {"type": "text"}, "result": "R",
			"activity": {"type": "thing.added", "text": "Added {input.type}", "anchor": "result.id"}}}}`, `"type"`},
	} {
		t.Run(name, func(t *testing.T) {
			root := t.TempDir()
			feature(t, root, "things", c.text)
			if _, err := contract.Load(root); err == nil || !strings.Contains(err.Error(), c.want) {
				t.Fatalf("error = %v, want one naming %s", err, c.want)
			}
		})
	}
}

func TestTwoContractsInOnePackageAreRefused(t *testing.T) {
	root := t.TempDir()
	feature(t, root, "things", `{}`)
	if err := os.WriteFile(filepath.Join(root, "things", "more.contract.json"), []byte(`{}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := contract.Load(root); err == nil || !strings.Contains(err.Error(), "more.contract.json") || !strings.Contains(err.Error(), "one contract per package") {
		t.Fatalf("error = %v", err)
	}
}

func TestAnAppTypeNamedLikeRouxsTypeScriptIsRefused(t *testing.T) {
	for _, name := range []string{"Member", "ActivityEntry", "NoArgs", "Queries", "Commands"} {
		root := t.TempDir()
		feature(t, root, "things", `{"types": {"`+name+`": {"id": "id"}}}`)
		set, err := contract.Load(root)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := contract.TypeScriptFile(set); err == nil || !strings.Contains(err.Error(), name) || !strings.Contains(err.Error(), "roux's") {
			t.Errorf("%s: error = %v", name, err)
		}
	}
}

func TestAHandWrittenContractGenGoIsNeverRemoved(t *testing.T) {
	root := app(t)
	hand := filepath.Join(root, "internal", "hand", "contract.gen.go")
	if err := os.MkdirAll(filepath.Dir(hand), 0o750); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(hand, []byte("package hand\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	written, err := contract.Write(root)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(hand); err != nil {
		t.Errorf("the hand-written file is gone (written %v)", written)
	}
}

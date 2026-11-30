package contract_test

import (
	"os"
	"strings"
	"testing"

	"github.com/jwcarman/roux/internal/contract"
)

// golden compares got with the committed file; UPDATE=1 rewrites it.
func golden(t *testing.T, path string, got []byte) {
	t.Helper()
	want, err := os.ReadFile(path)
	if err == nil && string(want) == string(got) {
		return
	}
	if os.Getenv("UPDATE") != "" {
		if err := os.WriteFile(path, got, 0o600); err != nil {
			t.Fatal(err)
		}
		return
	}
	t.Fatalf("%s differs from what is generated: run UPDATE=1 go test ./internal/contract and read the diff", path)
}

func TestTheProofsTypeScript(t *testing.T) {
	set, err := contract.Load("proof")
	if err != nil {
		t.Fatal(err)
	}
	ts, err := contract.TypeScriptFile(set)
	if err != nil {
		t.Fatal(err)
	}
	golden(t, "testdata/proof.contract.gen.ts", ts)
	for _, want := range []string{
		"export interface AddThing {\n  name: string;\n  size: string;\n",
		"  at?: string | null;\n",
		"  size: \"small\" | \"large\";\n",
		"export interface ThingsArgs {\n  size?: \"small\" | \"large\";\n",
		"export type NoArgs = Record<string, never>;",
		"export interface ActivityEntry {\n  id: string;\n  occurredAt: string;\n",
		"thingHistory: { kind: \"query\"; args: ThingHistoryArgs; row: ActivityEntry; dependsOn: [\"thingsChanged\"] };",
		"thingCount: { kind: \"lookup\"; args: NoArgs; row: Added; dependsOn: [\"thingsChanged\"] };",
		"addThing: { input: AddThing; result: Added; emits: [\"thingsChanged\", \"activityRecorded\"] };",
	} {
		if !strings.Contains(string(ts), want) {
			t.Errorf("contract.gen.ts lacks %q", want)
		}
	}
	golden(t, "testdata/proof.permissions.gen.ts", contract.PermissionsFile(set))
}

func TestTypeScriptRefusesATypeNameTwoFeaturesShare(t *testing.T) {
	root := t.TempDir()
	feature(t, root, "a", `{"types": {"Added": {"id": "id"}}}`)
	feature(t, root, "b", `{"types": {"Added": {"id": "id"}}}`)
	set, err := contract.Load(root)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := contract.TypeScriptFile(set); err == nil || !strings.Contains(err.Error(), "Added") || !strings.Contains(err.Error(), "rename one") {
		t.Fatalf("error = %v", err)
	}
}

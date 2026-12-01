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

func TestTypeScriptWritesCommandSchemas(t *testing.T) {
	set, err := contract.Load("proof")
	if err != nil {
		t.Fatal(err)
	}
	ts, err := contract.TypeScriptFile(set)
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{
		"import { z } from \"zod\";\n",
		"import { boolean, date, email, id, integer, list, moment, money, number, oneOf, phone, text, time } from \"@jwcarman/roux-web/form\";\n",
		"export const commandSchemas = {\n",
		"  noteThing: z.object({\n    title: text().max(5),\n    note: text().max(5).optional(),\n    ids: list(id()).min(1).max(2),\n    count: integer().min(1),\n    weight: number().max(10),\n  }),\n",
		"    size: oneOf([\"small\", \"large\"]),\n",
		"    at: time().optional(),\n",
		"    flag: boolean(),\n",
		"    when: moment(),\n",
		"    tags: list(text()),\n",
		"    addThing: { emits: [\"thingsChanged\", \"activityRecorded\"], input: commandSchemas.addThing },\n",
	} {
		if !strings.Contains(string(ts), want) {
			t.Errorf("contract.gen.ts lacks %q", want)
		}
	}
	if strings.Index(string(ts), "export const commandSchemas") > strings.Index(string(ts), "export const contract") {
		t.Error("commandSchemas must come before contract, which names them")
	}
}

func TestTypeScriptWithoutCommandsImportsNothing(t *testing.T) {
	root := t.TempDir()
	feature(t, root, "internal/things", `{"types": {"Thing": {"id": "id"}}}`)
	set, err := contract.Load(root)
	if err != nil {
		t.Fatal(err)
	}
	ts, err := contract.TypeScriptFile(set)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(ts), "import") || strings.Contains(string(ts), "commandSchemas") {
		t.Errorf("contract.gen.ts imports or declares schemas with no commands:\n%s", ts)
	}
}

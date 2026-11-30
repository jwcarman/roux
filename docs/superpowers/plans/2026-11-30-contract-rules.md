# Forms Driven by the Contract's Rules Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A command input's rule (type, optional, limits) is written once in the contract; Go checks and Zod schemas are
generated from it, and a surface Form's fields take their rules and the server's errors from the command they feed.

**Architecture:** The contract loader learns an object field form with `min`/`max`. The Go generator checks limits through
two new `problem` helpers. The TypeScript generator emits `commandSchemas` built from roux-web's rules and hangs each on
`contract.commands.<name>.input`. A shared fixture, `contracts/limits.json`, is checked by a Go test and a TypeScript test,
so both sides give the same words. The surface runtime scans each Form for its submit's context paths, gives each field
its input's rule, and places server violations itself. `required`, `@checks`, `serverError` and the binding's `errors` are
removed and refused.

**Tech Stack:** Go (internal/contract, problem), TypeScript (roux-web: form/rules, surface, a2ui), Zod 4, TanStack Form,
A2UI web_core.

**Spec:** `docs/superpowers/specs/2026-11-30-contract-rules-design.md`

## Global Constraints

- Messages are the problem package's / `contracts/messages.json`'s: `Must not be blank`, `Must not be empty`,
  `Must be between {min} and {max} characters` (text only), `Must be at least {n}`, `Must be at most {n}`, `Invalid value`.
- Text is trimmed on both sides; the builder receives trimmed text; optional text blank after trimming is `null` / nil.
- Length counts Unicode code points on both sides (`utf8.RuneCountInString`; `[...s].length`).
- Text length message is `MustBeBetween(least, most)`: `least` = `min`, else 1 when required, 0 when optional. Text `min`
  needs `max`. Numbers and lists: under `min` → `MustBeAtLeast(min)`, over `max` → `MustBeAtMost(max)`. An empty list with a
  `min` → `MustNotBeEmpty`.
- `min`/`max` are integers, allowed on `text`, `integer`, `number` and any list; refused at load on any other type, naming the field.
- No rules on a list's items (shape only, as today).
- Removed, and refused when used: InputField/SelectField `required`, `@checks`, `serverError`; the binding's `command(..., { errors })`.
  The refusal says the rule now comes from the contract's command input.
- Matching a field to an input is by exact `@path` in the Form's submit (its one solid Button) context. Only the submit sets
  rules. Refused: a Form field whose path no submit entry names; two fields on one path; a submit context naming an input
  the command lacks or missing a required input; a Form whose submit is not bound to a command.
- Server errors are kept per Form by the runtime, not in the data model; one shows under its field until the field changes;
  the next submit replaces them all; a violation no field feeds goes to the failure toast.
- `CATALOG_VERSION` becomes `0.5.0`.
- roux rules: no warning suppression, no star imports, no license headers; every exported name documented in the guides and
  the skill (`check-guides.mjs`); guides and skill change together.
- Gates before push: `make check`; in `web/`: `format:check`, `lint`, `typecheck`, `coverage`, `build`, `mutate` (100%);
  template and Roux The Day front ends: `format:check`, `lint`, `coverage`, `build`; `node plugins/roux/scripts/check-guides.mjs`;
  `bash plugins/roux/scripts/check-recipe.sh`; Roux The Day e2e.

## Review Focus

1. An emoji or other astral character in text near the limit: both sides count it as one (Task 1 and 4 fixture rows).
2. Whitespace-only optional text: `null` in the browser, nil in Go, never `""` (Task 3 and 4 tests).
3. A server violation for a field no Form field feeds (e.g. `version`, or `assigneeIds.0`): failure toast, nothing lost (Task 7).
4. Edit after a server error, then submit again: the error clears on edit, and the new submit's errors replace the old (Task 7).
5. A Form whose submit is a navigate event, or a field outside any submit's context: `<Surface>` refuses with a message
   naming the field and the fix, rather than rendering unvalidated fields (Task 6).

---

### Task 1: The limit messages in Go, and the shared fixture

**Files:**
- Create: `problem/limits.go`, `problem/limits_test.go`, `contracts/limits.json`

**Interfaces:**
- Produces:
  - `func problem.TextLength(s string, least, most int) string`: `""` when `least <= code points(s) <= most`, else `MustBeBetween(least, most)`. `s` is already trimmed.
  - `func problem.Range(n int64, least, most *int64) string`: `""` in range; `MustBeAtLeast(*least)` under; `MustBeAtMost(*most)` over; nil bound is none.
  - `contracts/limits.json`: `{"cases": [{"name", "kind": "text"|"integer"|"number"|"list", "optional": bool, "min"?: n, "max"?: n, "value": <json>, "message": string|null}]}`. Text values are untrimmed; `message: null` means accepted. A list value is an array of ids.

- [ ] **Step 1: Write `contracts/limits.json`** with at least these rows: required text `" "` → `Must not be blank`; required text max 5, `"abcdef"` → `Must be between 1 and 5 characters`; optional text max 5, `"abcdef"` → `Must be between 0 and 5 characters`; required text max 3, `"😀😀😀"` → null; required text max 3, `" 😀😀😀😀 "` → `Must be between 1 and 3 characters`; optional text `"   "` → null; text min 3 max 5, `"ab"` → `Must be between 3 and 5 characters`; integer min 1, `0` → `Must be at least 1`; integer max 10, `11` → `Must be at most 10`; list min 1, `[]` → `Must not be empty`; list max 2, three ids → `Must be at most 2`; list min 2, one id → `Must be at least 2`; list with no min, `[]` → null.
- [ ] **Step 2: Write `TestLimitsMatchTheFixture`** in `problem/limits_test.go`. It reads `../contracts/limits.json` and, per case, computes the message with `TextLength` (after `strings.TrimSpace`, blank required → `MustNotBeBlank`, blank optional → accepted) or `Range` (list: empty with `min` → `MustNotBeEmpty`). It asserts equality with `message` (null ↔ `""`). Also, unit tests: `TestRangeWithNoBounds` (`Range(5, nil, nil) == ""`) and `TestTextLengthCountsCodePoints` (`TextLength("😀😀", 1, 2) == ""`).
- [ ] **Step 3: Run** `go test ./problem/`. Expected: FAIL, `undefined: TextLength`.
- [ ] **Step 4: Implement** both functions in `problem/limits.go`, with comments stating the contract (generated code calls them).
- [ ] **Step 5: Run** `go test ./problem/`. Expected: PASS.
- [ ] **Step 6: Commit** `git commit -m "problem: TextLength and Range, and the limits both sides test against"`

### Task 2: The contract's object field form

**Files:**
- Modify: `internal/contract/contract.go` (TypeRef), `internal/contract/check.go:100-130` (`fields`), `internal/contract/load.go` (`choiceJSON` stays)
- Test: `internal/contract/contract_test.go`

**Interfaces:**
- Produces: `TypeRef` gains `Min, Max *int64`. The object form `{"type": "<word>", "optional"?: bool, "min"?: n, "max"?: n}`, read strictly (unknown keys refused).

- [ ] **Step 1: Write the failing tests** in `contract_test.go`:
  - `TestFieldObjectFormReadsLimits`: `"title": {"type": "text", "max": 120}` → `TypeRef{Kind: Text, Max: ptr(120)}`; `"notes": {"type": "text", "max": 2000, "optional": true}` → optional with max; `"assigneeIds": {"type": "id[]", "min": 1, "max": 50}` → list with both.
  - `TestLimitsRefusedWhereTheyDontApply`: `{"type": "date", "max": 3}` → a problem containing `field day` and `min and max apply to text, integer, number and lists`; `{"type": "text", "min": 2}` → `text's min needs a max`; `{"type": "text", "max": 0}` and `{"type": "integer", "min": 5, "max": 4}` → `min must not be more than max` / `max must be at least 1` for text; `{"type": "text?", "optional": true}` → `write optional once: "text" with "optional": true, or "text?"`; an unknown key `{"type": "text", "maxLength": 3}` → the strict reader's unknown-field problem.
  - `TestLimitsOnQueryArgsAndTypesRefused`: a limit on a query arg or a `types` field → `limits apply to a command's input`.
- [ ] **Step 2: Run** `go test ./internal/contract/ -run 'Limits|ObjectForm'`. Expected: FAIL.
- [ ] **Step 3: Implement** in `fields`: an object with `"choice"` keeps today's path; an object with `"type"` reads `{Type string; Optional bool; Min, Max *int64}`, runs `typeRef` on `Type`, applies `Optional`, sets the limits and checks them. `fields` takes a flag saying whether limits are allowed (true only for command input).
- [ ] **Step 4: Run** `go test ./internal/contract/`. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "Contract: a field's limits"`

### Task 3: Generated Go checks the limits; Roux The Day's input loses its copies

**Files:**
- Modify: `internal/contract/golang.go` (`inputField`), golden/test files in `internal/contract/`
- Modify: `examples/roux-the-day/internal/items/items.contract.json`, `input.go`, `contract.gen.go` (regenerated), `cqrs_test.go`, `migrations/001_items.sql` (comment only)

**Interfaces:**
- Consumes: `problem.TextLength`, `problem.Range` (Task 1); `TypeRef.Min/Max` (Task 2).
- Produces: a generated `Validate` that trims required and optional text, turns optional blank text into nil, and appends `problem.Violation{Field, Message}` for each limit broken, all before the builder's `Validate`.

- [ ] **Step 1: Write the failing generator test** `TestGeneratedValidateChecksLimits` (in the existing golang test file, using a fixture contract with `title` text max 5, `notes` text? max 5, `ids` id[] min 1 max 2, `count` integer min 1): build the generated package (as the existing compile tests do) and assert, via its `Validate` on wire values: `" abcdef "` → `title: Must be between 1 and 5 characters`; `"  "` notes → `Notes == nil`, no violation; `" ab "` → clean `Title == "ab"`; `[]` ids → `Must not be empty`; three ids → `Must be at most 2`; count 0 → `Must be at least 1`; all four bad at once → four violations in input order.
- [ ] **Step 2: Run** `go test ./internal/contract/`. Expected: FAIL (no limit checks).
- [ ] **Step 3: Implement** in `inputField`: text → `strings.TrimSpace`, required blank → `MustNotBeBlank`, optional blank → nil, then `TextLength(t, least, most)` when `Max` is set; integer/number → `Range`; list → empty with `Min` → `MustNotBeEmpty`, else `Range(int64(len), Min, Max)`.
- [ ] **Step 4: Run** `go test ./internal/contract/`. Expected: PASS.
- [ ] **Step 5: Change Roux The Day's contract**: `addItem.title` and `updateItem.title` → `{"type": "text", "max": 120}`; `updateItem.notes` → `{"type": "text", "max": 2000, "optional": true}`; `updateItem.assigneeIds` → `{"type": "id[]", "min": 1, "max": 50}`. Run `make generate` in `examples/roux-the-day`.
- [ ] **Step 6: Reduce `input.go`**: remove `MaxTitle`, `MaxNotes`, `MaxAssignees`, `title()`, the notes and count checks; `UpdateItem.Validate` keeps only de-duplicating `AssigneeIDs`; `AddItem.Validate` returns its input. Add a comment to the migration's length checks naming `items.contract.json` as where the numbers come from.
- [ ] **Step 7: Run** `go test ./...` in `examples/roux-the-day`. Expected: the existing limit tests in `cqrs_test.go` pass unchanged except the assignee-count message, which becomes `Must be at most 50` (update that assertion; it was `Must be between 1 and 50 characters`, the bug this fixes).
- [ ] **Step 8: Commit** `git commit -m "Generated Go checks the contract's limits; Roux The Day's input keeps only its business rules"`

### Task 4: roux-web's rules speak the server's words

**Files:**
- Modify: `web/roux-web/src/form/rules.ts`, `web/roux-web/src/form/index.ts`
- Test: `web/roux-web/src/form/rules.contract.test.ts`, `rules.test.ts`

**Interfaces:**
- Produces (exported from `@jwcarman/roux-web/form`):
  - `text().min(n).max(m)`: `min` added; length counted in code points; message `Must be between {least} and {max} characters`, least = min ?? (required ? 1 : 0).
  - `list<T>(item: z.ZodType<T>)`: `ListRule<T>` with `.min(n)` and `.max(n)`; registered in `fieldRules` with `required: min >= 1`.
  - `boolean()`: required boolean (`Must not be blank` when missing), `.optional()`.
  - `moment()`: ISO 8601 date-time with offset, `Invalid value` when malformed, `Must not be blank` when missing, `.optional()`.
- Consumes: `contracts/limits.json` (Task 1).

- [ ] **Step 1: Write the failing tests**: in `rules.contract.test.ts`, `describe("rules match the limits fixture")` reading `contracts/limits.json` and parsing each case with `text()`/`text().optional()` + limits, `integer()` + `.min/.max`, `list(id())` + limits, asserting the first issue's message equals `message` (or success when null), and for the optional blank case `data === null`. In `rules.test.ts`: `boolean()` missing → `Must not be blank`; `moment()` `"2026-11-30T09:00:00Z"` ok, `"tomorrow"` → `Invalid value`; `fieldRules.get(list(id()).min(1))` → `{ required: true }`.
- [ ] **Step 2: Run** `npm test -w @jwcarman/roux-web -- rules`. Expected: FAIL (`list` not exported; the required max message says 0).
- [ ] **Step 3: Implement** the rules; the code-point count is a `refine` on `[...value].length`, not Zod's `.max`.
- [ ] **Step 4: Run** the same. Expected: PASS. Then `npm run mutate -w @jwcarman/roux-web` scoped with `--mutate src/form/rules.ts` (incremental). Expected: 100%.
- [ ] **Step 5: Commit** `git commit -m "Form rules: list, boolean, moment, text min; the limits fixture"`

### Task 5: The TypeScript generator writes `commandSchemas`

**Files:**
- Modify: `internal/contract/typescript.go`, `internal/contract/typescript_test.go`
- Modify: `web/roux-web/src/surface/bind.ts` (`ContractEvents` type)
- Regenerate: `examples/roux-the-day/frontend/src/contract.gen.ts`, `template/frontend/src/contract.gen.ts`

**Interfaces:**
- Consumes: the rules of Task 4; `TypeRef.Min/Max`.
- Produces, in `contract.gen.ts`:
  ```ts
  import { z } from "zod";
  import { date, id, list, text, time, integer } from "@jwcarman/roux-web/form"; // only those used
  export const commandSchemas = { updateItem: z.object({ ... }), ... } as const;
  export const contract = { queries: {...}, commands: { updateItem: { emits: [...], input: commandSchemas.updateItem }, ... } } as const;
  ```
  Mapping: text → `text()`, id → `id()`, date → `date()`, time → `time()`, moment → `moment()`, integer → `integer()`, number → `number()`, boolean → `boolean()`, choice → `oneOf([...])`; `?` → `.optional()`; list → `list(<item>)`; limits → `.min(n)` / `.max(n)`. With no commands, neither import is written.
- `ContractEvents.commands` becomes `Record<string, { emits: readonly string[]; input: z.ZodType }>`.

- [ ] **Step 1: Write the failing test** `TestTypeScriptWritesCommandSchemas` (golden string for a fixture with the RTD `updateItem` input including limits, an optional choice and a moment) and `TestTypeScriptWithoutCommandsImportsNothing`.
- [ ] **Step 2: Run** `go test ./internal/contract/ -run TypeScript`. Expected: FAIL.
- [ ] **Step 3: Implement** the generator; update `ContractEvents`; regenerate both apps (`make generate`).
- [ ] **Step 4: Run** `go test ./internal/contract/`, `npm run typecheck -w @jwcarman/roux-web`, and in each app front end `npm run lint && npm run build`. Expected: PASS. Also add a roux-web type test (`bind.test-d.ts`) asserting `z.output<typeof commandSchemas.updateItem>` is assignable to the generated `UpdateItem`.
- [ ] **Step 5: Commit** `git commit -m "Contract: commandSchemas, the browser's copy of each command's rules"`

### Task 6: The catalog drops field rules; `<Surface>` checks Forms

**Files:**
- Modify: `web/roux-web/src/a2ui/primitives.ts` (InputField, SelectField; Form description), `web/roux-web/src/a2ui/index.ts` (`CATALOG_VERSION = "0.5.0"`), `web/roux-web/src/a2ui/surfaceTypes.ts` if it emits `@checks`
- Create: `web/roux-web/src/surface/forms.ts`, `forms.test.ts`
- Modify: `web/roux-web/src/surface/Surface.tsx` (call `checkForms` beside `checkPaging`), `bind.ts` (remove `errors`; `CommandWiring` gains `schema: z.ZodObject`)

**Interfaces:**
- Produces, in `surface/forms.ts`:
  - `type FormPlan = { formId: string; event: string; fields: Map<string, { componentId: string; input: string }> }` (path → field)
  - `function formsOf(surface: SurfaceJson): FormPlan[]`: each Form, its one solid Button's event name and the `@path` context entries of that event, and every InputField/SelectField inside it with its `value` path.
  - `function checkForms(surface: SurfaceJson, wiring: Wiring): void`: throws `Error` with these messages (exact):
    - a removed prop: `InputField "<id>": "required" is gone: a field's rules come from its command's input in the contract`. Same for `@checks`, `serverError`, and for SelectField.
    - `Form "<id>": its submit "<event>" is not bound to a command; bind it with command(...)`
    - `<kind> "<id>": no submit of its Form sends <path>; add it to the submit's context, or move the field out of the Form`
    - `<kind> "<id>" and <kind> "<id2>" are both bound to <path>; a path is one field's`
    - `Form "<id>": its submit sends "<key>", which <command> does not take`
    - `Form "<id>": <command> needs "<key>"; add it to the submit's context`: a required key of the schema that is neither in the submit's context nor in the keys `build` returns when called with the context's keys set to `null` (so a `build` that adds an input, such as an id, satisfies it).
- Consumes: `contract.commands.<name>.input` (Task 5).

- [ ] **Step 1: Write the failing tests** in `forms.test.ts`, one per message above, plus `formsOf` on `testdata/items.surface.json` returning the add form with `title`, `day`, `at` mapped to `/draft/title`, `/draft/day`, `/draft/at`. In `bind.test-d.ts`: `command("addItem", (i) => i, { errors: d.errors })` is a type error.
- [ ] **Step 2: Run** `npm test -w @jwcarman/roux-web -- forms`. Expected: FAIL.
- [ ] **Step 3: Implement** `forms.ts`; remove the props from `primitives.ts` and the `errors` option from `bind.ts`; wire `checkForms` into `Surface`; set `schema` on `CommandWiring` from the contract; bump `CATALOG_VERSION`. Update `testdata/items.surface.json` to drop the removed props.
- [ ] **Step 4: Run** `npm test -w @jwcarman/roux-web` and `npm run typecheck -w @jwcarman/roux-web`. Expected: PASS (fix existing tests that used the removed props by removing those props).
- [ ] **Step 5: Commit** `git commit -m "Surfaces: fields carry no rules of their own; Forms are checked against their command"`

### Task 7: Fields take their input's rule; the runtime places server errors

**Files:**
- Modify: `web/roux-web/src/surface/components/form.tsx` (BridgeField, FieldSync, InputField, SelectField), `web/roux-web/src/surface/Surface.tsx` (`run`)
- Create: `web/roux-web/src/surface/formRules.tsx` (context)
- Test: `web/roux-web/src/surface/components/form.test.tsx`, `web/roux-web/src/surface/Surface.test.tsx`

**Interfaces:**
- Consumes: `formsOf`, `FormPlan` (Task 6); `CommandWiring.schema`; `fieldRules` (Task 4).
- Produces: `FormRulesContext` holding, per field path, `{ rule: z.ZodType; required: boolean; maxLength?: number }` and the current server error; `Surface.run` writes violations into it instead of an `errors` path.

- [ ] **Step 1: Write the failing tests** (rendering `testdata/items.surface.json` with a fake server, as `Surface.test.tsx` does):
  - `"a field takes its input's rule"`: blur Title empty → `Must not be blank` under Title; the Title label shows the required asterisk; 121 characters → `Must be between 1 and 120 characters`; Day input has `type="date"`.
  - `"the submit is refused while a field breaks its rule"`: no POST sent.
  - `"a server violation shows under its field"`: server answers 422 `{errors: [{field: "title", message: "Must not be blank"}]}` → shown under Title, no toast.
  - `"a violation no field feeds is the failure toast"`: `{field: "version", ...}` → toast `Could not save`, Title clean.
  - `"an edit clears the field's server error, and the next submit replaces them"`.
  - `"optional blank text is sent as null"`: Time left blank → POST body `at: null`.
- [ ] **Step 2: Run** `npm test -w @jwcarman/roux-web -- surface`. Expected: FAIL.
- [ ] **Step 3: Implement**: `Surface` builds the rules map from `formsOf` + each submit's `schema.shape[input]`, provides it by context; `BridgeField`'s `onBlur` validator returns the first issue of `rule.safeParse(value)`; `InputField`/`SelectField` read `required`, `maxLength` and, for date/time inputs, `type`, from the map; `run` maps `error.problem.errors[].field` → path via the submit's plan, sets the map's errors (clearing the previous), toasts the unplaced ones; a field's change clears its own error. The value sent is the schema's parse output (trimmed text, null for optional blank).
- [ ] **Step 4: Run** `npm test -w @jwcarman/roux-web`, then the full web gate (`format:check`, `lint`, `typecheck`, `coverage`, `build`, `mutate` scoped to the changed files). Expected: PASS, mutation 100%.
- [ ] **Step 5: Commit** `git commit -m "Surface forms: each field takes its command input's rule, and the server's errors land under it"`

### Task 8: Roux The Day and the template on the new forms

**Files:**
- Modify: `examples/roux-the-day/frontend/src/items/items.surface.json`, `items.binding.ts`, `items.binding.test.tsx`, `items.ts`, `ItemFields.tsx`, `ItemPage.tsx` and its tests, `items.surface.gen.ts` (regenerated: `npm run surfaces`)
- Modify: template front end only where the generator or catalog change touches it (regenerated files, any surface)

**Interfaces:**
- Consumes: `commandSchemas` (Task 5); the runtime of Task 7.

- [ ] **Step 1: Update the tests first**: `items.binding.test.tsx` loses `errors` expectations; a new test `"the add form's Title refuses 121 characters"` (`Must be between 1 and 120 characters`); the Item page tests drop "All day" (per the roadmap's call: a blank Time is all day) and assert a blank Time saves `at: null`.
- [ ] **Step 2: Run** `npm test` in `examples/roux-the-day/frontend`. Expected: FAIL.
- [ ] **Step 3: Implement**: remove `required`, `@checks`, `serverError` from `items.surface.json`; remove `errors` and the `errors` local from `items.binding.ts`; `items.ts`'s `itemSchema` becomes `commandSchemas.updateItem.omit({ id: true, version: true })`, with `MAX_*` constants gone; `ItemFields.tsx` drops the All day checkbox and shows Time always.
- [ ] **Step 4: Run** the app gates (`format:check`, `lint`, `coverage`, `build`) for Roux The Day and the template, `make check` at the root, and Roux The Day's e2e (`make e2e` with services up). Expected: PASS; fix e2e steps that ticked All day.
- [ ] **Step 5: Commit** `git commit -m "Roux The Day: forms take their rules from the contract"`

### Task 9: Guides, skill and upgrading

**Files:**
- Modify: `docs/guides/cqrs.md` (the object field form, limits, the generated checks, `problem.TextLength`, `problem.Range`), `docs/guides/forms.md` (`commandSchemas`, `list`, `boolean`, `moment`, `text().min`), `docs/guides/surfaces.md` and `docs/guides/a2ui-catalog.md` (fields' rules come from the command; removed props; Form checks; `CATALOG_VERSION` 0.5.0), `docs/guides/features.md`, `docs/guides/testing.md` where they show the removed props, `docs/guides/upgrading.md` (each removed prop and option, and its replacement)
- Modify: `plugins/roux/skills/roux/SKILL.md`, `references/cqrs.md`, `forms.md`, `surfaces.md`, `a2ui-catalog.md`, `feature.md`, `tests.md`, `upgrading.md`

- [ ] **Step 1: Run** `node plugins/roux/scripts/check-guides.mjs`. Expected: FAIL naming the undocumented new exports (`TextLength`, `Range`, `list`, `boolean`, `moment`, `commandSchemas`).
- [ ] **Step 2: Write** the guide and skill changes; the recipe's example contract shows a `max`.
- [ ] **Step 3: Run** `node plugins/roux/scripts/check-guides.mjs` and `bash plugins/roux/scripts/check-recipe.sh`. Expected: PASS.
- [ ] **Step 4: Commit** `git commit -m "Docs: rules come from the contract"`

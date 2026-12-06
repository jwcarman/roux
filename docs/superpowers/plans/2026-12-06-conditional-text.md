# Conditional text Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A list's `emptyText` can be an `if`/`then` rule list whose `then`s are text, a path or a formatString, checked when the surface is typed, written by the scaffolder for searchable lists, and used by Roux The Day and Plumbing.

**Architecture:** roux's catalog type language gets `conditional(of)`. Its JSON schema is `of`'s literal, or a list of `{if: DynamicBoolean, then: <of, bound>}` rules. With that schema, web_core resolves each rule, and a2ui-surface-schema types its paths: the 2026-12-06 spike proved both.
- **Components:** DataTable, CardList and Calendar pick the winning text with a2ui-chakra's `resolveChoice`.
- **Checks:** `surfaceTypes` (the generator every app build runs) enforces the rule-list form.
- **Scaffolding:** the Go scaffolder writes a rule list for a list with a search field.

**Tech Stack:** TypeScript (roux-web, zod3 for web_core schemas, vitest), Go (internal/scaffold), Playwright e2e.

**Spec:** `docs/superpowers/specs/2026-12-06-conditional-text-design.md`

## Global Constraints

- **The rule shape is a2ui-chakra's:** `[{"if": <DynamicBoolean>, "then": <text>}, ..., {"then": <text>}]`. The keys are exactly `if` and `then`.
- **The otherwise is required.** For a text rule list, the last rule is `{"then"}` alone, and only the last rule may lack `if`.
- **A text `then` is a string, an `{"@path"}`, or a call whose function returns `string`** (formatString).
- **An `if` is never bare text.** "Has text" is `{"@call": "required", "args": {"value": {"@path": ...}}}`.
- **No comparison functions; no `choose` function.**
- **Errors say what to do**, naming the component id, the prop and the rule number (1-based).
- **Code rules:**
  - never suppress a warning;
  - no star imports;
  - no license headers;
  - comments state contract and why;
  - tests are deterministic.
- **Docs:** guides (`docs/guides/`) and the skill (`plugins/roux/skills/roux/`) change together, and every exported name is documented (`check-guides.mjs`).
- **Git:** push to `main`, no PRs. Commit trailer: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Rulings made while planning (deviations from the spec, for James to see)

- **The functions are already in the catalog document.** The spec says to put formatString and and/or/not in roux's catalog document. They're already there: a2ui-chakra writes every basic-catalog function into it, and the renderer runs them all.
  - Nothing to add.
  - The spec's "leave pluralize, the formatters and openUrl out" is met in the guides and skill: they name only formatString, and, or, not and required. The document still carries all of them, because stripping them would make the document disagree with the renderer.
  - Cost if wrong: an agent reading the raw document may use `pluralize`. It still renders correctly.
- **The rule check lives in the TypeScript generator, not Go.**
  - `surfaceTypes` runs on every surface in every app build. Go's scaffold only reads kept surfaces, and `roux check surface` doesn't exist yet.
  - Go's part is writing the rule list.
  - Cost if wrong: a bad rule list is caught at `npm run` generation, not at `roux new surface`.
- **Roux The Day's "show everything" chips become `""`.** "A filter is on" must be sayable as `required(arg)`.
  - `when: "all"` and `assignee: "anyone"` become the empty option, as `status` already is. The contract choices drop `all` and `anyone`, and an absent arg is "any".
  - Cost if wrong: RTD contract churn, and the flagship edits its contract in place.

## Review Focus

- **A tone rule list must keep working without an otherwise.** Plumbing's dashboard has `[{"if": ..., "then": "error"}]`. The required-otherwise rule applies to text rule lists only (Task 3 test `aToneRuleListNeedsNoOtherwise`).
- **A plain-string `emptyText` must render and type exactly as before**, in every app (Task 2 test `aPlainEmptyTextShowsAsBefore`; Task 5 regenerates every app's `*.surface.gen.ts` with no diff for untouched surfaces).
- **The winning `then` must follow the data** when a search is typed and cleared, without a remount (Task 2 test `theEmptyTextFollowsTheSearch`).
- **Rows present means no empty text at all.** A rule list must not leak its text beside rows (Task 2 test `rowsHideTheEmptyText`).
- **Bad keys must get the right form named**: `when` or `else` in a rule, and an otherwise first (Task 3 tests).

---

### Task 1: `conditional(of)` in roux's catalog type language, on the three `emptyText` props

**Files:**
- Modify: `web/roux-web/src/a2ui/types.ts` (TypeShape union, `ValueOf`)
- Modify: `web/roux-web/src/a2ui/builder.ts` (new `conditional`; the type walker near line 225)
- Modify: `web/roux-web/src/a2ui/translate.ts` (`literalSchema`, `boundSchema`)
- Modify: `web/roux-web/src/a2ui/annotations.ts` (switches over `type.kind`, if they don't compile)
- Modify: `web/roux-web/src/a2ui/primitives.ts:100,155,246` (`emptyText` of DataTable, CardList, Calendar)
- Modify: `web/roux-web/src/a2ui/index.ts` (export `conditional`)
- Test: `web/roux-web/src/a2ui/translate.test.ts`, snapshot `web/roux-web/src/a2ui/testdata/catalog.json`

**Interfaces:**
- Produces:
  - `conditional<V>(of: Type<V>): Type<V | Rule<V>[]> & { kind: "conditional"; of: Type<V> }`, exported from `a2ui/builder.ts` and `a2ui/index.ts`;
  - `TypeShape` gains `{ readonly kind: "conditional"; readonly of: Type }`;
  - the three `emptyText` props are `optional(literal(conditional(text)))`.
- The literal JSON schema of `conditional(of)`, built with zod3 as translate.ts does:
  ```ts
  z.union([literalSchema(of), z.array(z.object({ if: CommonSchemas.DynamicBoolean.optional(), then: boundSchema(of) }).strict()).min(1)])
  ```

- [ ] **Step 1: Write the failing tests** in `translate.test.ts`, a new `describe("conditional props", ...)`, using the file's `apis`/`OPTS` helpers on `component("C").prop("p", literal(conditional(text)))`:
  - `it("takes the plain value")`: `schema.parse({ p: "No customers yet" })` succeeds.
  - `it("takes a rule list whose then is text, a path or a call")`: parses `[{ if: { "@path": "/a" }, then: "x" }, { then: { "@path": "/m" } }, { then: { "@call": "formatString", args: { value: "${/q}" } } }]`.
  - `it("refuses a rule with another key")`: `[{ when: true, then: "x" }]` fails.
  - `it("refuses an empty rule list")`: `[]` fails.
- [ ] **Step 2: Run** `cd web/roux-web && npx vitest run src/a2ui/translate.test.ts`. Expected: FAIL, `conditional` is not exported.
- [ ] **Step 3: Implement**
  - `conditional` in builder.ts; the `"conditional"` TypeShape; `literalSchema` and `boundSchema` cases (`boundSchema` of a conditional is its literal schema; a conditional is only ever `literal`).
  - Every switch over `type.kind` the compiler flags: the builder's param walker recurses into `of`; annotations treat it as its `of`.
  - The three `emptyText` props.
  - The export.
- [ ] **Step 4: Run** the tests, then `npx vitest run src/a2ui -u` to refresh `testdata/catalog.json`.
  - Read the diff: only the three `emptyText` schemas change, to `anyOf [string, array of {if, then}]`.
  - Then `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `a2ui: conditional(of), and emptyText takes a rule list`.

### Task 2: DataTable, CardList and Calendar show the winning text

**Files:**
- Modify: `web/roux-web/src/surface/components/data.tsx` (DataTable and CardList `emptyText` use, lines ~182–275)
- Modify: `web/roux-web/src/surface/components/calendar.tsx:62`
- Modify: `web/roux-web/src/surface/components/component.tsx` (one shared reader)
- Test: `web/roux-web/src/surface/components/data.test.tsx`, `calendar.test.tsx`

**Interfaces:**
- Consumes: Task 1's `emptyText` props.
- Produces: `chosenText(value: unknown): string | undefined` in `component.tsx`. It is `resolveChoice` from `@jwcarman/a2ui-chakra`, kept only when the result is a string. Every component reads `emptyText` through it, so the rule cannot drift between them.

- [ ] **Step 1: Write the failing screen tests** in data.test.tsx with the file's `startSurface` helper, on a DataTable whose rows are an empty page and `itemsArgs.search` is in the data:
  - `aPlainEmptyTextShowsAsBefore`: `emptyText: "No items yet"` shows "No items yet".
  - `theEmptyTextFollowsTheSearch`:
    - `emptyText: [{ if: { "@call": "required", args: { value: { "@path": "/itemsArgs/search" } } }, then: { "@call": "formatString", args: { value: 'No items match "${/itemsArgs/search}"' } } }, { then: "No items yet" }]`;
    - with search `"bob"` it shows `No items match "bob"`;
    - after the data model's `/itemsArgs/search` is set to `""`, it shows `No items yet`.
  - `rowsHideTheEmptyText`: with one row, neither text shows.
  - Calendar test: a rule list `emptyText` shows its otherwise on an empty range.
  - CardList: one test like the first.
- [ ] **Step 2: Run** `npx vitest run src/surface/components`. Expected: the rule-list tests FAIL (they render the array or nothing).
- [ ] **Step 3: Implement** `chosenText`, and use it wherever `emptyText` is read for the empty state. Leave a column's or a DataList item's `emptyText` alone: they're plain text.
- [ ] **Step 4: Run** the same tests, then `npx vitest run`. Expected: PASS.
- [ ] **Step 5: Commit** `DataTable, CardList and Calendar show emptyText's winning rule`.

### Task 3: `surfaceTypes` refuses a malformed rule list, naming the fix

**Files:**
- Modify: `web/roux-web/src/a2ui/surfaceTypes.ts` (new `checkRules`, called beside `checkRequired`; `refuse` adds a hint)
- Test: `web/roux-web/src/a2ui/surfaceTypes.test.ts`, run against `rouxCatalog.document` (the real catalog, since the fixture `DRAWN` lacks the new type)

**Interfaces:**
- Consumes: Task 1's catalog document.
- Produces: `checkRules(surface: SurfaceJson, catalog: CatalogDocument): void`.
  - **Which props are rule lists:** a prop is one when its catalog schema has an `anyOf` option whose `items.properties` has both `if` and `then`.
  - **Which are text rule lists:** those whose `then` schema includes `{"type": "string"}`. Only these need the otherwise and have their `then`s checked.

- [ ] **Step 1: Write the failing tests.** Each builds a surface with one DataTable (or a Stat for the tone case) and expects `surfaceTypes` to throw exactly:
  - `aRuleWithAnotherKeyIsRefused`: `[{ when: {...}, then: "x" }, { then: "y" }]` →
    `table's emptyText rule 1 has "when": a rule is {"if", "then"}, and the last is {"then"} alone.`
  - `anEarlyOtherwiseIsRefused`: `[{ then: "x" }, { if: {...}, then: "y" }]` →
    `table's emptyText rule 1 has no "if", so the rules after it never apply: only the last rule is {"then"} alone.`
  - `aTextRuleListNeedsAnOtherwise`: `[{ if: {...}, then: "x" }]` →
    `table's emptyText needs a last rule with only a "then": the text shown when no "if" matches.`
  - `aThenThatIsNotTextIsRefused`: `[{ then: 5 }]` and `[{ then: { "@call": "required", args: {...} } }]` →
    `table's emptyText rule 1's then is not text: write text, a path to text, or a formatString call.`
  - `aToneRuleListNeedsNoOtherwise`: a Stat with `tone: [{ if: { "@path": "/c/any" }, then: "error" }]` types without error.
  - `aTextPathAsAnIfNamesRequired`: `if: { "@path": "/itemsArgs/search" }`, where search is also a TextField's value. The thrown message contains a2ui-surface-schema's `conflictingTypes` line and, after it:
    `An "if" is true or false, and text never is: for "has text", write {"@call": "required", "args": {"value": {"@path": "/itemsArgs/search"}}}.`
  - `aGoodRuleListTypesItsPaths`: the Task 2 search rule list types `itemsArgs.search: string`, and a `{ then: { "@path": "/msg" } }` rule types `msg: string`.
- [ ] **Step 2: Run** `npx vitest run src/a2ui/surfaceTypes.test.ts`. Expected: the refusal tests FAIL (nothing throws). The tone and good-list tests may already pass.
- [ ] **Step 3: Implement** `checkRules`, plus the hint in `refuse`. The hint is added for a `conflictingTypes` problem whose `path` is bare-bound as an `if` anywhere in the surface's rule lists. To tell a text-returning call from another, read the call's function from `catalog.functions[name].returnType`.
- [ ] **Step 4: Run** the file, then `npx vitest run`. Expected: PASS.
- [ ] **Step 5: Commit** `surfaceTypes refuses a malformed rule list, naming the fix`.

### Task 4: `roux new surface` writes the rule list for a searchable list

**Files:**
- Modify: `internal/scaffold/list.go:184-192`
- Update: `internal/scaffold/testdata/golden/list/labels.surface.json` (`go test ./internal/scaffold -run TestListOfLabels -update`)
- Test: `internal/scaffold/list_test.go`

**Interfaces:**
- Produces: for a list page whose query has `Search`, `emptyText` is
  ```json
  [{"if": {"@call": "required", "args": {"value": {"@path": "/<args>/search"}}},
    "then": {"@call": "formatString", "args": {"value": "No <words> match \"${/<args>/search}\""}}},
   {"then": "No <words> yet"}]
  ```
  Without `Search`, it stays `"No <words> yet"`. `<words>` is today's `strings.ToLower(wordsOf(name))`, and `<args>` is `l.args()`.

- [ ] **Step 1: Write the failing test** `TestAListWithSearchSaysWhenNothingMatches`: scaffold the labels list (it has search), unmarshal `labels.surface.json`, find the `table` component, and assert its `emptyText` equals the JSON above with `labels` / `labelsArgs`. Add a case on a query without search (`TestListLeavesOutAnOptionalFilter`'s fixture or a contract without `search`) asserting the plain string.
- [ ] **Step 2: Run** `go test ./internal/scaffold -run TestAListWithSearch`. Expected: FAIL (a string).
- [ ] **Step 3: Implement** in list.go, using the file's `obj`/`kv`/`at` helpers.
- [ ] **Step 4: Run** `go test ./internal/scaffold -run TestListOfLabels -update`, read the golden diff (only `emptyText`), then `make check`. Expected: PASS.
- [ ] **Step 5: Run** `bash plugins/roux/scripts/check-recipe.sh` (never while a mutation run is going). Expected: PASS. The recipe builds a scaffolded list, so the generator types the new rule list.
- [ ] **Step 6: Commit** `roux new surface: a searchable list says when nothing matches`.

### Task 5: Roux The Day and Plumbing say when nothing matches

**Files:**
- Roux The Day:
  - `examples/roux-the-day/internal/items/items.contract.json` (`when` drops `all`; `assignee` drops `anyone`);
  - `examples/roux-the-day/internal/items/service.go` (`Anytime` becomes `""`), and the regenerated `contract.gen.go`, plus every Go use and test that names `all` or `anyone`;
  - `examples/roux-the-day/frontend/src/items/items.surface.json` (chip values `""`; `emptyText` rule list), `items.binding.ts`, `items.binding.test.tsx`;
  - `week.surface.json`, `week.binding.ts` (`url("whose", "")`), `routes/_signedIn/-week.test.tsx`;
  - `examples/roux-the-day/e2e/tests/items.spec.ts:113,118`.
- Plumbing: `examples/plumbing/frontend/src/{customers/customers,estimates/estimates,invoices/invoices,pricebook/priceBook}.surface.json`. Only the search-filtered `table`s; leave invoices' `ready` table plain.
- Regenerate: each app's `*.surface.gen.ts`.

**Interfaces:**
- Consumes: Tasks 1–3.
- The `if` is `required` of the search arg alone, or `{"@call": "or", "args": {"values": [...]}}` of `required` of the search arg and of each filter arg whose "show everything" option is `""`.
- The texts:
  - RTD: `No items match these filters` / `No items yet`;
  - Plumbing: `No <things> match "${/<args>/search}"` (or "these filters" where a status chip is also in the `or`), with each surface's existing otherwise kept word for word.

- [ ] **Step 1: Change RTD's e2e expectation first.** Lines 113 and 118 expect `No items match these filters` (a filter is on there). Run `cd examples/roux-the-day && make e2e` or the app's e2e command. Expected: FAIL.
- [ ] **Step 2: Make the RTD contract, service, bindings, surfaces and tests change**, then regenerate (`go generate ./...` or the app's `make` target, and the front end's surface types).
  - Run `make check` and the front end's `format:check`, `lint`, `coverage`, `build`.
  - Expected: PASS.
- [ ] **Step 3: Run RTD's e2e.** Expected: PASS (18 tests).
- [ ] **Step 4: Plumbing's four surfaces.** Regenerate, then run the front-end gates and `make e2e`. Expected: PASS (13 tests).
- [ ] **Step 5: Commit** `Roux The Day and Plumbing say when nothing matches a search or filter`. RTD's contract is edited in place, with no migration patches.

### Task 6: Guides, skill and changelog

**Files:**
- `docs/guides/surfaces.md:191-196` (the tone rule-list paragraph)
- `docs/guides/a2ui-catalog.md`: the DataTable, CardList and Calendar `emptyText` lines; the type table near line 333 (`conditional`); the `.prop("emptyText", ...)` example at line 291.
- `plugins/roux/skills/roux/references/surfaces.md` (Rules, Pitfalls)
- `plugins/roux/skills/roux/references/a2ui-catalog.md`
- `plugins/roux/skills/roux/references/components.md:53`
- `CHANGELOG.md` `[Unreleased]` → `### Added`

**What each must say (guide in full prose, skill as rules):**
- **The rule list:** `emptyText` takes a rule list as `tone` does: the first true `if` wins, and the last rule is `{"then"}` alone, required for text.
- **The `then`s:** a `then` is text, a path to text or `formatString`. The search example from Task 4 is quoted.
- **The `if`s:** an `if` is a yes-or-no path, `required(...)` for "has text", or `and`/`or`/`not` of those. Text alone is never true.
- **"Show everything" is `""`:** a filter's "show everything" option has value `""`, so `required` says the filter is on.
- **The functions to use:** formatString, and, or, not and required. Columns' `format` does number, money and date formatting, not the format functions.
- **The new name:** the type table names `conditional(of)`. `check-guides` requires it.

- [ ] **Step 1: Write the docs and the CHANGELOG entry.**
- [ ] **Step 2: Run** `node plugins/roux/scripts/check-guides.mjs` and `make docs`. Expected: ok, and a strict build with no warnings.
- [ ] **Step 3: Commit** `Guides and skill: emptyText rule lists`.

### Task 7: Gates and push

- [ ] **Step 1:** `make check`.
- [ ] **Step 2:** In `web/roux-web`: `format:check`, `lint`, `typecheck`, `coverage`, `build`, `mutate`.
  - Mutation is incremental: every surviving mutant in the changed files is killed with a test, or the run is reported.
- [ ] **Step 3:** The template's front end: `format:check`, `lint`, `coverage`, `build`. Regenerate its surfaces if Task 1 changed them; untouched surfaces must show no diff.
- [ ] **Step 4:** `bash plugins/roux/scripts/check-recipe.sh`.
- [ ] **Step 5:** `git push origin main`, then watch CI and Sonar (0 open issues, gate OK).

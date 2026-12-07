# roux check: surfaces at design time — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `go tool roux check [--json]` checks every surface against the catalog and the contracts, from a
`data` block in each surface, with no binding, handler, build or database.

**Architecture:** Go owns the contracts: `roux generate` also writes `frontend/src/contract.gen.json`, the
JSON Schema of every query's answer and args and every command's input. TypeScript owns the catalog and the
comparison: `roux-surface-types` reads `contract.gen.json`, checks each surface's `data` block, types every
contract-backed key from the contract, and with `--json` prints its findings. `roux check` runs that bin in
`frontend/` and folds its findings into its report. `bind` takes one generated `<Id>Surface` type whose
`sources` make a binding that disagrees with its surface fail to compile.

**Tech Stack:** Go (cmd/roux, internal/contract, internal/appfile, internal/scaffold); TypeScript (roux-web
`src/a2ui`, `src/surface/bind.ts`), Vitest, Stryker.

**Spec:** `docs/superpowers/specs/2026-12-06-roux-check-surfaces-design.md`

## Global Constraints

- Every path a component binds starts with a key of the surface's `data`; `data` is required, no transition.
- `data` kinds (rulings below fix the names): `{"query": "<name>"}` (a query or a lookup, as `bind`'s
  `query()` is), `{"argsOf": "<key>"}`, `{"sends": "<command>"}`, `{"draft": "<key>"}`, `{"local": true}`,
  `{"url": "<name>"}`.
- Refusals name the fix, e.g. *customers's count binds /customersNote, which data does not name: add it to
  "data" ({"query": ...}, {"argsOf": ...} or {"sends": ...}), or bind a path it names.*
- `roux check --json`: `"version": 2`; every finding has `file`, `component` and `prop` when known, and
  `message`; exit `1` on any finding. app.json fields of the report unchanged otherwise.
- roux-web missing in `frontend/`: every other finding still reported, plus one naming `npm ci` in
  `frontend`; exit `1`. Never skipped silently.
- One copy of each rule: contract shapes only in Go, catalog and path rules only in TypeScript.
- No suppressed warnings, no star imports, no license headers; deterministic tests.
- Coverage 100% and mutation 100% in roux-web; Go gates `make check`.
- Guides and skill change together; every exported name documented (`check-guides.mjs`).
- Work on `main`, push to `main`. Commit trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Rulings made while planning

- `lookup` folds into `query`: `bind` fills both with `query()`, and `contract.gen.json` says which it is.
- `draft` is a kind: `bind` has `draft(record)` (a copy of a lookup's record for an edit form); `{"draft":
  "<key>"}` names the `query` key it copies, and is typed by that record.
- `roux check` reports stale generated files (`contract.StaleMessage`) as a finding naming
  `go tool roux generate`, and then does not run the surface checks (they would read a stale contract).
- `roux-surface-types --json` reports the first refusal per surface, as the generator throws today; findings
  across surfaces are all reported.
- `bind<CustomersSurface>()` replaces `bind<CustomersSurfaceData, CustomersSurfaceEvents>()`: one generated
  name per surface, which carries `data`, `events` and `sources`.

## Review Focus

- A surface binding a path under a `query` key that the contract's answer lacks (`/customers/data/nickname`):
  refused naming the query and the field — test in Task 3.
- A surface's text prop bound to a contract field that is a number or `Money`: refused naming both types —
  test in Task 3.
- `contract.gen.json` missing in `frontend/src` (an app that never ran generate): a finding naming
  `go tool roux generate`, not a crash — test in Task 5.
- A binding filling a `query` key from a different query, or keeping it with `local()`: does not compile —
  test in Task 4.
- An app whose `frontend/` has no `node_modules`: the app.json findings still print, plus the `npm ci` one —
  test in Task 6.

---

### Task 1: `contract.gen.json` from `roux generate`

**Files:**
- Create: `internal/contract/schema.go`, `internal/contract/schema_test.go`
- Modify: `internal/contract/write.go` (write it and check it beside `contract.gen.ts`)
- Regenerate: each app's `frontend/src/contract.gen.json` (template, Roux The Day, Plumbing, recipe fixture)

**Interfaces:**
- Produces: `func SchemaFile(s Set) ([]byte, error)`, written to `frontend/src/contract.gen.json`:
  ```json
  { "version": 1,
    "queries":  { "customers": { "kind": "query", "args": {<schema>}, "answer": {<schema>} } },
    "commands": { "addCustomer": { "input": {<schema>} } } }
  ```
  A query's answer is `{data: Row[], pagination: Pagination}`, a lookup's is its row. Money is an object
  titled `"Money"` with `currency` and `minorUnits`; pagination is titled `"Pagination"` with the six fields
  `ROUX_VALUE_TYPES.page.pagination` lists, so `schemaTypes.ts`'s `NAMED_BY_FIELDS` names them. Types
  mirror `TypeScriptFile`'s mapping field for field (optional ⇒ not required and nullable; a choice ⇒
  `enum`).

- [ ] **Step 1: tests** `TestSchemaFileTypesAQueryAndALookup` (testdata feature with a paged query and a lookup:
  asserts answer shapes above, an optional field absent from `required` and `null` allowed, a choice as `enum`),
  `TestSchemaFileTypesACommandInput`, `TestSchemaFileAgreesWithTheTypeScript` (for every field kind, the JSON
  type matches what `TypeScriptFile` writes for it), `TestGenerateWritesTheSchemaAndCheckSaysWhenStale`.
- [ ] **Step 2:** `go test ./internal/contract` fails (no `SchemaFile`).
- [ ] **Step 3:** implement; `Write` and `StaleMessage` include the file.
- [ ] **Step 4:** tests pass; `make check`; `make generate` in each app and the template; commit.

### Task 2: the `data` block (roux-web)

**Files:**
- Create: `web/roux-web/src/a2ui/surfaceData.ts`, `surfaceData.test.ts`
- Modify: `web/roux-web/src/a2ui/surfaceTypes.ts` (`SurfaceJson` gains `data`; `surfaceTypes` takes contracts)

**Interfaces:**
- Produces:
  - `type DataSource = { query: string } | { argsOf: string } | { sends: string } | { draft: string } | { local: true } | { url: string }`
  - `type SurfaceJson = { id: string; data: Record<string, DataSource>; components: SurfaceComponent[] }`
  - `type ContractSchemas = { version: 1; queries: Record<string, { kind: "query" | "lookup"; args: JsonSchema; answer: JsonSchema }>; commands: Record<string, { input: JsonSchema }> }`
  - `function checkData(surface: SurfaceJson, contracts: ContractSchemas): void` — throws `SurfaceRefusal`.
  - `class SurfaceRefusal extends Error { readonly component?: string; readonly prop?: string }`, exported
    from `surfaceTypes.ts`; existing refusals that know their component and prop throw it.
  - `surfaceTypes(surface, catalog, contracts: ContractSchemas): string`.

- [ ] **Step 1: tests** in `surfaceData.test.ts`, each asserting the message:
  - a surface with no `data`: *customers has no "data": name what fills each top-level path ...*;
  - a bound path whose first segment is not a key (the spec's `/customersNote` message, with component `count`
    and prop `text`);
  - an unknown kind key (`{"lookup": "customer"}`): names the six kinds;
  - a `query` no contract declares; a `sends` command no contract declares;
  - `argsOf` / `draft` naming a key that is not a `query` key; `draft` naming a key whose query is paged;
  - a `data` key nothing binds is allowed (a binding may fill it for an event).
- [ ] **Step 2:** `npx vitest run src/a2ui/surfaceData.test.ts` fails.
- [ ] **Step 3:** implement; split `checkRules` (`surfaceTypes.ts:315`, Sonar: cognitive complexity 17 > 15)
  while adding `SurfaceRefusal` to it.
- [ ] **Step 4:** tests pass; existing surfaceTypes tests updated to carry `data`; commit.

### Task 3: the contract types the path

**Files:**
- Modify: `web/roux-web/src/a2ui/surfaceTypes.ts`, `surfaceTypes.test.ts`, `schemaTypes.ts` if needed

**Interfaces:**
- Consumes: Task 2's `ContractSchemas`, `checkData`.
- Produces: `function contractSchemaOf(key: string, surface: SurfaceJson, contracts: ContractSchemas): JsonSchema | undefined`
  (the answer for `query`, the args for `argsOf`, the input for `sends`, the record for `draft`; undefined for
  `local`/`url`). The generated file exports `<Id>Surface = { data: <Id>SurfaceData; events: <Id>SurfaceEvents; sources: { <key>: { query: "<name>" } | { local: true } | ... } }`
  alongside the two existing names.

- [ ] **Step 1: tests** (in `surfaceTypes.test.ts`, "a surface's data from its contract"):
  - `/customers/data/nickname` under `{"query": "customers"}` whose row lacks it: refused *... binds
    /customers/data/nickname, but the customers query's rows have no "nickname": ...* naming the row's fields;
  - a Text `text` bound to an integer field: refused naming both types;
  - a contract-backed key's generated type is the contract's (a field the surface never binds is in it);
  - `/customersArgs/search` under `{"argsOf": "customers"}` is a `string`; `/customersArgs/nope` refused;
  - `/draft/name` under `{"sends": "addCustomer"}` typed from the input; a field the input lacks refused;
  - `sources` in the generated text for each kind.
- [ ] **Step 2:** fails. **Step 3:** implement (compare the derived schema at each contract-backed key with
  `contractSchemaOf`, then replace it with the contract's for the generated type). **Step 4:** pass; commit.

### Task 4: `bind` refuses a binding that disagrees with its surface

**Files:**
- Modify: `web/roux-web/src/surface/bind.ts`, its tests (`bind.test-d.ts` or the existing type tests)

**Interfaces:**
- Consumes: Task 3's `<Id>Surface` shape.
- Produces: `bind<S extends { data: object; events: object; sources: object }>(spec: (tools) => BindingSpec<S>)`;
  `QuerySource<R, N extends string = string>` carries the query's name; `BindingSpec<S>`'s `data[K]` must be
  the source `S["sources"][K]` names (a `QuerySource` of that query, a `LocalSource`, a `UrlSource` with that
  param, a `DraftSource`).

- [ ] **Step 1: type tests** (`// @ts-expect-error` lines, compiled by `typecheck`): a `query` key filled from
  another query; a `query` key kept with `local()`; a `url` key with another param name; plus one that
  compiles for each kind.
- [ ] **Step 2:** `npm run typecheck` reports the expect-errors unused. **Step 3:** implement. **Step 4:** pass; commit.

### Task 5: `roux-surface-types --json`

**Files:**
- Modify: `web/roux-web/src/a2ui/surfaceTypesCli.ts`, `surfaceTypesCli.test.ts`

**Interfaces:**
- Consumes: `surfaceTypes(surface, catalog, contracts)`, `SurfaceRefusal`.
- Produces: `roux-surface-types --json` checks every surface under `src/`, writes nothing, never compares
  generated files, and prints `{"version": 1, "findings": [{"file", "component"?, "prop"?, "message"}]}`;
  exit 1 when any. All modes read `src/contract.gen.json`.

- [ ] **Step 1: tests:** two surfaces, one refused: one finding with file, component, prop; a surface without a
  `.surface.gen.ts` is not a finding; `src/contract.gen.json` missing: a single finding *src/contract.gen.json
  is missing: run go tool roux generate*; `--check` and plain generate read the contracts too.
- [ ] **Step 2:** fails. **Step 3:** implement. **Step 4:** pass; all six roux-web gates and mutate; commit.

### Task 6: `roux check` folds the surface findings in

**Files:**
- Modify: `cmd/roux/main.go`, `cmd/roux/main_test.go`, `internal/appfile/load.go` (`Finding` gains `File`,
  `Component`, `Prop`; `Report.Version` 2)

**Interfaces:**
- Consumes: Task 5's bin and JSON.
- Produces: `type SurfaceChecker func(frontend string) ([]appfile.Finding, error)`; `runWith` takes it (tests
  pass a fake); the real one runs `frontend/node_modules/.bin/roux-surface-types --json` with `frontend/` as
  its directory. Human output: app.json's lines as today, then `surfaces are wrong:` and one line per
  finding (`file: component's prop: message`).

- [ ] **Step 1: tests:** surface findings appear in `--json` with version 2; app.json findings carry `"file":
  "app.json"`; stale generated files: one finding naming `go tool roux generate`, no surface check run;
  `node_modules/.bin/roux-surface-types` missing: app.json findings plus *frontend has no roux-web installed:
  run npm ci in frontend*, exit 1; a clean app exits 0.
- [ ] **Step 2:** fails. **Step 3:** implement. **Step 4:** pass; `make check`; commit.

### Task 7: `roux new surface` writes `data`

**Files:**
- Modify: `internal/scaffold/list.go`, `record.go`, `read.go` (a kept surface's `data` read and kept),
  golden files under `internal/scaffold/testdata/golden`

- [ ] **Step 1: tests:** a list page's surface has `{"customers": {"query": "customers"}, "customersArgs":
  {"argsOf": "customers"}, "draft": {"sends": "addCustomer"}}`; a record page's has its lookup, its draft
  (`{"draft": "customer"}`) and the command; a kept surface's extra `data` keys survive; the binding uses
  `bind<CustomersSurface>`.
- [ ] **Step 2:** fails. **Step 3:** implement; update golden files. **Step 4:** pass; commit.

### Task 8: every app's surfaces and bindings

**Files:** every `*.surface.json` and `*.binding.ts` in `template/` (or the starter), `examples/roux-the-day`,
`examples/plumbing`, and the recipe's examples in the skill.

- [ ] **Step 1:** add `data` to each surface, reading its binding (`url(...)` ⇒ `url`, `draft(...)` ⇒ `draft`,
  a local sent by a command ⇒ `sends`, the args a query reads ⇒ `argsOf`, other locals ⇒ `local`).
- [ ] **Step 2:** `bind<XSurface>` in each binding; `npm run surfaces`; each app's gates (`format:check`,
  `lint`, `typecheck`, `surfaces:check`, `coverage`, `build`); `go tool roux check` exits 0 in each app;
  `check-recipe.sh`; Roux The Day and Plumbing e2e. Commit per app.

### Task 9: docs, skill, changelog

**Files:** `docs/guides/surfaces.md`, `docs/guides/a2ui-catalog.md` (if it names surface shape), the guide that
documents `roux check`; `plugins/roux/skills/roux/references/surfaces.md` and the card naming `roux check`;
`SKILL.md`'s check step; `CHANGELOG.md` (Added; Changed: `data` required, `bind<XSurface>`, report version 2);
the upgrading section.

- [ ] **Step 1:** write them; `node plugins/roux/scripts/check-guides.mjs`; `bash plugins/roux/scripts/check-recipe.sh`;
  docs build. Commit and push; check CI and Sonar.

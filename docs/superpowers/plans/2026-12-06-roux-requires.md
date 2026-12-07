# roux requires Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `go tool roux requires [--json]`: the designer's verdict on its own surfaces, and, when they
are right, what they require of the contracts, with roux's side (existing declarations, roles,
permissions) for the architect.

**Architecture:** roux-web derives each surface's requirements from a2ui-surface-schema's derived data
and events (no contracts involved), merges them across surfaces and reports them from a new
`roux-surface-types --requires` mode. The Go command runs that mode, then adds what only Go knows:
each requirement's declaration as written in its contract file, the fields it lacks, and app.json's
roles and declared permissions. `roux check` is unchanged.

**Tech Stack:** Go (cmd/roux, internal/contract), TypeScript (web/roux-web/src/a2ui), vitest, Stryker.

**Spec:** `docs/superpowers/specs/2026-12-06-roux-check-requires-design.md`

## Global Constraints

- Ships in 0.20.0; push to main, no PRs; commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- roux-web gates: format:check, lint, typecheck, coverage (100%), build, mutate (break 100, no disables).
  Go: `make check`. Skill: `check-guides.mjs`, `check-structure.mjs plugins/roux/skills/roux`, `check-recipe.sh`
  (never concurrently with mutate). Never suppress a warning; no star imports; no license headers.
- Field types are exactly `text`, `number`, `boolean`, `date`, `money`, `list`, `object`; `[]` when any.
- Kinds are exactly `query`, `lookup`, `args`, `command`, ordered so, then by name.
- Paged-query page args never listed: pageIndex, pageSize, search, sortBy, sortDirection.
- `requires` never reports `unknownQuery`, `unknownCommand`, `missingField`, `wrongType`, `draftOfNotRecord`.
- Report: `{"version": 1, "findings": [...], "requires": [...], "app": {...}}`; field keys exactly as the spec.
- Guides and skill change together; Roux The Day and Plumbing stay green.

## Review Focus

1. A template's children (relative paths under a list) — their fields appear as `data/*/<field>` of the list's query.
2. A formatString path (`${/customers/pagination/totalElementCount}`) — a `pagination/totalElementCount` number field, and makes the key a page.
3. A row action's event context reading the row (`{"@path": "id"}` in a template) — the command gets `id` typed as the row field.
4. One field required on one surface, optional on another — merged field is not optional.
5. A surface whose data is only `local`/`url` — no requirements, exit 0, no finding.

---

### Task 1: a surface's own problems and requirements (roux-web)

**Files:**
- Create: `web/roux-web/src/a2ui/surfaceRequires.ts`, `surfaceRequires.test.ts`
- Modify: `web/roux-web/src/a2ui/surfaceTypes.ts` (export what the new file needs; no behavior change)

**Interfaces:**
- Produces:
  ```ts
  export type RequiredField = { path: string; types: string[]; optional?: true };
  export type Requirement = { kind: "query" | "lookup" | "args" | "command"; name: string; files: string[]; fields: RequiredField[] };
  export function requiresOf(surface: SurfaceJson, catalog: CatalogDocument, found?: readonly SurfaceProblem[]):
    { problems: SurfaceProblem[]; requires: Requirement[] }   // files: [] here; the CLI fills them
  ```
- Consumes: `checkData`, `checkRequired`, `checkRules`, `surfaceSchema`, `schemaProblems`, `typeUnresolved`, `kindOf`.

Own problems = the same checks `surfaceTypes` runs before its contract check, with `checkData` given
empty contracts and its `unknownQuery`, `unknownCommand`, `draftOfNotRecord` problems dropped. With
any problem, `requires` is `[]`. Requirements come from the derived data (before `typeFromContracts`)
and events: a `query` key read under `data` or `pagination` is `query`, else `lookup`; a `draft` key's
fields join its query key's `lookup`; `argsOf` gives `args` named by its query key's query, page args
dropped; `sends` gives `command` with the key's fields plus each sending event's context fields; a
query key both read as a page and copied by a draft is a `readTwoWays` problem. Types map the
schema's kind to the tokens (title Money→money, IsoDate→date, string→text, integer/number→number,
boolean, array→list, object→object, none→[]); a union lists each. `optional` when the derived schema
doesn't require it. Fields sorted by path.

- [ ] **Step 1: Write the failing tests** (`surfaceRequires.test.ts`), using `toA2ui(DRAWN…)` as surfaceTypes.test does:
  - `"a list page requires its query's rows and total, its args, and its add form's command"`: a DataTable on `/customers/data` with columns name, email (optional via a Select-like optional prop or a formatString total), `/customersArgs/search` and `/customersArgs/status`, a form under `/draft` sent by `addCustomer` → requirements exactly:
    `[{kind:"query",name:"customers",files:[],fields:[{path:"data/*/email",types:["text"],optional:true},{path:"data/*/name",types:["text"]},{path:"pagination/totalElementCount",types:["number"]}]}, {kind:"args",name:"customers",files:[],fields:[{path:"status",types:["text"]}]}, {kind:"command",name:"addCustomer",files:[],fields:[{path:"name",types:["text"]},{path:"phone",types:["text"]}]}]` (adjust only the bound props to the DRAWN catalog; the expected kinds, names, paths and types stay).
  - `"a record page requires a lookup, its draft's fields, and the command its save event's context adds to"`: `customer` query read as a record, `edit: {draft: "customer"}`, a Save event `updateCustomer` with context `{id: /customer/id, version: /customer/version}` → `lookup customer` with the record's and the draft's fields merged; `command updateCustomer` with `id` (text) and `version` (number).
  - `"a row action's context reads the row's field"` (Review Focus 3).
  - `"page state requires nothing"` (Review Focus 5): `{problems: [], requires: []}`.
  - `"a query read as a page and copied by a draft is read two ways"`: one problem, code `readTwoWays`, message names the key and both readings and says *read it one way, or name another query*.
  - `"a surface with its own problem requires nothing, and its contract problems are not its own"`: an unknown prop plus a query no contract declares → problems are only the prop's; requires `[]`.
- [ ] **Step 2:** `cd web/roux-web && npx vitest run src/a2ui/surfaceRequires.test.ts` — Expected: FAIL (module missing).
- [ ] **Step 3:** Implement `requiresOf` in `surfaceRequires.ts`; export from `surfaceTypes.ts` only the helpers it needs.
- [ ] **Step 4:** Same command — Expected: PASS; then the six roux-web gates and `npm run -s mutate` at 100.
- [ ] **Step 5:** Commit `"roux-web: a surface's own problems and what it requires of the contracts"`.

### Task 2: `roux-surface-types --requires` (roux-web)

**Files:** Modify `web/roux-web/src/a2ui/surfaceTypesCli.ts`, `surfaceTypesCli.test.ts`; `bin/roux-surface-types.mjs` comment.

**Interfaces:**
- Produces: `roux-surface-types --requires` prints `{"version": 1, "findings": [...], "requires": [...]}` for every surface under `src/`; exit 1 when any finding. Does not read `src/contract.gen.json`. Requirements merged across files: one per kind+name, `files` sorted, fields unioned by path (types unioned, `optional` only when optional everywhere), ordered query, lookup, args, command, then name. A name both `query` and `lookup` across files is one `readTwoWays` finding per file reading it, naming the other file.

- [ ] **Step 1: tests:**
  - `"--requires merges two surfaces' requirements, naming both files"` (two files reading `customers`, one requiring `email`, one optional → `email` not optional; Review Focus 4).
  - `"--requires reports a name read as a page in one file and a record in another"` → two `readTwoWays` findings, `requires: []`, exit 1.
  - `"--requires needs no contract.gen.json"`.
  - `"--requires with a surface's own problem prints it and exit 1"`.
- [ ] **Step 2:** FAIL. **Step 3:** implement. **Step 4:** PASS; six gates, mutate 100.
- [ ] **Step 5:** Commit `"roux-surface-types --requires: every surface's requirements, merged"`.

### Task 3: a contract's declarations as written, and the fields it supplies (Go)

**Files:** Create `internal/contract/declared.go`, `declared_test.go`.

**Interfaces:**
- Produces:
  ```go
  type Declaration struct {
      File        string                     `json:"file"`        // the contract file, slash-separated, from the module root
      Declaration json.RawMessage            `json:"declaration"` // the entry as written
      Types       map[string]json.RawMessage `json:"types"`       // each type it names, transitively, as written
  }
  func Declared(root string, s Set, kind, name string) (*Declaration, error) // nil when not declared; kind: query|lookup|args|command
  func Supplied(s Set, kind, name string) []string // the field paths it supplies, sorted
  ```
  `args` names the query or lookup whose args it is; its Declaration is that entry. Supplied paths:
  query → `data/*/<row field paths>` and `pagination/<each pagination field>`; lookup → the result's
  field paths; args → the args' field paths; command → the input's field paths. A named type's fields
  are `<field>/<sub>`; a list of a named type is `<field>/*/<sub>`.
- [ ] **Step 1: tests** against a testdata contract with a query (row type naming a nested type), a lookup, a command: exact `Declaration` JSON (byte-equal to the entry and types as in the file) and exact `Supplied` lists; `Declared` of an unknown name → nil.
- [ ] **Step 2:** `go test ./internal/contract -run 'Declared|Supplied'` FAIL. **Step 3:** implement (re-read the file's raw objects; walk the Set's types). **Step 4:** PASS; `make check`.
- [ ] **Step 5:** Commit `"contract: a declaration as written, and the fields it supplies"`.

### Task 4: `go tool roux requires [--json]` (Go)

**Files:** Modify `cmd/roux/main.go`, `main_test.go`.

**Interfaces:**
- Consumes: Task 2's bin mode, Task 3's `Declared` and `Supplied`, `appfile` roles, `contract.Load`, `checkSurfaces`'s handling of `noRouxWeb` and `surfaceCheckFailed`.
- Produces: `type SurfaceRequirer func(frontend string) (surfaceRequires, error)`; `runWith(..., requirer)`; usage line `roux requires [--json]`.
  Each requirement gets `files` prefixed `frontend/`, `declared` (`null` or Task 3's), `missing` (its
  fields' paths not in `Supplied`, sorted; `[]` when not declared). `app`: `roles` (id, name, grants as
  app.json writes them) and `permissions` (name, file), sorted by name.
  Text: findings as `roux check` prints its surface section; else
  `surfaces are right. The contracts must supply:` then one line per requirement:
  `  <kind> <name> (<file>): add <path> (<types joined " or ">), ...` when declared and missing;
  `  <kind> <name> (<file>): supplied` when nothing is missing;
  `  <kind> <name> (not declared): <path> (<types>), ...` when not declared; `(any)` for `[]`; ` optional` after an optional field's types.
  Exit 1 with findings, else 0.
- [ ] **Step 1: tests** with an injected requirer and a testdata module (one contract, app.json):
  `TestRequiresPrintsWhatTheContractsMustSupply` (text, exact), `TestRequiresJSONAddsDeclarationsMissingAndApp` (JSON, exact),
  `TestRequiresWithAFindingPrintsOnlyIt` (exit 1), `TestRequiresWithoutRouxWebSaysToInstallIt`, `TestRequiresUsage` (`roux requires --x` → usage, 2).
- [ ] **Step 2:** FAIL. **Step 3:** implement; the bin runner shares `checkSurfaces`'s exec and non-report handling (one helper, two flags). **Step 4:** PASS; `make check`.
- [ ] **Step 5:** run `go tool roux requires` in `examples/roux-the-day` and `examples/plumbing` (after `npm run build` in web/roux-web): Expected exit 0, every requirement `supplied`. A requirement that isn't is a bug in Tasks 1–3 or a real gap in the app: fix it in the owning task, test first.
- [ ] **Step 6:** Commit `"roux requires: the designer's verdict and the contract's to-do list"`.

### Task 5: the worked example and the docs

**Files:**
- Modify: `plugins/roux/scripts/check-recipe.sh` (new marker), `plugins/roux/skills/roux/references/surfaces.md`, `feature.md`; `docs/guides/surfaces.md`, `docs/guides/features.md`; `CHANGELOG.md`; `docs/guides/upgrading.md` and `references/upgrading.md` if the 0.20.0 section lists commands.
- New marker: `<!-- output: <dir> <command> -->` — the block is the exact stdout of `<command>` run in `<dir>`; check-recipe fails, printing a diff, when it differs.

- [ ] **Step 1:** Add the marker to check-recipe.sh; prove it fails on a deliberately wrong block, then passes.
- [ ] **Step 2:** In the skill's surfaces card, a section "Design first: what the contract must supply" (Contents line updated): the flow (draw; `go tool roux requires` until exit 0; write the contract from it plus the business context; `go tool roux generate`; `go tool roux check`), the definition of `optional` and of a command's fields (spec wording), and the worked example as marked blocks: a customers list surface with search and an add form (`<!-- file: -->`), `<!-- output: . go tool roux requires --json -->`, the contract written from it (`<!-- file: -->`: the `customers` query with its row type and a `status` arg, `addCustomer`), `<!-- run: . -->` generate and `go tool roux check`.
- [ ] **Step 3:** The guides get the same flow and example in prose for people; the feature card and guide point at it from "write the contract". CHANGELOG 0.20.0: `go tool roux requires`.
- [ ] **Step 4:** `node plugins/roux/scripts/check-guides.mjs`, `node plugins/roux/scripts/check-structure.mjs plugins/roux/skills/roux`, `bash plugins/roux/scripts/check-recipe.sh`, `make docs` — all pass.
- [ ] **Step 5:** Commit `"Docs: roux requires, design first, with a worked example CI builds"`; push; CI green.

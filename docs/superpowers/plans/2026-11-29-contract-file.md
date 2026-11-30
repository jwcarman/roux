# The contract file Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A feature's `<feature>.contract.json` is the source of truth; `go tool roux generate` writes its Go (types, `Handlers`, `Endpoints`) and the app's TypeScript, so Go that disagrees does not compile.

**Architecture:** `internal/contract` loads and checks every contract under a module root and renders Go per package and TypeScript per app; `cmd/roux` and `rouxtest.Generated` both call it. The generated Go builds today's `cqrs.Query`/`Lookup`/`Command` values; `cqrs` is unchanged. `activity` gains `Register` and renders registered types when read.

**Tech Stack:** Go 1.27 (`encoding/json`, `go/format`, `text/template` or string building), pgx, roux-web TypeScript.

**Spec:** `docs/superpowers/specs/2026-11-29-contract-file-design.md`

## Global Constraints

- One way: guides and skill show only contract files; no hand-written `cqrs.Query` literals in app code.
- Go that disagrees with the contract does not compile.
- No warnings suppressed, no star imports, no license headers; tests deterministic (injected clock).
- Errors name the cause and the fix (file, endpoint, what to write).
- Every exported name documented in guides and skill (`check-guides.mjs`).
- Gates: root `make check`; roux-web six gates; template and Roux The Day gates; `check-guides.mjs`; `check-recipe.sh`; Roux The Day `make e2e`.

## Review Focus

- A contract with an unknown key (typo `dependOn`): refused naming the key and the file — test in Task 1.
- A required arg absent or a bad id/date in a query string: `400` field violation, never a 500 — test in Task 2.
- A command body missing a required member and with a bad id at once: both violations in one answer — test in Task 2.
- An activity type registered but a stored row whose details no longer decode: the stored sentence shows — test in Task 4.
- A stale generated file: `rouxtest.Generated` fails naming the file and `make generate` — test in Task 5.

---

### Task 1: Load and check contracts (`internal/contract`)

**Files:** Create `internal/contract/contract.go`, `internal/contract/load.go`, `internal/contract/contract_test.go`, `internal/contract/testdata/…`

**Interfaces — Produces:**
- `type Set struct { Features []Feature }` (sorted by package dir), `type Feature struct { Dir, Package string; Permissions []Permission; Types []Type; Queries, Lookups []Read; Commands []Command }`, with `Field{Name, Type TypeRef}`, `TypeRef{Kind, Name string; Choice []string; Optional, List bool}`, `Activity{Type, Text, Anchor string; Related []string; Placeholders []Placeholder}`.
- `func Load(root string) (Set, error)`: walks `root` for `*.contract.json` (skipping `node_modules`, `.git`, `frontend`), reads each package name from its `.go` files (`go/parser` package clause; a contract in a dir with no Go file is refused), decodes strictly (`DisallowUnknownFields`), checks all together.
- Refusals (one error joining all, each line `path: endpoint: problem; fix`): unknown key; unknown type word; named type not PascalCase or missing; an inline object; endpoint names not camelCase or repeated across the set; a permission not declared by any contract and not roux's (`app.RouxPermissions()`); events not camelCase; a query with no `row`, `sorts`, or a `defaultSort` outside `sorts`; sorts not UPPER_CASE; args not scalar; activity type not lower dotted; a placeholder not `input.x`/`result.y` naming a scalar field; anchor not an `id` field; related not `id`/`id[]`; a `users.Member` reference is the only allowed `pkg.Type`.

- [ ] Step 1: tests `TestLoadReadsAFeature` (testdata/ok: `items.contract.json` beside `items.go`; asserts package `items`, one query with sorts `["DAY","TITLE"]`, a command with activity placeholders `[{Source:"input", Field:"title"}]`) and `TestLoadRefuses` (table: each refusal above as a testdata dir, asserting the error contains the file name and a phrase, e.g. `unknown key "dependOn"`).
- [ ] Step 2: `go test ./internal/contract` fails (no package).
- [ ] Step 3: implement.
- [ ] Step 4: tests pass; commit.

### Task 2: Generate Go

**Files:** Create `internal/contract/golang.go`, `internal/contract/golang_test.go`; create the proof package `internal/contract/proof/` (`things.contract.json`, `contract.gen.go` generated and committed, `things.go` handlers, `things_test.go`).

**Interfaces — Consumes:** Task 1's `Set`/`Feature`. **Produces:** `func GoFile(f Feature) ([]byte, error)` (gofmt'd), the generated names below.

Generated per feature (spec "What the generator writes (Go)"): permission constants (`items.write.any` → `ItemsWriteAny`); event constants (`itemsChanged` → `ItemsChanged`); named types; choice types (`<Owner><Field>` e.g. `ItemRowStatus`, constants `ItemRowStatusOpen`); `<Query>Sort` types with constants `<Query>Sort<Word>` (`ItemsSortDay`) and `var <query>Paging = page.Config{SortFields, DefaultSort}`; `<Name>Args` (typed) and unexported `<name>ArgsWire` (query-tagged strings, `oneof` for choices) with `parse() (<Name>Args, error)`; for each command the clean input `<Command>` (PascalCase) and `<command>Wire` (pointers/slices with json tags) whose `Validate() (<command>Wire, error)` checks shape, converts, calls the clean type's `Validate()`, keeps the result in `clean`; activity structs implementing `activity.Activity` with `Describe()` filling the template, and `func init() { activity.Register[ItemAdded]() }`; `type Handlers interface{…}` (with `Now() time.Time` only if any activity); `func Endpoints(h Handlers) []cqrs.Endpoint`; a command with activity appends after `Run` (`activity.Append(ctx, tx, h.Now(), anchor, rec, related...)`) and emits its events plus `"activityRecorded"`. Shape violations use `problem.MustNotBeBlank`, `problem.InvalidValue`, and for a choice `"Must be one of A, B"`.

- [ ] Step 1: `TestGoFileIsStable` compares `GoFile` of `proof/things.contract.json` with the committed `proof/contract.gen.go` (rewrite with `-update` flag). `proof/things_test.go` (rouxtest app, things handlers over a `thing` table): `TestAQueryAnswersTypedArgs` (`?when=soon` → 400 field `when` "Must be one of …"; `?from=nope` → 400 `from` InvalidValue; `?id=` missing required → 400 MustNotBeBlank); `TestACommandReportsEveryShapeProblemAtOnce` (body `{"id":"x"}` → 400 with violations on `id` and `name`); `TestACommandRecordsItsActivity` (addThing → history entry description "Added Kettle", events `["thingsChanged","activityRecorded"]`).
- [ ] Step 2: run, fail. Step 3: implement. Step 4: pass, `go vet`, lint; commit.

### Task 3: Generate TypeScript

**Files:** Create `internal/contract/typescript.go`, `typescript_test.go`; golden `internal/contract/testdata/ok/contract.gen.ts`, `permissions.gen.ts`.

**Produces:** `func TypeScriptFile(s Set) []byte` (same shape as today's `cqrs.TypeScript`: interfaces sorted, `Queries`, `Commands`, `contract` const; wire input interfaces named as the clean input; `NoArgs`), `func PermissionsFile(s Set) []byte` (today's `rouxtest.PermissionsFile` text from contracts' permissions plus `app.RouxPermissions()`).

- [ ] Steps: golden test; implement; pass; commit.

### Task 4: Activity renders registered types when read

**Files:** Modify `activity/activity.go`, `internal/activitylog/activitylog.go`; test `activity/register_test.go`.

**Produces:** `func Register[A Activity]()`: records `A{}.Type()` → render from details JSON; panics naming the type if registered twice. `activitylog.Read` replaces an entry's description by the registered render when its details decode; else keeps the stored sentence.

- [ ] Tests: `TestARegisteredTypeIsRenderedWhenRead` (append with old wording stored, register type whose Describe gives new wording, history shows new); `TestARowWhoseDetailsNoLongerDecodeShowsItsStoredSentence`; `TestAnUnregisteredTypeShowsItsStoredSentence`. Implement; pass; commit.

### Task 5: The command and the staleness check

**Files:** Create `cmd/roux/main.go`, `cmd/roux/main_test.go`, `internal/contract/write.go`; modify `rouxtest/contract.go` (replace `ContractFile` with `Generated`), remove `rouxtest.PermissionsFile` and `cqrs.TypeScript` (+ their tests, `cqrs/typescript*`), `go.mod` unchanged.

**Produces:** `func Files(root string) (map[string][]byte, error)` (path → content: each feature's `contract.gen.go`, `frontend/src/contract.gen.ts`, `frontend/src/permissions.gen.ts`); `roux generate [-check] [dir]` (dir defaults to the module root found upward from cwd); `rouxtest.Generated(t T, root string)` failing per stale or missing file: `"<path> is stale: run make generate"`.

- [ ] Tests: `TestGenerateWritesEveryFile`, `TestCheckNamesAStaleFile` (exit 1, stderr names file and `make generate`), `TestGeneratedFailsNamingTheStaleFile` (fake T). Implement; pass; commit.

### Task 6: Roux The Day's items on a contract

**Files:** Create `examples/roux-the-day/internal/items/items.contract.json`; regenerate; modify `cqrs.go` (delete hand-written types/Endpoints; keep handlers as `Service` methods + `Validate`s), `items.go` (permissions/sorts now generated; `page.New[ItemsSort, Row]`), `service.go`, `input.go`, tests; `Makefile` (`generate:` target); `go.mod` (`tool github.com/jwcarman/roux/cmd/roux`); `cmd/server/contract_test.go` → `rouxtest.Generated`; `permissions_test.go`.

- [ ] Steps: write contract from today's endpoints (items, itemCounts, item, addItem, updateItem, deleteItem; `Detail` with `assignees: "users.Member[]"`); `make generate`; fix compile errors by implementing `Handlers`; `make check`; frontend gates; `make e2e`; commit.

### Task 7: The template and the recipe

**Files:** `template/go.mod` (tool), `template/Makefile` (`generate`), `template/cmd/server/contract_test.go`, `permissions_test.go`, `modules.go`; `plugins/roux/skills/roux/references/feature.md` recipe; `plugins/roux/scripts/check-recipe.sh`.

- [ ] Steps: template's contract test uses `rouxtest.Generated`; recipe's labels feature becomes `labels.contract.json` + handlers; check-recipe runs `make generate` then gates; run template gates and `check-recipe.sh`; commit.

### Task 8: Guides, skill, changelog, upgrading

**Files:** `docs/guides/features.md`, `cqrs.md`, `testing.md`, `activity-log.md`, `users.md`, `tables-and-paging.md`, `getting-started.md`; skill `SKILL.md`, `references/cqrs.md`, `feature.md`, `tests.md`, `activity-log.md`; `CHANGELOG.md` Unreleased; both `upgrading.md`.

- [ ] Steps: rewrite each endpoint example as contract + handler; document `activity.Register`, `rouxtest.Generated`, `go tool roux generate`, the type table; remove `ContractFile`, `PermissionsFile`, `cqrs.TypeScript`; `node plugins/roux/scripts/check-guides.mjs` passes; commit.

### Task 9: All gates, push

- [ ] Root `make check`; roux-web gates; template and Roux The Day gates and `make e2e`; `check-recipe.sh`; push to main; watch CI.

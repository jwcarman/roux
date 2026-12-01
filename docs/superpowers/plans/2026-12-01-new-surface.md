# `roux new surface` Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `go tool roux new surface <route> --query|--lookup <name> [--command <name>]` writes a list or record page (surface JSON, binding, route, route test) from the app's contracts, passing the front end's gates once `npm run surfaces` has run.

**Architecture:** A new package `internal/scaffold` turns a loaded `contract.Set` and a request into a `Page` (files and next steps), pure and tested by golden output; `cmd/roux` parses `new surface`, refuses existing files, writes, and formats the files with the app's own prettier. The skill's recipe (built by `check-recipe.sh`) uses the command for both page kinds, which is the gates-pass proof.

**Tech Stack:** Go 1.27 (`encoding/json`, `text/template` or builders, `flag`), the template's front end (React 19, TanStack Router, vitest + msw, prettier from `lint-tools`).

**Spec:** `docs/superpowers/specs/2026-12-01-new-surface-design.md` (read it: its "Settled after the builder check" section is binding).

## Global Constraints

- Output is the app's own code; never overwrite: refuse before writing anything if any target file exists, naming each.
- Two route shapes only: `/<things>` and `/<things>/$<param>`; anything else refused.
- Route files: `frontend/src/routes/_signedIn/<things>/index.tsx` + `-index.test.tsx`; `.../<things>/$<param>.tsx` + `-$<param>.test.tsx`.
- Surface and binding: `frontend/src/<feature>/<name>.surface.json`, `<name>.binding.ts`; `<feature>` is the contract's directory base name under `internal/`; `<name>` the query's or lookup's name.
- Every refusal names the cause and the fix, in `roux generate`'s voice (lowercase start, a colon before the fix).
- No `//nolint`, no `eslint-disable`, no star imports, no license headers. Comments state contracts, not narration.
- Tests deterministic; Go tests never exec npm (the formatter is injected).
- Fields left out of columns, DataLists and forms: `id`, `version`, any other `id`-kind field, lists, objects.

## Review Focus

1. Camel names with several words or acronyms (`priceItems`, `addPriceItem`, `jobURL`): headings "Price items", singular "price item", labels sensible. — Task 1 test `TestWordsOfNames`.
2. A text input whose `max` is shorter than the example value, or with a `min`: the test's example fits both, so the generated test passes. — Task 1 test `TestExampleFitsTheRules`.
3. An optional query arg not in the route (the recipe's `colour` filter): left out of `query(...)`, the page still compiles. — Task 2 test `TestListLeavesOutAnOptionalFilter`.
4. A record whose lookup arg is `id` and route param `$labelId`: `param("labelId")` for the lookup and `id: route.labelId` in the edit's build. — Task 3 test `TestRecordReadsItsIdFromTheRoute`.
5. A row field that is optional (`text?`) answered as `null` in the generated test's fixture: the page renders. — covered by Task 5's recipe run (the label row's optional field).

---

### Task 1: Words and kinds

**Files:**
- Create: `internal/scaffold/words.go`, `internal/scaffold/kinds.go`
- Test: `internal/scaffold/words_test.go`, `internal/scaffold/kinds_test.go`

**Interfaces:**
- Produces:
  - `func wordsOf(camel string) string` — `"propertyCount"` → `"Property count"`, `"priceItems"` → `"Price items"`, `"jobURL"` → `"Job URL"`.
  - `func singularOf(command string) string` — the name less its leading verb (first lowercase word), in words, lowercase: `"addPriceItem"` → `"price item"`, `"editCustomer"` → `"customer"`.
  - `func upperOf(camel string) string` — `"createdBy"` → `"CREATED_BY"` (a sort's name).
  - `func shown(f contract.Field) bool` — false for `id`, `version`, `ID` kind, lists, `Named`.
  - `func formatOf(t contract.TypeRef) string` — money→`money`, date→`date`, moment→`dateTime`, integer/number→`number`, boolean→`boolean`, choice→`badge`, the delivery choice→`delivery`, else `""`.
  - `type fieldSpec struct { Component, Type string; Options []string }` and `func fieldOf(t contract.TypeRef) (fieldSpec, bool)` — the spec's kind→component table; false for `id`, lists of non-text, Named.
  - `func emptyOf(t contract.TypeRef) any` — a draft's first value: `""` for text-like, date, time, moment, money and choice; `nil` for integer/number; `false` for boolean; `[]string{}` for a text list.
  - `func exampleOf(name string, t contract.TypeRef, side side) any` with `type side int` (`asAnswered`, `asTyped`) — a value passing the rules: text `"Example"` cut to `Max`, padded to `Min`; email `"pat@example.com"`; phone `"614-555-0100"`; integer `3`; number `2.5`; boolean `true`; date `"2026-01-15"`; time `"09:30:00"` answered / `"09:30"` typed; moment `"2026-01-15T14:30:00Z"` answered / `"2026-01-15T09:30"` typed; money `{"minorUnits":1250,"currency":"USD"}` answered / `"12.50"` typed; choice its first word; id `"<name>-1"`; optional answered as itself (not null).

- [ ] **Step 1: Write `TestWordsOfNames`** asserting the three `wordsOf`, two `singularOf`, and `upperOf("createdBy") == "CREATED_BY"`, `upperOf("name") == "NAME"`.
- [ ] **Step 2: Write `TestExampleFitsTheRules`**: a text with `Max` 3 gives a value of length ≤ 3; with `Min` 12 length ≥ 12; money typed is `"12.50"`; time typed `"09:30"`; `shown` false for `version`, `customerId` (ID), a list, a Named; `formatOf` for each kind in the table; `fieldOf` email → InputField type `email`, phone → type `tel`, choice → SelectField with its words.
- [ ] **Step 3: Run** `go test ./internal/scaffold/` — Expected: FAIL (undefined).
- [ ] **Step 4: Implement** `words.go` and `kinds.go`. The delivery choice is recognised as the contract represents it (see `internal/contract/check.go:207`).
- [ ] **Step 5: Run** `go test ./internal/scaffold/` — Expected: PASS.
- [ ] **Step 6: Commit** `git add internal/scaffold && git commit -m "scaffold: words and kinds for roux new surface"`.

### Task 2: A list page

**Files:**
- Create: `internal/scaffold/scaffold.go`, `internal/scaffold/list.go`, `internal/scaffold/testdata/app/internal/labels/labels.contract.json` (+ a `labels.go` with `package labels`, so `contract.Load` reads it; and a `go.mod`), `internal/scaffold/testdata/golden/*` 
- Test: `internal/scaffold/list_test.go`

**Interfaces:**
- Consumes: Task 1.
- Produces:
  - `type Request struct { Route, Query, Lookup, Command string }`
  - `type File struct { Path string; Content []byte }` (Path relative to the module root)
  - `type Page struct { Files []File; Next []string }` (`Next`: lines to print, in order)
  - `func New(set contract.Set, req Request) (Page, error)` — dispatches on Query/Lookup; refuses both or neither ("name what the page shows: --query for a list, --lookup for one record").
  - `func routeOf(path string) (things, param string, err error)` — `/labels` → (`labels`, ``); `/labels/$labelId` → (`labels`, `labelId`); else refused ("<route> is neither a list (/labels) nor a record (/labels/$labelId): a child list goes in a Card on its parent's page").

The testdata contract is the recipe's labels contract plus a `label` lookup (`args: {id: id}`, result `Label` with `id`, `name`, `colour`, `note: text?`, `createdAt: moment`, `version`), an `editLabel` command (`id`, `name` text max 40, `colour` choice, `version` integer; result `LabelChanged`), an `addNote` command with a `labelId: id` input (to refuse), and a `notes` query with a required `labelId` arg (to refuse on `/notes`).

- [ ] **Step 1: Write the golden tests** in `list_test.go`, loading the testdata with `contract.Load`:
  - `TestListOfLabelsMatchesItsGoldenFiles`: `New(set, Request{Route: "/labels", Query: "labels", Command: "addLabel"})` gives exactly the four paths `frontend/src/labels/labels.surface.json`, `frontend/src/labels/labels.binding.ts`, `frontend/src/routes/_signedIn/labels/index.tsx`, `frontend/src/routes/_signedIn/labels/-index.test.tsx`, each equal to `testdata/golden/list/<base>`; `-update` flag rewrites the goldens.
  - `TestListLeavesOutAnOptionalFilter`: the binding's `query("labels", {...})` has no `colour`.
  - `TestListRefuses` (table): unknown query `lables` → `no query named lables: the queries are labels, notes`; `Query: "label"` (a lookup) → `label is a lookup: a record's page is --lookup label`; `/notes --query notes` → `the notes query takes labelId, which the route /notes doesn't have: scaffold the list on that record's page, as a Card`; `--command addNote` → `addNote's labelId is an id the page can't offer without a choices lookup: draw its SelectField after scaffolding, or scaffold without --command`; route `/a/b/c` → routeOf's message; unknown command → `no command named ...: the commands are ...`.
  - `TestListNextSteps`: `Next` is exactly
    1. `cd frontend && npm run surfaces`
    2. `add to src/shell/nav.ts: { label: "Labels", to: "/labels", icon: <a Lucide icon>, permission: "labels.read", description: "<what the page is for>" }`
    3. `then the gates: npm run lint && npm run coverage && npm run build`
- [ ] **Step 2: Run** `go test ./internal/scaffold/` — Expected: FAIL.
- [ ] **Step 3: Implement `New` and the list page.** The surface is built as Go values marshalled with two-space indent (prettier settles the layout later); component ids: `root`, `header`, `title`, `adding`, `addForm`, `add`, `search`, `searchField`, `table`, fields `draft<Input>`. Columns use the catalog's props as Northside's (`header`, `field`, `format`, `sort`). The binding, route and test follow Northside's `customers` files (`examples/plumbing/frontend/src/customers/customers.binding.ts`, `routes/_signedIn/customers/index.tsx`, `-index.test.tsx`) in shape and import style. With no sorts, follow the catalog's fixed-order DataTable (read `docs/guides/tables-and-paging.md` and the DataTable primitive) and record the result as a ledger ruling.
- [ ] **Step 4: Write the goldens** with `go test ./internal/scaffold/ -update`, read each golden, and check it against Northside's equivalent by eye (props, ids, imports).
- [ ] **Step 5: Run** `go test ./internal/scaffold/` — Expected: PASS.
- [ ] **Step 6: Commit** `git commit -m "scaffold: a list page from a query and its add command"`.

### Task 3: A record's page

**Files:**
- Create: `internal/scaffold/record.go`, goldens under `testdata/golden/record/`
- Test: `internal/scaffold/record_test.go`

**Interfaces:**
- Consumes: Tasks 1–2 (`New`, `routeOf`, `Page`, `File`).
- Produces: the record branch of `New`.

- [ ] **Step 1: Write tests:**
  - `TestRecordOfALabelMatchesItsGoldenFiles`: `Request{Route: "/labels/$labelId", Lookup: "label", Command: "editLabel"}` → `frontend/src/labels/label.surface.json`, `label.binding.ts`, `routes/_signedIn/labels/$labelId.tsx`, `routes/_signedIn/labels/-$labelId.test.tsx`, equal to goldens.
  - `TestRecordReadsItsIdFromTheRoute`: the binding holds `query("label", { id: param("labelId") })` twice (the record and `labelDraft: draft(...)`), and the edit's build `({ ...label, id: route.labelId })`; the surface's Save context includes `"version": {"@path": "/labelDraft/version"}`; the Heading's text is bound to `/label/name`.
  - `TestRecordRefuses` (table): route `/labels` with `--lookup` → `a record's route has one $param: /labels/$labelId`; a lookup with two args → `the label lookup takes ...: a record's page reads one id from its route`; `--command addLabel` (no version) → `addLabel doesn't take version: a record's edit sends the version it was loaded at; add "version": "integer" to its input`; a command with an input the record lacks → `editLabel's input notes isn't a field of Label: the draft is a copy of the record; add it to Label or leave it out of the command`; `--lookup labels` → `labels is a query: a list is --query labels`.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement** the record page per the spec: Heading on `name` or `title` else the lookup's name in words; Card "Details" with a DataList (Northside's `customer.surface.json` contact card is the model) of shown fields; with an edit, the Dialog (`label` "Edit", `title` "Edit <singular>", `adds: false`, `variant: outline`) in the Card's `actions`, its Form's fields on `/<name>Draft/<input>`, Save button id `save`; `onSuccess` toast `"<Singular> saved"`. Next: `npm run surfaces`, then gates (no nav line for a record page).
- [ ] **Step 4: Write goldens** (`-update`), compare with Northside's `customer` files by eye.
- [ ] **Step 5: Run** — Expected: PASS.
- [ ] **Step 6: Commit** `git commit -m "scaffold: a record's page from a lookup and its edit command"`.

### Task 4: The command

**Files:**
- Modify: `cmd/roux/main.go` (usage, dispatch), `cmd/roux/main_test.go`
- Create: `internal/scaffold/write.go`, `internal/scaffold/write_test.go`

**Interfaces:**
- Consumes: `scaffold.New`, `scaffold.Page`.
- Produces:
  - `func Write(root string, page Page, format Formatter) error` with `type Formatter func(frontend string, files []string) error` — refuses (before writing any) when a file exists: `frontend/src/labels/labels.surface.json already exists: roux new surface writes a page once; edit it, or move it away to scaffold again` (one line per existing file); makes directories; then calls `format` with the frontend dir and the written paths relative to it.
  - `func Prettier(frontend string, files []string) error` — runs, in `frontend`, `npm run -s preformat` (installs lint-tools when missing) and then `lint-tools/node_modules/.bin/prettier --write <files>`; its error names the command and its output.
  - `run` in `cmd/roux` accepts `new surface <route> (--query q | --lookup l) [--command c]` (flags parsed with `flag.NewFlagSet`, after the route), loads the contracts (`contract.Load(root)`), calls `New`, `Write(root, page, scaffold.Prettier)`, prints each written path then each `Next` line; exit 1 on a refusal, 2 on bad usage. Usage text gains: `roux new surface <route> --query <query> [--command <command>]   a list page` and `roux new surface <route> --lookup <lookup> [--command <command>]  a record's page`.

- [ ] **Step 1: Write tests:** `TestWriteRefusesAnExistingFileAndWritesNothing` (temp dir with one of the four files; `Write` returns the message above, no other file created, formatter not called); `TestWriteMakesTheFilesAndFormatsThem` (formatter receives `frontend` and the four paths relative to it); in `main_test.go`, `TestNewSurfaceUsage` (missing route / both flags / unknown flag → exit 2 with usage), `TestNewSurfaceWritesAListPage` (run in a temp copy of the testdata app with an injected no-op formatter: make `run` take the formatter, `main` passes `scaffold.Prettier`).
- [ ] **Step 2: Run** `go test ./cmd/roux/ ./internal/scaffold/` — Expected: FAIL.
- [ ] **Step 3: Implement** `write.go` and the CLI.
- [ ] **Step 4: Run** `go test ./cmd/roux/ ./internal/scaffold/ && make check` (TEST_DATABASE_URL on `plumbing_test`, pool 4) — Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "roux new surface: the command, refusing a file that exists, formatted by the app's prettier"`.

### Task 5: The recipe proves it

**Files:**
- Modify: `plugins/roux/skills/roux/references/feature.md` (the labels contract gains the `label` lookup and `editLabel`; service, handlers and Go test gain them; the hand-written surface, binding and route blocks become a `<!-- run: . -->` block `go tool roux new surface /labels --query labels --command addLabel` and `go tool roux new surface /labels/$labelId --lookup label --command editLabel`, then `<!-- run: frontend -->` `npm run surfaces`; the nav fragment stays), `plugins/roux/scripts/check-recipe.sh` only if the run blocks need it; `references/lists.md` if it referenced the removed files.
- Remove from the recipe: `labels.binding.test.tsx` if the generated route tests cover what it did; else keep it, adjusted, and ledger which.

- [ ] **Step 1: Edit the recipe** as above. The recipe's prose says: scaffold, then reshape; the reshaping it shows is the colour filter (FilterChips) added to the scaffolded surface and binding as `fragment` blocks, if the recipe had it before.
- [ ] **Step 2: Run** `bash plugins/roux/scripts/check-recipe.sh` — Expected: `check-recipe: ok` (gofmt, generate, vet, lint, Go tests, format:check, surfaces:check, coverage 100%, build, lint). Every failure is fixed in `internal/scaffold` (then goldens updated), never by hand-editing the scaffold's output in the recipe.
- [ ] **Step 3: Commit** `git commit -m "The recipe scaffolds its list and record pages with roux new surface"`.

### Task 6: Docs

**Files:**
- Modify: `docs/guides/surfaces.md` (a section "Starting a page" before "Drawing a surface": the two commands, what each writes, its refusals, then reshape), `docs/guides/getting-started.md` and `docs/guides/features.md` where they start a page, `plugins/roux/skills/roux/references/surfaces.md` (Rules: "start every list or record page with `go tool roux new surface`; never write the shell by hand"), `plugins/roux/skills/roux/SKILL.md` (the task table names it), `CHANGELOG.md` `[Unreleased]` Added, `README.md` (one line under "A feature"), `examples/plumbing/FINDINGS.md` (round 8: the surface scaffold done).

- [ ] **Step 1: Write the docs.**
- [ ] **Step 2: Run** `node plugins/roux/scripts/check-guides.mjs` and `mkdocs build --strict` (if mkdocs is installed; else note it) — Expected: ok.
- [ ] **Step 3: All gates:** `make check` (pool 4, `plumbing_test`); `check-recipe.sh`; roux-web untouched (skip its gates unless changed).
- [ ] **Step 4: Commit and push** `git commit -m "Docs: start a page with roux new surface"`; `git push origin main`.

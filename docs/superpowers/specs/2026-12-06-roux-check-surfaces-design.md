# roux check: surfaces, at design time, as data

Status: approved by James (2026-12-06), for the next release. Fabio's ask 2 ("`roux check --json`: surfaces against
the catalog, binding rules and contracts; the app against app.json"). James: "Do whatever we think
would be the most agent friendly."

## Why

Fabio's designer drew a customer list with a count line bound to `/customersNote` (a path nothing
fills) and a search-dependent `emptyText`. The owner approved the screen. `roux new surface`
refused it only at build time. Fabio wants to ask roux, while a screen is being designed, "will this
build?", and get the answer as data it can show the designer. Today it can't, so it holds its own
ports of the checks (`StoryboardCheck`, `Composites`), which drift.

The same answer helps every agent: one command, run before finishing, that names every mistake in
every surface with its fix.

## What exists

- **The app half shipped with app.json:** `go tool roux check [--json]` reports app.json's findings
  (nav entries that are not routes, undeclared permissions, roles, start pages), `"version": 1`.
- **Surface against the catalog** (component kinds, prop types, rule lists): TypeScript,
  `roux-surface-types --check`, in the front end. It checks a surface while it writes or compares its
  `.surface.gen.ts`.
- **Surface against the contracts:** Go, inside `roux new surface`, only for a kept list or record
  page, and only at build time.
- **What fills each path is in the binding, not the surface.** `customers.binding.ts` says
  `/customers` is the `customers` query. At design time there is no binding, so nothing can tell
  `/customersNote` is wrong.

## Approaches

- **Infer the query from the path's name** (`/customers` → query `customers`). Rejected: it doesn't
  hold. Plumbing's `/summary` is `estimateSummary`, `/lines` is `estimateLines`, `/ready` is
  `readyToInvoice`; Roux The Day's `/counts` is `itemCounts`; the jobs page shows the `jobs` query
  twice, as `/waiting` and `/booked`. Forcing the names would make pages worse.
- **Fabio passes the query on the command line** (`--query customers`). Rejected: something to
  remember per surface, and a page showing several queries can't say it.
- **Chosen: the surface declares its data.** A `data` block names what fills each top-level path.
  One `roux check` then checks every surface in the app with nothing passed in.

## Design

### The surface's `data` block

```json
{
  "id": "jobs",
  "data": {
    "waiting":     { "query": "jobs" },
    "waitingArgs": { "argsOf": "waiting" },
    "booked":      { "query": "jobs" },
    "bookedArgs":  { "argsOf": "booked" },
    "draft":       { "sends": "scheduleJob" }
  },
  "components": [ ... ]
}
```

- **Required.** Every path a component binds starts with a key of `data`. A path whose first segment
  isn't a key is refused: *customers's count binds /customersNote, which data does not name: add it
  to "data" ({"query": ...}, {"argsOf": ...} or {"sends": ...}), or bind a path it names.*
- **The kinds** (exact key names the builder's to settle; this is the set the existing bindings need):
  - `{"query": "<name>"}` and `{"lookup": "<name>"}`: the contract's answer. Paths under it are
    checked against its result type (a page's `data`, `pagination` and their fields; a record's fields).
  - `{"argsOf": "<key>"}`: the args of that query, kept on the page. Paths under it are the query's
    args, with their types. Args the binding computes (`status: "toSchedule"`, a route param) stay the
    binding's business.
  - `{"sends": "<command>"}`: a form kept on the page and sent by that command. Paths under it are the
    command's input fields, with their types.
  - `{"local": true}` and `{"url": "<name>"}`: page state that is none of those (a picked tab, the
    week shown). Typed by the surface alone, as today. (My call, from the bindings: 7 keys use `url`.)
- **The binding still calls `query`, `local`, `url` as today.** `data` doesn't replace the binding's
  entries; the generated types check them against it.
- **Unknown names are refused**: a query, lookup or command no contract declares, an `argsOf` naming
  a key that isn't a query.

### `roux check` checks surfaces

- **One command, everything.** `go tool roux check` checks app.json (as today) and every
  `*.surface.json` under `frontend/src`:
  1. against the catalog: what `roux-surface-types` checks now (component kinds, prop types, rule
     lists, required props);
  2. against the contracts, through `data`: every bound path exists and has the type the prop wants;
     every path under a `sends` key is an input of that command, with its type. Which command an
     event runs stays the binding's (event names are not command names: `sayOnMyWay` runs
     `onMyWay`), checked when the binding compiles, as today. (My call.)
- **No build, no binding, no handler, no database.** It needs the contract files and the surfaces.
  That is what makes it a design-time check: the contract file (JSON) exists before any Go is written.
- **`--json`:** the report keeps `"version"` (bumped to 2) and its app.json fields, and every finding
  says where it is: the file, the component id and the prop when there is one, and the message
  naming the fix. Exit `1` on any finding.
- **How the catalog half runs** (my call): `roux check` runs the front end's
  `roux-surface-types --check --json` and folds its findings in. One command for the agent; the
  catalog stays in TypeScript, where it is defined, with no second copy in Go. The Go side defines
  the finding's shape; the TypeScript side writes it. A front end without roux-web installed still
  gets every other finding, plus one saying the catalog checks did not run and the fix (`npm ci` in
  `frontend`), and exits `1`: never skipped silently.
- **A surface without its generated file is not stale at design time.** The catalog check needs a
  mode that checks a surface without comparing its `.surface.gen.ts`.

### How a surface is typed

- **For contract-backed keys, the contract types the path.** Under a `query`, `lookup`, `argsOf` or
  `sends` key, the `.surface.gen.ts` type comes from the contract (its generated TypeScript types),
  not from what the components bind. The check then asks whether the contract's type satisfies each
  prop bound to it. `local` and `url` keys are inferred from the components, as today.
- So the check needs the contracts' types where the catalog's prop types are. Which language does that
  is the builder's, as long as there is one copy of each rule.

### The binding can't disagree with its surface

- The generated `.surface.gen.ts` carries each key's source, so `bind` refuses at compile time a
  binding that fills `waiting` from another query, keeps a `query` key as a local, or sends `draft`
  with another command. The error names the surface's `data` line.
- (Later, not now: generate that half of the binding from `data`.)

### `roux new surface` and existing surfaces

- `roux new surface` writes the `data` block.
- **`data` is required from this release, with no transition.** A surface without it is refused,
  naming the fix (pre-1.0, nothing live).
- Every existing surface gets one by hand: Plumbing, Roux The Day, the template, the scaffolder's
  golden files, the recipe's examples.

### Docs

- Guides and skill together: the surfaces guide and card get `data` (rules first: every top-level path
  is named there, the four kinds), and `roux check` covers surfaces. The skill's check step is
  `go tool roux check`.
- CHANGELOG; the upgrading section lists `data` as required in every surface.

## Non-goals

- Generating bindings from `data`.
- Checking a binding's code beyond what the types refuse.
- Fabio's side: when its designer writes the contract file and runs the check is Fabio's policy.

## Left to the builder

- The exact key names of the `data` kinds.
- Which language does the contract half: Go (beside `roux new surface`'s reading of a kept page) or
  TypeScript (beside the catalog half, reading the contracts). One place, not both.
- The JSON shape of a surface finding, as long as it carries file, component, prop and message.

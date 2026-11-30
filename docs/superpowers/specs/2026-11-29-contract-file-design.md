# The contract file: project 1 of roux as the habitat

*Design, 2026-11-29. Approved by James to build overnight ("go with your picks and build project 1").*

## Intent

roux becomes the habitat that small and medium business apps live in. An app is **data first**:
its approved screens (A2UI surfaces) and a contract are data, and roux provides everything else as
**capabilities** the app relies on without knowing who provides them (Java: code to the
interface). Data first is not data only: agents still write the Go of each query and command, and
bind them to surfaces. The Niche prototype (`~/IdeaProjects/niche`, read only) proved the idea;
Niche as a name and a framework is dropped.

Why: what the owner approves is what runs; Fabio can read and check a whole app without a model;
one framework, not two.

This is project 1 of three: (1) the contract file, (2) a surface runtime building routes, the
sidebar and dialogs from surface metadata and `app.json`, (3) running as design, demo or live by
config. Each is finished and proven before the next.

## Decided with James

- One way: data-first replaces today's code-first; the template and Roux The Day move over.
- Only roux writes providers, for now: a fixed set of capabilities roux owns (identity, data, mail,
  activity, organization), no published versioned registry. Nothing here may rule one out later.
- The contract is the source of truth, and **Go that disagrees with it does not compile**.
- The contract describes **shapes** (args, inputs, results), not only names, so sample answers and
  surface bindings can be checked before any Go exists.
- **One contract file per feature**, beside its Go and its surfaces, plus a small `app.json` for the
  app as a whole (its name, start page, starting roles, and the navigation list).
- Navigation is a flat list in `app.json`, each entry an object naming a page, so groups can be
  added later without breaking an app; until then `items` is refused by name.
- Permissions belong to the app (declared in contracts); roles belong to the owner (the contract's
  roles are starting data; any role may grant only declared permissions).
- An activity line becomes a typed record; the sentence is rendered when read.
- The agent writes a generated **interface** (`Handlers`), and the generator is a **roux command**
  (`go tool roux generate`), its output committed and a test failing when it is stale.

## Goals

1. A feature's `<feature>.contract.json` declares its permissions, named types, queries, lookups
   and commands (each with permission, events, args/input/result shapes, and for a command an
   optional activity line).
2. `go tool roux generate` writes, per feature package, `contract.gen.go`, and for the app
   `frontend/src/contract.gen.ts` and `frontend/src/permissions.gen.ts`.
3. The generated Go holds the types, permission and event constants, a `Handlers` interface (one
   method per endpoint, typed by the shapes), and `Endpoints(h Handlers) []cqrs.Endpoint`, which
   mounts each endpoint with the contract's name, permission and events. A missing method, a
   changed shape or a missing `Validate` is a compile error.
4. A command's activity line is appended by roux in the command's transaction, as a generated typed
   record whose sentence is rendered from its fields when the log is read.
5. Roux The Day's items and the template move to contract files; the guides, the skill, the recipe
   and `check-recipe.sh` show only this way.

## Non-goals (project 1)

- The surface runtime, routes or navigation built from data (project 2). `app.json` is specified
  here but generated from only once project 2 reads it; project 1 ships no `app.json` reader.
  *(My call: nothing in project 1 consumes it, so shipping it untested would be a claim, not proof.)*
- Starting roles from `app.json` (needed by the design run of project 3). Roles stay SQL migrations
  as today. *(My call: a generated seed migration has to stay append-only once applied; that is
  worth designing with project 3, which needs roles without a database anyway.)*
- Design, demo or live runs (project 3); storyboard answers.
- Input rules (required beyond the shape, lengths, ranges) in the contract: they stay in Go's
  `Validate`.
- Outside providers or a capability registry.

## Anti-goals

- Two ways to write an endpoint. Hand-written `cqrs.Query`/`Command` literals stay as the runtime
  the generated code calls, but the guides and the skill never show an app writing them.
- A mismatch found only when the app runs, where the compiler could have found it.

## The contract file

`internal/items/items.contract.json` (its package is the directory's Go package):

```json
{
  "permissions": {
    "items.read": "See the team's items",
    "items.write": "Add, change and remove items"
  },
  "types": {
    "ItemRow": {
      "id": "id", "title": "text", "day": "date", "at": "time?",
      "assigneeNames": "text[]", "status": { "choice": ["Open", "Done"] }, "version": "integer"
    },
    "Added": { "id": "id" }
  },
  "queries": {
    "items": {
      "permission": "items.read", "dependsOn": ["itemsChanged"],
      "args": { "when": { "choice": ["all", "overdue", "today", "week"], "optional": true }, "from": "date?" },
      "row": "ItemRow", "sorts": ["DAY", "TITLE", "ASSIGNEE"], "defaultSort": "DAY", "search": true
    }
  },
  "lookups": {
    "item": { "permission": "items.read", "dependsOn": ["itemsChanged"], "args": { "id": "id" }, "result": "Detail" }
  },
  "commands": {
    "addItem": {
      "permission": "items.write", "emits": ["itemsChanged"],
      "input": { "title": "text", "day": "date?" }, "result": "Added",
      "activity": { "type": "item.added", "text": "Added {input.title}", "anchor": "result.id" }
    }
  }
}
```

### Types

A field's type is a string, or an object for a choice:

| Contract | Means | Go (args, clean input) | Go (result) | TypeScript |
| --- | --- | --- | --- | --- |
| `text` | a string | `string` | `string` | `string` |
| `integer` | a whole number | `int64` | `int64` | `number` |
| `number` | a decimal | `float64` | `float64` | `number` |
| `boolean` | yes or no | `bool` | `bool` | `boolean` |
| `id` | a UUID | `uuid.UUID` | `uuid.UUID` | `string` |
| `date` | a day, `2026-11-24` | `time.Time` (midnight UTC) | `string` | `string` |
| `time` | a time of day, `10:30` | `string` (checked `HH:mm`) | `string` | `string` |
| `moment` | an instant with its zone | `time.Time` | `time.Time` | `string` |
| `{ "choice": [...] }` | one of the words | a generated string type with constants | the same | a union of the words |
| `Name` | a named type from `types` | the struct | the struct | the interface |

`?` makes a field optional (a pointer in Go, `| null` in TypeScript); `[]` makes a list (`text[]`,
`ItemRow[]`; a list is never null, an absent list is empty). A choice is optional with
`"optional": true`. Named types are PascalCase; inline objects are not allowed, so every generated
type has a name. *(My calls: the date/time split follows what Roux The Day does today, where views
format a day as text; a roux date type can replace the strings later.)*

Args take only scalar types (`text`, `integer`, `boolean`, `id`, `date`, `time`, a choice), each
optional or not: they arrive as query parameters. A bad value is a `400` on that parameter, a
missing required one too, and an unknown parameter as today.

### Endpoints

- A **query** is paged: `row` names its row type; `sorts` are its `sortBy` words (UPPER_CASE) and
  `defaultSort` one of them; `search: true` if it takes a search. The generated `ItemsSort` type and
  its constants (`ItemsSortDay`) key the app's `page.New` paginator, so a misspelt sort does not
  compile.
- A **lookup** is one value: `result` names its type (or a list, `Member[]`).
- A **command** has `input` (fields, inline, which become the command's named input type
  `AddItem`), `result` (a type name), `emits`, and optionally `activity`.
- Every endpoint has a `permission` the contract declares (or roux's, `users.read`), and events are
  camelCase words; names are unique across the app (the generator checks every contract together).

### Activity

`activity.type` is the record's stored type code (lower dotted, never renamed once stored);
`activity.text` is its sentence with placeholders `{input.x}` and `{result.y}` naming scalar fields;
`activity.anchor` is the `id` field it is anchored to (`input.id` or `result.id`); `activity.related`
optionally lists `id` or `id[]` fields it is related to. The generator makes a struct named from the
type (`item.added` is `ItemAdded`) with one field per placeholder, registers its sentence so the log
renders it when read, and the generated command appends it after `Run` succeeds, in the same
transaction, then also emits `activityRecorded`, the event a history or feed depends on. Changing the
placeholders is a new type; the generator refuses a changed placeholder set under an old type only
if a stored list says so *(deferred: project 1 documents the rule; enforcing it needs a record of
types already stored)*.

## What the generator writes (Go)

For `items.contract.json`, `internal/items/contract.gen.go`, package `items`:

- `const ItemsRead = "items.read"`, … (permission constants, from the names: `items.write.any` is
  `ItemsWriteAny`); `const ItemsChanged = "itemsChanged"` (events).
- The named types with `json` tags; each command's clean input type (`AddItem`, fields as in the
  table) and its wire twin (`addItemWire`, every field a pointer or string, as JSON arrives).
- Each query's args type (`ItemsArgs`), sort type, and each activity struct.
- ```go
  type Handlers interface {
      Items(ctx context.Context, db page.Querier, caller *authn.Principal, req page.Request, search string, args ItemsArgs) (page.Page[ItemRow], error)
      Item(ctx context.Context, db page.Querier, caller *authn.Principal, args ItemArgs) (Detail, error)
      AddItem(ctx context.Context, tx pgx.Tx, caller *authn.Principal, in AddItem) (Added, error)
      Now() time.Time // only when a command records activity
  }
  func Endpoints(h Handlers) []cqrs.Endpoint
  ```
  A query without `search` has no `search` parameter.
- The agent writes, by hand, `func (in AddItem) Validate() (AddItem, error)` for each command: the
  rules beyond the shape (trim, length, a day in range). The generated wire type's `Validate` first
  checks the shape (required members, ids, dates, times, choices: field violations named by JSON
  member, all at once), converts to the clean type, and then calls it. A command without it does
  not compile.
- `cqrs` keeps its runtime unchanged; `Endpoints` builds `cqrs.Query`, `cqrs.Lookup` and
  `cqrs.Command` values. A query's or lookup's `A` is a generated wire args struct (query-tagged
  strings, `oneof` for a choice, as today); the generated `Run` parses it into the typed args
  (`ItemsArgs`) and calls the handler. A command's `I` is the wire input, whose `Validate` returns
  itself carrying the clean input in an unexported field, the pattern Roux The Day uses today.

The app's `modules.go` mounts `cqrs.Mount(k, items.Endpoints(items.Service{...})...)` as today.

## What the generator writes (TypeScript)

`frontend/src/contract.gen.ts`, the same shape as today's (interfaces, `Queries`, `Commands`,
`contract`), now from every contract file at once and with nothing from reflection; and
`frontend/src/permissions.gen.ts` from the contracts' permissions plus roux's own, as
`rouxtest.PermissionsFile` writes today. `rouxtest.ContractFile` and `cqrs.TypeScript` are removed.

## The command

`go tool roux generate` (module `github.com/jwcarman/roux/cmd/roux`, declared with `tool` in the
app's `go.mod`; `make generate` runs it) finds every `*.contract.json` under the module, checks them
all (unknown keys, types, a permission or event no contract declares, duplicate names, an activity
placeholder that is not a scalar field), and writes the files, reporting each refusal with the file,
the endpoint and the fix. `go tool roux generate -check` writes nothing and exits non-zero naming
each stale file; the app's `cmd/server` test runs the check, so `make check` fails on a stale file
and says to run `make generate`.

## Settled after the builder check (my calls)

- **Activity storage is unchanged:** no migration. `activity.Append` still stores the sentence
  (the fallback, and what existing rows have), and the details JSON as now. `activity.Register[A]()`
  records a type's renderer; History and Feed render a registered type's sentence from its stored
  details, and show the stored sentence for any other type (all rows written before, roux's own
  `user.*`). The `Activity` interface stays; generated structs implement it, and the generated file
  registers each in an `init`. A row whose details no longer decode shows its stored sentence.
- **The command** is `cmd/roux` in roux's module. The template and Roux The Day already `replace`
  roux with the local source, so `go tool roux` builds from it; `check-recipe.sh` does the same.
- **The check** is a test helper: `rouxtest.Generated(t, root)` fails naming each stale file and
  `make generate`. The generator lives in `internal/contract`, used by both `cmd/roux` and rouxtest,
  so no new exported package is added. `rouxtest.ContractFile`, `rouxtest.PermissionsFile` and
  `cqrs.TypeScript` are removed (pre-1.0; the changelog says so).
- **Shape errors** are the problem shape forms already read: `problem.Validation` with one
  violation per JSON member or parameter, all at once, using roux's words (`problem.MustNotBeBlank`
  for a missing required value, `problem.InvalidValue` for a bad one, the choice's words for a
  choice). An optional value that is absent is nil; a required one absent is a violation.
- **Names:** a missing named type, permission or event is a refusal. Every query and lookup gets an
  args type `<Name>Args` (PascalCase of the endpoint; `NoArgs` when it takes none); args are scalar
  only.
- **roux's types** may be named in a contract with their package: `users.Member` (TypeScript
  `Member`). Only `users.Member` is allowed in project 1.
- **Result types are wire types.** The app maps its own database rows (with `db` tags) to them, as
  Roux The Day maps `Row` to `ItemRow` today.
- **Scope:** one pass moves Roux The Day, the template, the recipe (`check-recipe.sh`), the guides
  and the skill; the changelog's Unreleased and both upgrading guides get the change. No release.

## Constraints

- Go 1.27, roux's module at the repo root; the template and Roux The Day are separate modules.
- Every gate stays green: `make check`, roux-web's six gates, the template's and Roux The Day's,
  `check-guides.mjs`, `check-recipe.sh`, Roux The Day's `make e2e`.
- No warnings suppressed, no star imports, no license headers; deterministic tests.
- The guides and the skill change together.

## Left to the builder

The generator's internal structure; the exact error texts (each naming cause and fix); how the
generated code is formatted (it runs through `go/format`); the TypeScript output's ordering (sorted
by name, as today).

## Known residue

- A paginator missing one of the contract's sorts is found when that sort is asked for (a test of
  each sort, which the skill tells the agent to write), not at compile time: `page.New` takes a map.
- Activity types are not yet checked against types already stored.

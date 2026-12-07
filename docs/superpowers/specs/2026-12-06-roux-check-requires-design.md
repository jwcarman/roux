# roux requires: a surface's verdict, and what it requires of the contracts

Status: draft for James's approval (2026-12-06); Fabio's session confirmed it fits its flow, and
its four asks are folded in (`optional` defined, `readTwoWays`, a command's fields, one worked example).
Ships in 0.20.0 with the `data` block and `roux check` for surfaces.

## Intent

Fabio's flow (its answer, 2026-12-06): the designer draws a feature's screens with invented example
data; then, before the owner sees them, Fabio's architect writes the feature's contract in a copy of
main; then `roux generate` and `roux check --json` run, and the owner sees only screens the check
passes. No one declares records or fields before the screens exist; later features read earlier
features' contracts.

Three readers, three questions:

| Reader | Question | Today |
| --- | --- | --- |
| Designer | Is my surface right on its own terms? | `roux check` fails on the contract's problems too, which it can't fix |
| Architect | What must the contract supply, and what exists already? | nothing; it reads surfaces and contract files itself |
| Gate (Fabio, CI, a builder finishing) | Is the app right? | `roux check` |

The designer can't write the contract (it doesn't know permissions, business rules, fields no screen
shows). But its surfaces say exactly what the contract must supply, and roux holds the rest of roux's
side: the contracts that exist, the permissions and roles. `go tool roux requires` answers the first
two questions in one run; `roux check` stays the gate. The business side (the charter, the owner's
decisions, the feature's ask) is Fabio's, which its blueprint already hands the architect.

## Goals

- The designer gets a verdict on only what it can fix, and exit 0 means its part is done.
- The architect gets, in one call, what the surfaces require and everything roux knows that bears on it.
- `roux check` is unchanged: the whole app's verdict.

## Non-goals

- Writing a contract, or a draft of one. The architect writes it.
- The business side of the contract (permissions per query, rules, allowed values): Fabio's.
- Requirements inside `roux check`'s report. Each command answers one question.

## Approaches

1. **A second command, `roux requires` (chosen).** The designer's verdict and the architect's to-do
   list are the same derivation (requirements can't be read off a broken surface), and neither belongs
   in the gate's report. A name an agent guesses for "what does the contract need".
2. `requires` as a section of `roux check --json`. Rejected: the gate's readers pay for a to-do list
   they didn't ask for, an agent wouldn't look for it there, and the designer still has no verdict it
   can act on.
3. Derive a draft contract. Rejected: it would hold only what screens show, with guessed permissions,
   and invite treating a guess as the contract.

## The command

`go tool roux requires [--json]` checks every surface under `frontend/src` on its own terms, then
reports what they require of the contracts.

- **Exit 1** when a surface is wrong on its own terms, with those findings only: `propNotAllowed`,
  a2ui-surface-schema's codes (`undeclaredProp`, `conflictingTypes`, ...), `noData`, `dataKind`,
  `unnamedPath`, `argsOfNotQuery`, `readTwoWays` (below), the rule-list codes, `notJson`, `notASurface`, plus `noRouxWeb`
  and `surfaceCheckFailed`. Never a finding about the contracts (`unknownQuery`, `unknownCommand`,
  `missingField`, `wrongType`, `draftOfNotRecord`): those are the architect's, and `roux check`'s.
- **Exit 0** with the requirements. A surface with findings adds none.
- Stale generated files don't matter: it reads the contract files, not `contract.gen.json`.

### `--json`

```json
{
  "version": 1,
  "findings": [],
  "requires": [
    {
      "kind": "query",
      "name": "customers",
      "files": ["frontend/src/customers/customers.surface.json"],
      "fields": [
        { "path": "data/*/id", "types": ["text"] },
        { "path": "data/*/name", "types": ["text"] },
        { "path": "data/*/email", "types": ["text"], "optional": true },
        { "path": "pagination/totalElementCount", "types": ["number"] }
      ],
      "declared": {
        "file": "features/customers/customers.contract.json",
        "declaration": { "...": "the query's entry, as the contract file writes it" },
        "types": { "CustomerRow": { "...": "each type it names, as written" } }
      },
      "missing": ["data/*/email"]
    },
    {
      "kind": "command",
      "name": "addCustomer",
      "files": ["frontend/src/customers/customers.surface.json"],
      "fields": [
        { "path": "name", "types": ["text"] },
        { "path": "phone", "types": ["text"] }
      ],
      "declared": null,
      "missing": []
    }
  ],
  "app": {
    "roles": [{ "id": "superadmin", "name": "Owner", "grants": ["customers.read", "..."] }],
    "permissions": [{ "name": "customers.read", "file": "features/customers/customers.contract.json" }]
  }
}
```

- **One requirement per kind and name**, merged across every surface naming it (`files` sorted).
  Order: by kind (query, lookup, args, command), then name.
- **Kinds.**
  - `query`: a `{"query": n}` key read as a page (`data/*/...`, `pagination/...`).
  - `lookup`: a `{"query": n}` key read as one record, or one a `{"draft": ...}` copies.
  - `args`: an `{"argsOf": k}` key, named by the query under `k`. A paged query's page args
    (pageIndex, pageSize, search, sortBy, sortDirection) are not listed.
  - `command`: a `{"sends": c}` key, plus the context of each event that sends `c`.
  - A draft's fields add to its lookup's requirement. `local` and `url` require nothing.
  - A name read as two kinds (a page on one surface, one record on another) is a finding, not two
    requirements: `readTwoWays`, naming both surfaces and how each reads it; fix: read it one way, or
    name another query. The architect never gets contradictory to-dos.
- **Fields**: every leaf the surfaces read or send, as a path relative to the requirement, sorted.
  `types` are the kinds the prop takes: `text`, `number`, `boolean`, `date`, `money`, `list`,
  `object`; `[]` when it takes any value; two surfaces reading a field as different kinds give the
  union. `optional` (only when true): every surface that reads the field shows it when present and
  gets along without it (a Select option's description), so **the contract may leave it out**. A field
  any surface requires is never optional.
- **A command's fields** are its input: the fields of its `{"sends": c}` key the form edits, plus each
  field the context of an event sending `c` carries (`{"name": "addCustomer", "context": {"customerId":
  {"@path": "/customer/id"}}}` adds `customerId`, typed as the path it reads). All of them are the
  command's input.
- **`declared`**: `null` when no contract declares the name. Otherwise the contract file, the entry as
  written there (what the architect edits), and the definition of each type it names, as written.
- **`missing`**: fields the declaration lacks; empty when not declared (all of it is to do). A field
  declared with another type is not listed: `roux check` reports it as `wrongType`.
- **`app`**: app.json's roles with their grants, and every declared permission with its contract file,
  so the architect names permissions that exist or adds them in the right place.

### Text

People and builders at a terminal get the same, as a to-do list:

```
surfaces are right. The contracts must supply:
  query customers (features/customers/customers.contract.json): add data/*/email (text)
  command addCustomer (not declared): name (text), phone (text)
```

With findings, they print as `roux check` prints its surface section, and nothing else.

## The flow (docs)

1. The designer draws the surfaces, each with `data`; `go tool roux requires` until exit 0.
2. The architect writes or extends the contract from its output, plus the business context.
3. `go tool roux generate`, then `go tool roux check` until clean. A contract finding goes back to
   step 2; a surface finding to step 1.

The surfaces guide, the features guide and the skill's surfaces and feature cards gain this flow, and
one complete worked example, built by CI (`check-recipe`): a customers list with search and an add
form, from the surface (with `data`) through `roux requires --json`'s output to the contract entries
written from it (the `customers` query with its row type and a `search` arg, the `addCustomer`
command), with `optional` and a command's event context shown. Fabio's architect prompt points at
this example. CHANGELOG for 0.20.0.

## What stays as it is

- `roux check [--json]`, its report (version 2) and its findings.
- `data` is required: it is how the designer names what the contract must supply.
- `roux-surface-types` keeps its modes for the front end; how `requires` gets the derived schema from
  roux-web (a new bin flag, or a field of its `--json`) is the builder's call.

## Left to the builder

Where the merge lives; how the derived schema survives a surface whose contract check fails (wanted
precisely then); reading a declaration as written from the contract file (Go's contract loader has it).

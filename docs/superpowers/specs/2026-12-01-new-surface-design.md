# `roux new surface`: a page scaffolded from the contract

## Why

Every new page is written out by hand: the surface JSON, the binding, the route with its permission
and its test, and a nav entry. Most of it repeats what the contract already says (a query's columns
and sorts, a command's input kinds, a lookup's record, the permissions). Northside's FINDINGS name
it the most repeated cost; agents slip in the same places each time (a pager path left out, a
Cancel button written by hand, a field the submit doesn't send, a draft filled with `local(...)`).

roux is judged by whether an agent gets a page right the first time, cheaply. A scaffold that writes
the conventional shell, already passing every gate, turns composing from memory into reshaping a
working page. It is measured (turns, time, cost to a green build with and without it), not claimed.

## Goals

- One command writes a list page or a detail page for an existing contract, passing the app's gates
  (`npm run surfaces:check`, lint, typecheck, the route's test) once `npm run surfaces` has run.
- It writes roux's conventions only: the shapes the guides and skill already name.
- Its refusals name the cause and the fix, as `roux generate`'s do.

## Non-goals

- Keeping pages up to date. The output is the app's own code from the first write; `roux generate`
  never touches it. Change the contract later, and the compile errors say what to change.
- Layout taste: which columns matter, how fields group, a dashboard. The agent reshapes.
- Go code. The service, handlers and SQL stay the app's own.
- Pages that aren't a list or one record (a calendar, a dashboard, a wizard).

## Anti-goals

- A second way to make a page. The guides and skill teach one way: scaffold, then reshape. Hand-
  writing a page stays possible (it's the same files), but the docs start from the scaffold.
- Output that needs fixing before it passes the gates. A scaffold that doesn't compile is worse
  than none.
- Editing a file the app already has. It refuses, naming the file.

## Approaches

1. **A Go subcommand, `roux new surface`** (chosen). Beside `roux generate`, reusing its contract
   reader (every query's row and sorts, each lookup's record, each command's input kinds and
   permission). One tool agents already call; errors in the generator's words.
2. An npm bin in roux-web beside `roux-surface-types`. `contract.gen.ts` carries types, not data,
   so the generator would have to write a second, data copy of the contract to read. Rejected.
3. Surface JSON only. Cheaper, but the binding and route are where agents slip most. Rejected.

James picked option B (list and detail pages) and approach 1.

## The command

Run from the app's module, like `roux generate` (`go tool roux new surface ...`; the Makefile gains
nothing, since each run names its own page):

```
roux new surface <route> --query <query> [--command <command>]    # a list page
roux new surface <route> --lookup <lookup> [--command <command>]  # a record's page
```

- `<route>` is the page's path: `/customers`, `/customers/$customerId`. It decides the route file
  (`frontend/src/routes/_signedIn/customers/index.tsx`, `.../customers/$customerId.tsx`).
- `--query` or `--lookup`, exactly one: what the page shows. Naming a lookup with `--query`, or the
  reverse, is refused naming the right flag.
- `--command`, optional: a list page's add, or a record page's edit.
- The feature is the one whose contract declares the query or lookup; its front-end folder is
  `frontend/src/<feature>/` (the contract's directory name under `internal/`).

It writes, refusing up front (before writing anything) if any exists:

| File | List | Record |
|---|---|---|
| `frontend/src/<feature>/<name>.surface.json` | ✓ | ✓ |
| `frontend/src/<feature>/<name>.binding.ts` | ✓ | ✓ |
| the route file | ✓ | ✓ |
| the route's test (`-index.test.tsx`, `-$customerId.test.tsx`) | ✓ | ✓ |

`<name>` is the query's or lookup's name (`customers`, `customer`). Then it prints what's next, in
order: `cd frontend && npm run surfaces`, the nav entry to add for a list page (printed, not written:
`nav.ts` is the app's file, and an entry is a choice of label, icon and order), and the gates.

## A list page (`--query`)

- **Header Row** (`justify: spaceBetween`): a Heading from the query's name in words ("Customers"),
  and with `--command` the add Dialog (`label` "New customer", `title` "Add a customer", the singular
  being the command's name less its verb: `addCustomer` → customer).
- **Search**: a Form with a search InputField on `/<name>Args/search`, when the query has `search`.
- **DataTable** on `/<name>`, with `pageIndex`, `sortBy`, `sortDirection` on `/<name>Args/...`.
  Columns: every scalar field of the row but `id` and `version`, in the row's order, labelled in
  words (`propertyCount` → "Property count"). Format by kind: money → `money`, date → `date`,
  moment → `dateTime`, integer and number → `number`, boolean → `boolean`, choice → `badge`,
  delivery → `delivery`; text, email, phone as text. A column is sortable when one of the query's
  sorts is its name in UPPER_CASE (`NAME` ↔ `name`). Lists and objects in the row are left out.
- **Args**: `local({ search?, pageIndex: 0, sortBy: <defaultSort>, sortDirection: "ASC" })`. A query
  arg named like a route `$param` is `param(...)`; an optional arg (a filter, like the recipe's `colour`) is left out for the agent to bind while reshaping; any other arg is refused naming it ("the
  properties query takes customerId, which the route /properties doesn't have: use a route with
  $customerId, or scaffold it on that record's page").
- **The add form** (with `--command`): a Form in the Dialog, one field per input, in order, on
  `/draft/<input>`; the solid Button "Add" sends each. Fields by kind: text, email, phone →
  InputField (`type` email or tel); integer, number → NumberField; money → MoneyField; date →
  InputField `type: date`; time → InputField `type: time`; moment → DateTimeField; boolean →
  CheckboxField; choice → SelectField with the choice's values; a text list → MultiSelectField.
  An input named like a route `$param` comes from the route in the binding's build, not a field.
  An `id` input that isn't a route param is refused: "addEstimate's propertyId is an id the page
  can't offer without a choices lookup: draw its SelectField after scaffolding, or scaffold without
  --command". The draft's first value holds each field's empty value; `onSuccess` resets it and
  toasts "Customer added".

## A record's page (`--lookup`)

- The route has exactly one `$param`, and the lookup takes exactly one `id` arg: it is
  `param("<param>")`. Anything else is refused naming both.
- **Heading** bound to the record's `name` or `title` field when it has one; else the lookup's
  name in words.
- **A Card "Details"** with a DataList on `/<name>` of every scalar field but `id` and `version`,
  formatted as a list's columns are.
- **With `--command`** (an edit): the command must take `id` and `version`; it is refused otherwise
  ("editCustomer doesn't take version: a record's edit sends the version it was loaded at; add
  \"version\": \"integer\" to its input"). The Card's `actions` hold a Dialog (`label` "Edit",
  `title` "Edit <singular>", `adds: false`, `variant: outline`) whose Form edits
  `<name>Draft: draft(query("<lookup>", { id: param(...) }))`: a field per input but `id` and
  `version`, by kind as above, each of which the record must hold (an input the record lacks is
  refused, naming it: the draft is a copy of the record). Save sends the fields and
  `/<name>Draft/version`; the build adds `id` from the route; `onSuccess` toasts "<Singular> saved".
- The route's permission is the lookup's.

## The route and its test

- The route: `createFileRoute`, `beforeLoad: requirePermission(context.me, <PERMISSION>)` with the
  query's or lookup's permission from `permissions.gen.ts`, `<Surface surface binding />`. As
  Northside's are.
- The test, the app's `renderRoute` over msw:
  - list: one row whose fields are example values by kind, answered for the query; it finds the
    row's first text column, and checks the query was asked for page 0 at the default sort.
  - with an add: opens the Dialog, fills each field with a valid value by kind, saves, and checks
    the command's body.
  - record: the lookup answered with one record; finds the heading; with an edit, opens the Dialog,
    saves unchanged, and checks the body carries `id` from the route and the record's `version`.

  The example values come from the field's kind and rules (a text within its max, an email,
  `"12.50"` for money, `2026-01-15` for a date), so the test passes as written. It is a start the
  agent extends, never a fixture that must not change.

## Settled after the builder check (my calls, for James to check)

- **Every query pages** (cqrs gives each a page). A query with no `sorts` (a fixed order) gets the
  args and DataTable bindings the catalog requires of a fixed-order table today, whatever those
  are; the builder reads the catalog's rule rather than inventing one. No `search`, no search Form.
  The test checks page 0, and the default sort only when there is one.
- **Edit inputs match the record by name.** Kinds needn't be equal (an input `email?` edits a record
  `text?`): the binding's types and the command's rules already judge them. An input the record
  lacks is refused, naming it. The edit covers the whole record in the Details card; Northside's
  Contact card is the same shape, a record whose card is all of it.
- **`id` fields other than `id`** (`customerId`, `plumberId`) are left out of columns and DataLists:
  a raw UUID means nothing to a person. An `id` input is refused as the add form's is.
- **Two route shapes only**: `/<things>` (a list) and `/<things>/$<param>` (a record). A deeper
  route is refused: child records are a Card on their parent's page (the guides' convention), so
  "scaffold it on that record's page" means adding the child table there by hand. The list's file is
  `routes/_signedIn/<things>/index.tsx` with `-index.test.tsx`; the record's `$<param>.tsx` with
  `-$<param>.test.tsx`.
- **Names**: a list is named for its query, a record page for its lookup, so they don't collide. A
  second page from the same query is refused (the files exist); copy and rename by hand.
- **Apps are template-made**: `_signedIn`, `testing/route.ts`'s `renderRoute`, `permissions.gen.ts`
  and `surfaces.ts` are where the template puts them; no fallbacks.
- **The command's permission isn't checked on the page**: a person without it sees the Add or Edit
  button and the server refuses (403, toasted), the surfaces guide's known limit. The test signs in
  with both permissions.
- **Example values** in the test: a scalar by kind and rules; a row's lists and objects (and a named
  type from another feature) get an empty list or are left out where optional; the generated
  TypeScript type makes a missing one a compile error, never a silent gap.
- **Proof** reuses `check-recipe.sh`'s copy of the template and its recipe feature (its contract,
  `roux generate`, migrations already there): scaffold a list and a record page, `npm run
  surfaces`, run the front end's gates. No new fixture app.

## What's left to the builder

- Wording of refusals beyond those above, in the generator's voice.
- How the Go side composes the JSON and TypeScript (templates or builders); output must be
  prettier-clean and match the files' existing style, so `format:check` passes untouched.
- Choosing example values per kind that pass every rule helper.

## Proof

- Go tests over the template-shaped fixtures: each flag combination, each refusal's message.
- CI: `check-recipe.sh` (or a sibling) scaffolds a list and a record page into a copy of the
  template with a small feature's contract, runs `npm run surfaces`, and runs the front end's
  gates. That is "passes the gates" proven.
- Docs: the surfaces guide and the skill start a page with the command; the recipe uses it.
- Later, an eval: an agent adding a page with and without the command (turns, time, cost).

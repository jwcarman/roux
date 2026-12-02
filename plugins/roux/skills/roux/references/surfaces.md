# Surfaces: a feature's pages

A page is a **surface**: A2UI JSON drawn from roux's catalog (`<id>.surface.json`), its types
generated from it (`<id>.surface.gen.ts`), and a binding (`<id>.binding.ts`) that fills each path
from a `cqrs` query or a local value and runs a command or goes to a page for each event.
`<Surface>` renders it in a route. A page starts from the feature's contract (`feature.md` built the
server).

## Starting a page

The `labels` feature of `feature.md`: a list and a record page, then the nav entry.

### 1. The pages: `go tool roux new surface`

Never draw a list or a record page by hand: `roux new surface` writes each from the contract (a
DataTable over the query with an add Dialog; a record's Details card with its edit Dialog), with its
route and its route test. Then generate the surfaces' types:

<!-- run: . -->
```bash
go tool roux new surface /labels --query labels --command addLabel
go tool roux new surface '/labels/$labelId' --lookup label --command editLabel
```

<!-- run: frontend -->
```bash
npm run surfaces
```

- `/labels` (`--query`, its add command optional) writes `frontend/src/labels/labels.surface.json`,
  `labels.binding.ts`, the route `frontend/src/routes/_signedIn/labels/index.tsx` and its test
  `-index.test.tsx`. `'/labels/$labelId'` (`--lookup`, its edit command optional) writes
  `label.surface.json`, `label.binding.ts`, `$labelId.tsx` and `-$labelId.test.tsx`. Quote a route
  with a `$`.
- It refuses what it can't draw, naming the fix (a query with no sorts, a query arg the route
  doesn't have: that list is a Card on its parent's page; an edit without `version`; a file that
  exists). It never overwrites.
- The files are the app's from then on: edit them like any other, and run `npm run surfaces` after
  every change to a surface's JSON. A component or prop the generated page doesn't have:
  `components.md`.
- The route tests answer with MSW (`server.use`), never by mocking roux; coverage is 100%, so add a
  test for each event you add (`screen-tests.md`).

### 2. The nav entry

`frontend/src/shell/nav.ts`, one more entry (`icon` from `react-icons/lu` only; `permission` the
one the route checks):

<!-- fragment: nav -->
```ts
import { LuHouse, LuPalette, LuTag, LuUsers } from "react-icons/lu"; // LuTag added to nav.ts's one icon import

{
  label: "Labels",
  to: "/labels",
  icon: LuTag,
  permission: "labels.read",
  description: "The tags an item can carry.",
},
```

## Rules

- The JSON is the screen; TypeScript only binds it. Never write a feature screen, form or list in
  React. When the catalog can't draw something, it needs a new primitive in roux-web
  (`a2ui-catalog.md`): tell the user the screen waits on it.
- Never edit `*.surface.gen.ts`: `npm run surfaces` (no arguments: it finds every surface under
  `src/`) rewrites it, and `npm run surfaces:check` fails naming a stale one.
- Define each binding at module level (`export const labelsBinding = bind(...)`): one made in render
  is new each render and restarts the surface.
- Top-level paths are the surface's data, one per source: the query's page (`/labels`), its args
  (`/labelsArgs`), a form's draft (`/draft`). Every bound path starts with `/`; list a Column's or
  Row's children by id.
- A form's fields carry no rules: the Form's solid Button's `context` sends each field's path as one
  of the command's inputs, and the field takes that input's rule from the contract (`forms.md`).
- Moving between pages is in the binding: an event that only goes somewhere is `navigate("/route")`;
  a command that ends somewhere ends `onSuccess` with `{ navigate: "/route" }`.
- Never page, sort or filter a list in the browser: the query does (`lists.md`).

## Names

- From `@jwcarman/roux-web/surface`:
  - `surfaces<Queries, Commands>(contract)` → `{ bind }`, made once in `src/surfaces.ts` from
    `contract.gen.ts` (`contract` is a `ContractEvents`: each query's `kind` and `dependsOn`, each
    command's `emits`).
  - `bind<XSurfaceData, XSurfaceEvents>(({ d, query, local, url, draft, command, navigate, none }) => ({ data, events }))`
    → a `Binding`. `d` is the surface's data as typed paths (a `Ref`): `d.labelsArgs.colour` is
    `/labelsArgs/colour`.
  - `data`: every top-level path is `query(name, args?)` (args are values or `d` paths),
    `local(initial)`, or `url(param, initial)`: text kept in the URL's `?param=` (a change is a new
    history entry; Back undoes it; at `initial` it is left out). Use `url` for what a shared link
    or a refresh should keep: a calendar's date and view. A detail page's arg is `param("customerId")`,
    the route's `$customerId` (a text arg only; a route without it is refused at render, naming the fix).
    `draft(query(name, args))` (a `DraftSource`): a copy of a record a lookup answers, for a Form
    that edits it ("Editing a record" below).
  - `events`: every event is `command(name, (context, route) => input, { onSuccess? })` (`route`:
    the page's `$params` by name; a detail page's command reads `route.customerId`, never a
    context path to the record's id),
    `navigate(to)` (goes to that page; no command) or `none()` (bound later; clicking it says so).
    The server's field problems show under the fields that send them; there is no errors path.
    `onSuccess` steps, in order: `{ reset: d.x }` (back to its `local` value; a draft to a fresh copy of its record), `{ set: d.x, value }`,
    `{ toast: "..." }`, and last, if at all, `{ navigate: to }`.
  - `to` is a route of the app's router (`"/customers"`). One with `$params` takes `params` from the
    command's result, in `onSuccess` only: `{ navigate: "/customers/$customerId", params: (added) =>
    ({ customerId: added.id }) }`. A route that doesn't exist, a wrong param, a result field the
    command doesn't answer, or a step after `navigate` doesn't compile.
  - `<Surface surface={json} binding={binding} />`: renders it, in a route's `component`.
  - `IsoDate`, `Money`, `Pagination`: the value types the generated files name.
  - `surfaceComponents`: the catalog's React implementation (`Catalog<ReactCatalogComponent>`).
- From `@jwcarman/roux-web/a2ui`: `SurfaceJson` (`{ id, components }`), `SurfaceComponent`
  (`{ id, component, ...props }`), `surfaceTypes(surface, defs)` (the generated text; a path used
  as two types throws), `runSurfaceTypes(args, io)` with `SurfaceTypesIo` (the bin's logic).
- The bin: `roux-surface-types <file.surface.json>...` writes each `<id>.surface.gen.ts`
  (`<Id>SurfaceData`, `<Id>SurfaceEvents`); `--check` writes nothing and exits 1 naming each stale
  file. The app's scripts: `npm run surfaces`, `npm run surfaces:check`.

A prop is bound with `{ "@path": "/draft/name" }`; a button's action is
`{ "event": { "name": "addLabel", "context": { "name": { "@path": "/draft/name" } } } }`, and the
context is what the event carries to its command's `build`.

What the runtime does that shapes the code: a command's field problems show under the fields that
send them, and any other refusal is a toast (a `409` too), the form keeping what was typed; a
command sends an `Idempotency-Key`, so a retry after a lost answer can't add twice; after a command,
the queries that depend on its events refetch, then `onSuccess` runs in order.

## A table

- Every `DataTable` binds `pageIndex`, `sortBy` and `sortDirection` to `/<rows>Args/...`, `local`
  starts them, and its query reads the same three: `query("items", { pageIndex:
  d.itemsArgs.pageIndex, sortBy: d.itemsArgs.sortBy, sortDirection: d.itemsArgs.sortDirection })`.
  A change to an arg refetches; any change but the page's sends the page back to 0.
- A column's `sort` is one of the contract query's `sorts`; a column without one isn't sortable.
- A list whose records have a page links its first column there (`link: {to, params}`): a click
  anywhere on a row opens it.
- Search: an `InputField` bound to `/<x>Args/search`, read into the query's `search`. A filter: a
  `SelectField` bound to `/<x>Args/<arg>`, its values spelled as the arg's choice, `""` for "any".
- Column formats, the table's JSON, a count above it: `components.md`.

## Dialogs and row actions

- A list's add Form goes in a `Dialog` (`label` "New customer", `title`, `children: ["addForm"]`) in
  the header Row beside the Heading. It closes when its command succeeds and stays open on a
  refusal; it adds its own Cancel, so write none.
- A record page shows the record in a `DataList` in a Card, its child records in a DataTable in
  another Card; the Dialog that adds a child goes in that Card's `actions`.
- A record's commands on its page are Buttons (a Dialog when they need a Form) with `when` bound to
  the record's `can...` field, so they show only when the server would allow them. A Dialog that
  changes the record on its page takes `"adds": false`; one solid action per page, the others
  `"variant": "outline"`.
- **A row's commands are the DataTable's `actions`**: `{label, event, context: {key: field}, when?}`,
  bound with `command(...)`; `when` is a yes-or-no row field (`canComplete`). A row sends each field
  as it holds it, its `version` a number: `context: {id: "id", version: "version"}` runs a versioned
  command (`completeJob`) from the table. Don't build a record page just to get the version.

## Editing a record

- A Form that changes a record edits `xDraft: draft(query("x", { id: param("xId") }))`, the lookup the
  page shows it from: never a `local(...)` filled by hand.
- The Form goes in a Dialog with `"adds": false` in the record Card's `actions` (`label` "Edit"); its
  fields are bound under the draft (`/customerDraft/name`); its solid Button's context sends each
  field and `"version": {"@path": "/customerDraft/version"}`.
- The draft is copied when the record comes, each time its Dialog opens, and on
  `{ reset: d.xDraft }`; a refetch leaves what is typed alone. A record lacking a field the draft
  holds doesn't compile, naming it.

## Adding a field to a page

After the contract and the server (`feature.md`, "Add a field to an existing feature"): the field in
the form (`forms.md` for its kind) and its member in the solid Button's `context`, the column in the
table; `npm run surfaces`. Then the route test: the body it expects, and each MSW answer gets the
field.

## Pitfalls

- A query answer lacking a field the surface shows, a path or event missing from the binding, a
  command input missing a member: `npm run build` fails at the binding's line. Fix the binding, the
  surface or the contract, then regenerate (`make generate`, `npm run surfaces`).
- A misspelled prop passes A2UI's validation and draws nothing: copy props from `components.md`.
- One path used as two types: `npm run surfaces` refuses, naming the path and both uses.
- Two fields with one label on a surface: tests that find by label fail.
- A table's query that doesn't read `pageIndex`, `sortBy` or `sortDirection`: `<Surface>` throws on
  render, naming the arg to pass.
- A filter option spelled differently from the arg's choice: choosing it is a `400`.

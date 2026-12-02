# Surfaces: a feature's screens

An app's feature screens are **surfaces**: A2UI JSON drawn only from roux's catalog
(`<id>.surface.json`), its types generated from it (`<id>.surface.gen.ts`), and a binding written
in TypeScript (`<id>.binding.ts`) that fills each path from a `cqrs` query or a local value and, for
each event, runs a `cqrs` command or goes to another page. `<Surface>` renders it. React is written
only for catalog primitives and roux's built-in pages. A page starts from the feature's contract
(`feature.md` built the server): "Starting a page" below.

## Starting a page

The `labels` feature of `feature.md`, from its contract: a list and a record page, then the nav
entry.

### 1. The pages: `go tool roux new surface`

Never draw a list or a record page by hand: `roux new surface` writes each from the contract, the
roux way (a DataTable over the query, an add Dialog, a record's Details card and its edit Dialog),
with its route and its route test. Then generate the surfaces' types:

<!-- run: . -->
```bash
go tool roux new surface /labels --query labels --command addLabel
go tool roux new surface '/labels/$labelId' --lookup label --command editLabel
```

<!-- run: frontend -->
```bash
npm run surfaces
```

- `/labels` (a list: `--query`, its add command optional) writes `frontend/src/labels/labels.surface.json`,
  `labels.binding.ts`, the route `frontend/src/routes/_signedIn/labels/index.tsx` and its test
  `-index.test.tsx`. `'/labels/$labelId'` (one record: `--lookup`, its edit command optional) writes
  `label.surface.json`, `label.binding.ts`, `$labelId.tsx` and `-$labelId.test.tsx`. Quote a route
  with a `$`.
- The add Dialog's fields are the command's inputs; the edit Dialog's are the record's fields, copied into a `draft` that saves with the
  version it was loaded at.
- It refuses what it can't draw, naming the fix: a list's query in a fixed order (no sorts), a
  query arg the route doesn't have (that list is a Card on its parent's page), an edit without
  `version`, an input the record lacks, a file that exists. It never overwrites.
- The files are the app's from then on: edit them like any other (a column's `format`, a filter
  field, a heading), then `npm run surfaces` again after every change to a surface's JSON.
  The catalog below lists every component and prop.
- The route tests answer with MSW (`server.use`), never by mocking roux or the surface, with the
  contract's example values; a request no handler answers fails. Coverage is 100%: add a test for
  each event a hand edit adds.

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

- Start every list or record page with `go tool roux new surface` (above); never write its surface,
  binding, route or route test by hand. A list that needs a parent's id is a Card on the parent's
  page, drawn by hand.
- The JSON is the screen; TypeScript only binds it. Never write a feature screen, form or list in
  React; never compile the JSON to React.
- Draw only with the catalog's components and props (below). When a screen needs something the
  catalog can't draw, add a primitive (below): never a hand-written screen.
- Run `npm run surfaces` after every change to a surface's JSON; never edit `*.surface.gen.ts`.
  CI's `npm run surfaces:check` fails naming a stale one.
- Define each binding at module level (`export const labelsBinding = bind(...)`). A `bind()` inside a
  component, or in render, is a new binding each render, which restarts the surface.
- Top-level paths are the surface's data, one per source: the query's page (`/labels`), its args
  (`/labelsArgs`), a form's draft (`/draft`). Every bound path
  starts with `/` (a relative `"name"` is an error); list a Column's or Row's children by id (a
  `{componentId, path}` template is an error).
- A form's fields carry no rules: the Form's solid Button's `context` sends each field's path as one
  of the command's inputs, and the field takes that input's rule from the contract (`forms.md`).
  `<Surface>` refuses `required`, `@checks` or `serverError` on a field, a field its submit
  doesn't send, and a field sent as an input of another kind than its own (draw the field the
  refusal names), naming the fix.
- Moving between screens is in the binding, never in React: an event that only goes somewhere is
  `navigate("/route")`; a command that ends somewhere ends `onSuccess` with `{ navigate: "/route" }`.
  Each screen of a drawing is its own surface on its own route.
- A surface lives at `frontend/src/<feature>/<id>.surface.json`. `npm run surfaces`
  (`roux-surface-types`, no arguments) finds every one under `src/` itself; never pass it a glob.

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

## The catalog

Components (`a2ui-catalog.md` has their definitions): `Column`, `Row` (`children`, `gap`, `justify`,
`align`; a child's `weight`), `Heading` (`text`, `size`), `Text` (`text`, `muted`), `Card` (`title`,
`tone`, `children`, `actions`: ids at the right of its title), `Stat` (`label`, `value`, `format` `number`/`money`), `Button` (`label`,
`action`, `variant`, `disabled`), `DataTable` (`rows`, `columns`, and always `pageIndex`, `sortBy`,
`sortDirection`, `emptyText`: "A table" below), `CardList` (`rows`, `title`, `lines` `[{field, format?}]`, `badge`,
`link` `{to, params}`: each card opens its record, `emptyText`; a phone's list), `BarChart` (`rows` bound to a lookup's list, `x` a field, `xFormat`
text/month/date, `format` number/money, `series` `[{label, field, tone?}]`, `stacked`, `emptyText`; in a titled
Card), `Form` (`children`), `InputField` (`label`, `value`, `type` text/email/tel/date/time,
`helperText`), `SelectField` (`label`, `value`, `options` `[{value, label}]`, `placeholder`,
`helperText`), `MultiSelectField` (`label`, `value` a path holding a list, `options` `[{value, label}]`
literal or bound, `placeholder`, `helperText`; fills a list input), `NumberField` (`label`, `value` a path
holding a number, `helperText`; fills an integer or number input; the draft starts it `null`), `CheckboxField`
(`label`, `value` a path holding a boolean, `helperText`; fills a boolean input; the draft starts it `false`),
`MoneyField` (`label`, `value` a path holding the text typed, `helperText`; fills a money input; the draft starts it
`""`; the symbol is a panel on the side the organization's locale writes it, the amount typed as that locale writes
it), `DateTimeField` (`label`, `value` a path holding the ISO instant, `helperText`; fills a moment input, typed in the
organization's time zone; the draft starts it `""`), `FilterChips` (`label`, `value`, `options`; no
`Form`), `Calendar` (`rows`, `views` of `day`/`workWeek`/`week`/`month`/`agenda`, `layouts` of
`stacked`/`timeGrid`, `date`, `view`, `layout`, `from`, `to`, `fields` `{day, time?, title}`,
`badge` `{field, tones}`, `link` `{to, params}`, `navigation`, `emptyText`). Every `InputField`,
`SelectField`, `MultiSelectField`, `NumberField`, `CheckboxField`, `MoneyField` and `DateTimeField` is inside a
`Form`.

A Calendar writes the first and last day it shows to `from` and `to` (always paths); its query takes
`from`/`to` as `date?` args and the binding reads them: `query("items", { from: d.itemsArgs.from,
to: d.itemsArgs.to })`. The runtime fetches every page (no pager; 1,000 items at most). One entry in
`views` (or `layouts`) fixes it; two or more give a switch, and `view` (or `layout`) is then a path.
`timeGrid` puts each item in the hour it starts, all-day items in a strip on top; its hours and times are in the organization's locale (`9 AM`, `2:30 PM` for en-US).
Bind `date` and `view` with `url(...)` so a link keeps them.

A prop is bound with `{ "@path": "/draft/name" }`; a button's action is
`{ "event": { "name": "addLabel", "context": { "name": { "@path": "/draft/name" } } } }`, and the
context is what the event carries to its command's `build`.

## What the runtime does

- Each query runs through TanStack Query, keyed by its name and resolved args; a change to a path an
  arg reads refetches, and any change but the page's sets the page back to 0. The last page stays
  while the next loads.
- Loading: the surface shows a skeleton until each of its queries has answered once. A first-load
  failure shows the error with Retry in its place.
- A command runs once at a time per event, with an `Idempotency-Key`: a fresh key per attempt, kept
  after a failure (a retry reuses it), renewed after a success. A key reused after a network failure
  replays the stored result even if the draft changed since (`cqrs.md`).
- On success: the queries whose `DependsOn` meets the command's events refetch, then `onSuccess`
  runs. A `problem.Validation` shows each message under the field that sends its input; any other
  refusal is roux's error toast, and a problem no field sends is a line of it (`version: Must not be
  empty`). The draft keeps what was typed.
- `build` gets each entry as its rule read it, typed so: an optional input's entry is
  `string | null`. A `build` that throws sends nothing and is toasted, naming the event.
- Before a submit, every field of its Form is checked against its rule; nothing is sent while one
  fails. Each value goes as its rule reads it (trimmed; an optional blank as `null`).
- `navigate` goes through the app's TanStack Router. After a command it runs last, once the other
  steps have (a toast before it still shows on the next page); a refused command stays on the page.

Example: a list whose "Add customer" button opens a form, and the form's Cancel and Save:

```ts
export const customersBinding = bind<CustomersSurfaceData, CustomersSurfaceEvents>(({ query, navigate }) => ({
  data: { customers: query("customers") },
  events: { openNewCustomer: navigate("/customers/new") },
}));

export const newCustomerBinding = bind<NewCustomerSurfaceData, NewCustomerSurfaceEvents>(
  ({ local, command, navigate }) => ({
    data: { draft: local(emptyCustomer) },
    events: {
      cancelNewCustomer: navigate("/customers"),
      saveCustomer: command("addCustomer", (customer) => customer, {
        onSuccess: [{ toast: "Customer saved" }, { navigate: "/customers" }],
      }),
    },
  }),
);
```

## A table

- Never page, sort or filter a list in the browser: the query pages it (its contract's `sorts`,
  `defaultSort` and `pageSize`; the paginator is `page.ListConfig[<Query>Sort, <Row>]` with a term
  per sort),
  and the `DataTable` writes `pageIndex`, `sortBy` and `sortDirection` to the paths its binding
  reads. Never hand-write a pager.
- Every `DataTable` binds all three (`/<rows>Args/pageIndex`, `.../sortBy`, `.../sortDirection`),
  `local` starts them, and its query reads the same three: `query("items", { pageIndex:
  d.itemsArgs.pageIndex, sortBy: d.itemsArgs.sortBy, sortDirection: d.itemsArgs.sortDirection })`.
  A query with no `args` takes them too (and `pageSize`, `search`), but no filters.
- A column's `sort` is one of the contract query's `sorts`; a column without one is not sortable.
- An amount is `format: "money"`, a count `format: "number"`: both line up at the end of the cell by
  themselves. A row's commands are the DataTable's `actions` (`surfaces.md`), never a column of
  links to a page that only runs a command. In a hand-written `TanstackTable`, give an amount's
  column `meta: { align: "end" }`.
- A list whose records have a page links its first column there (`link: {to, params}`): a click
  anywhere on a row opens it. A hand-written `TanstackTable` takes `onRowClick(row)` for the same.
- The binding keeps the args in a `local` (`labelsArgs`) and reads each into the query: a change
  refetches, and any change but the page's sends the page back to 0.

```json
{
  "id": "table",
  "component": "DataTable",
  "rows": { "@path": "/items" },
  "pageIndex": { "@path": "/itemsArgs/pageIndex" },
  "sortBy": { "@path": "/itemsArgs/sortBy" },
  "sortDirection": { "@path": "/itemsArgs/sortDirection" },
  "emptyText": "No items yet",
  "columns": [
    { "header": "Day", "field": "day", "format": "date", "sort": "DAY" },
    { "header": "Title", "field": "title", "sort": "TITLE", "link": { "to": "/items/$itemId", "params": { "itemId": "id" } } },
    { "header": "Assigned to", "field": "assigneeNames", "format": "list" },
    { "header": "Status", "field": "status", "format": "badge", "tones": { "Done": "success" } }
  ]
}
```

- `format`: `text` (the default), `date` (`yyyy-mm-dd`), `time` (`HH:mm`), `money`
  (`{minorUnits, currency}`), `badge` (a short status word; `tones` colour it by value: `neutral`,
  `info`, `success`, `warning`, `danger`), `list` (strings joined with ", "), `delivery` (a contract `delivery`: Delivered, Sent, Sending,
  Not delivered, toned).
- `link` makes a column's cells links to an app route; its `params` name row fields. The row must
  answer each (`id` above), and the generated types say so.
- Search: an `InputField` bound to `/<x>Args/search`, read into the query's `search` arg. A filter:
  a `SelectField` bound to `/<x>Args/<arg>`, its options' values spelled as the arg's choice, an
  option `""` for "any".
- A count above the list is a `cqrs.Lookup` (one value, not paged) drawn as `Stat`s, with the same
  `DependsOn` as the list so a change refreshes both.

## A dashboard

- A dashboard is one lookup answering a record of numbers and lists (`openCount`, `months: Month[]`): `Stat`s
  in Cards in a Row, then `BarChart`s, each in a Card titled with what it shows. The lookup makes every month in
  range a row, a month with nothing at zero: a chart never skips one. A month is a first-of-month `date` with
  `xFormat: "month"`.
- `series` `tone`: the first series takes the app's color; `success` and `danger` for good and bad (won, lost).

## Adding in a dialog, acting on a row

- A detail page shows its record in a `DataList` (`record: {"@path": "/customer"}`, `items` of
  `{label, field}`; a yes-or-no field takes `format: "boolean"`, shown `Yes`/`No`) inside a Card; its child records in a DataTable in another Card. The list's
  first column `link`s to it: then a click anywhere on a row opens it. The Dialog that adds a child
  goes in that Card's `actions`, beside its title, not in the page's header.
- A record's commands on its page are Buttons (a Dialog when they need a Form) with `when` bound
  to the record's `can...` field: shown only when the server would allow them. Never a disabled
  button the person must guess about.
- A list's add Form goes in a `Dialog` (`label` "New customer", `title`, `children: ["addForm"]`) in
  the header Row (`justify: "spaceBetween"`, `align: "center"`) beside the Heading. It closes when a
  command its Buttons send succeeds; a refusal keeps it open. It adds the Cancel beside the Form's solid
  Button, bottom right: write no Cancel Button. Never an add Card under the table.
- A Dialog that changes the record on its page (Schedule, Correct times) takes `"adds": false` (no plus
  icon); one solid action per page, the others `"variant": "outline"`.
- A row's commands are the DataTable's `actions`: `{label, event, context: {key: field}, when?}`;
  bind the event with `command(...)` as any other. `when` is a yes-or-no row field (`canRetire`):
  let the server's row say what may be done. A row sends its `version` as a number:
  `context: {id: "id", version: "version"}` runs a versioned command (`completeJob`) from the table,
  so don't build a record page just to get the version.

## Editing a record

- A Form that changes a record edits `xDraft: draft(query("x", { id: param("xId") }))`, the lookup the
  page shows it from. Never `local(...)` filled by hand, never a `version` typed into a first value.
- The Form goes in a Dialog with `"adds": false` in the record Card's `actions` (`label` "Edit"); its
  fields are bound under the draft (`/customerDraft/name`); its solid Button's context sends each
  field and `"version": {"@path": "/customerDraft/version"}`.
- The command's input takes `version` (`"version": "integer"`) and the service refuses a stale one
  with `problem.StaleVersion()` (`cqrs.md`). Its result is `XChanged` (`{"id": "id"}`).
- The draft is copied when the record first comes, each time its Dialog opens, and on
  `{ reset: d.xDraft }`; a refetch leaves what is typed alone. Fields hold the record as their inputs
  do (missing text `""`, money as text, a time as `HH:mm`). A 409 is toasted and the Dialog stays open.
- The record lacking a field the draft holds doesn't compile, naming it. A `local(...)` draft whose
  Button sends a path no field edits and its first value lacks is refused at render, naming the fix.

## Adding a field to a page

After the contract and the server (`feature.md`, "Add a field to an existing feature"): the field
(`InputField`, `SelectField`...) in the form and its member in the solid Button's `context`, the
column in the table; `npm run surfaces`; a `local` draft gets the member. Then the route test: the
request body it expects, and every MSW answer that builds the row gets the field.

## Known limits (this round)

- No permission gating of parts of a surface: a user without the write permission sees the form,
  and the server refuses it (`403`, toasted). Guard the whole route with `requirePermission`.
- No tabs or composites. A `DataTable` column may link to a route (`link`).

## Adding a primitive

When a screen needs something the catalog can't draw, the fix is a new catalog primitive in
roux-web (an app has no catalog of its own): its typed definition in `src/a2ui/primitives.ts`
(`component(...)...describe(...).build()`, added to `PRIMITIVES`), its Chakra implementation in
`src/surface/components/` (`defineComponent(rouxCatalog.apis.X, render)`, added to its group's list
so `surfaceComponents` has it), tests to roux-web's 100% coverage and mutation score, and both
`a2ui-catalog` docs. Tell the user the screen waits on that change; don't draw around it in React.

## Pitfalls

- A query answer lacking a field the surface shows, a path or event missing from the binding, a
  command input missing a member: `npm run build` fails at the binding's line. Fix the binding, the
  surface or the contract file, then regenerate (`make generate`, `npm run surfaces`).
- One path used as two types (a text in one prop, a number in another): `npm run surfaces` refuses,
  naming the path and both uses.
- A misspelled prop name passes A2UI's validation and draws nothing: copy props from this card.
- Two fields with one label on a surface: tests that find by label fail; give each its own.
- A `link` column outside the app's router: render surfaces in routes.
- A column's `field` the query's row lacks: the binding fails to compile (the generated types want
  the field). A `format` that doesn't fit the field compiles; the cell shows the raw value.
- A filter option spelled differently from the arg's choice: choosing it is a `400`.
- A `DataTable` without `pageIndex`, `sortBy` or `sortDirection`: `npm run surfaces` refuses it
  ("t has no pageIndex, which a DataTable always needs; bind it, ...").
- A table's query that doesn't read one of them (or rows that are a `local`): `<Surface>` throws on
  render, so the route's test fails: "table writes pageIndex to /itemsArgs/pageIndex, but the items
  query doesn't read it, ...: pass pageIndex: d.itemsArgs.pageIndex to query("items", ...)".
- A surface edited without `npm run surfaces`: the build and `surfaces:check` fail on the stale
  `*.surface.gen.ts`.
- A `Calendar` whose `rows` aren't a query's answer: refused; bind `rows` to a path filled by
  `query(...)`.
- A `Calendar` whose query doesn't read its `from` or `to`: refused, naming the arg to pass
  (`from: d.itemsArgs.from`).
- A `Calendar` with two or more `views` (or `layouts`) and `view` (or `layout`) not a path: refused;
  bind it (`url("view", "week")`). A missing prop the catalog requires: `npm run surfaces` refuses,
  naming the component and the prop.

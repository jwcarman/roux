# Surfaces: a feature's pages

Purpose: a feature's pages, after `feature.md` built its server. A page is a surface: A2UI JSON from
roux's catalog (`<id>.surface.json`, whose `data` block names what fills each top-level path), its
generated types (`<id>.surface.gen.ts`) and a binding (`<id>.binding.ts`) filling each path from
that source and mapping each event to a command or a page; `<Surface>` renders it in a route. The example is `feature.md`'s `labels`.

## Contents

- Steps — `go tool roux new surface`, the nav entry
- Adding a field to an existing page — after the server's field
- Design first — the surface before the contract: `go tool roux requires`
- Rules — tables, dialogs, row actions, editing a record, errors
- Names — `bind`, data, events, `onSuccess`, the bin
- Check — how to know it is done
- Pitfalls — what goes wrong, and the fix

## Steps

### 1. The pages: `go tool roux new surface`

Write each list and record page with the generator, never by hand: it draws them the roux way and
writes the route and its route test. Then generate the surfaces' types, and build, so TanStack
Router puts the new pages in `routeTree.gen.ts`:

<!-- run: . -->
```bash
go tool roux new surface /labels --query labels --command addLabel
go tool roux new surface '/labels/$labelId' --lookup label --command editLabel
```

<!-- run: frontend -->
```bash
npm run surfaces && npm run build
```

- `/labels` (`--query`, optional add `--command`) writes `frontend/src/labels/labels.surface.json`,
  `labels.binding.ts`, `frontend/src/routes/_signedIn/labels/index.tsx` and `-index.test.tsx`, and
  adds the page's sidebar entry to `app.json` (step 2).
- `'/labels/$labelId'` (`--lookup`, optional edit `--command`) writes `label.surface.json`,
  `label.binding.ts`, `$labelId.tsx` and `-$labelId.test.tsx`. Quote a route with a `$`.
- On a refusal, do what it names: a query with no sorts, or a query arg the route lacks (draw that
  list as a Card on its parent's page), an edit without `version`, a file that exists.
- Edit the written files as the app's own; after each change to a surface's JSON, run
  `npm run surfaces`. A component the generated page lacks: `components.md`.
- A list page whose surface already exists (drawn by a designer): run the same command. It keeps
  the surface (`kept ...`) and writes the binding, route and route test from it. Names must line up:
  the table's `rows` is `/<query>`, its paging `/<query>Args/...`, each column `sort` one of the
  query's `sorts` (`NAME`, not `name`), the Button's event is the `--command`, and its `context` sends
  each input by its name from one path (`/draft/<input>`). Every other `data` key is bound as it
  says: a `{"query"}` lookup with each arg from the path its `"args"` declare (`{"phone": "/draft/phone"}`), a
  `{"local": true}` key starting empty (`visible` and `CheckBox` paths `false`, `Slider` `0`, others
  `""`), a `{"url"}` key from the URL. On a refusal, change what it names (the surface's word, or
  the contract's command name, then `make generate`) and run it again.

### 2. The sidebar entry: `app.json`

`go tool roux new surface` added the list page to `app.json`'s `nav`, after the last entry, with
icon `list`, the query's `permission` and a stand-in description. Make the icon fit (a Lucide icon
by Lucide's own name, lowercase with hyphens) and the description say what the page is for, in one
sentence; move the entry where it belongs in the sidebar:

<!-- fragment: app-json-nav -->
```json
{
  "label": "Labels",
  "to": "/labels",
  "icon": "tag",
  "permission": "labels.read",
  "description": "The tags an item can carry."
}
```

Then regenerate `app.gen.ts` (the build above put the page in `routeTree.gen.ts`, which
`go tool roux generate` checks the entry against):

<!-- run: . -->
```bash
go tool roux generate
```

## Adding a field to an existing page

After the server (`feature.md`, "Add a field to an existing feature"):

1. The field in the Form (`forms.md` for its kind) and its member in the submit Button's `context`;
   the column in the table.
2. `npm run surfaces`.
3. The route test: the body it expects; every MSW answer that builds the row gets the field.

## Design first

When the page is drawn before its contract exists (a designer's surface), the surface says what the
contract must supply. One flow:

1. Draw the surface, every top-level path named in `data`. Run `go tool roux requires` until it
   exits 0: exit 1 lists the surface's own problems (the ones `go tool roux check` prints), never
   a missing query or command. With the surfaces right, contracts that don't load are
   `contractInvalid` findings, as `go tool roux check` gives them, and nothing is listed.
2. Write the contract from its list, plus what the business needs that no page shows. `--json` gives
   the same, plus each name's declaration as written (`declared`), the fields it lacks (`missing`),
   and app.json's roles and every permission with its file (`app`).
3. `go tool roux generate`, then `go tool roux check` until clean. A contract finding: back to 2. A
   surface finding: back to 1. Then the server (`feature.md`) and the page's binding and route:
   `go tool roux new surface` keeps the drawn surface.

- Kinds: `query` is a `{"query"}` key read as a page (under `data`); `lookup` one read as a record
  or copied by a draft; `args` the query's args, `search` among them (it needs the query's
  `"search": true`; roux's paging args are not listed); `command` each event's name.
- A command's fields are its input: what its event's `context` carries, a form's fields or a row's
  (`{"customerId": "id"}` adds `customerId`).
- `optional`: every surface reading the field gets along without it (a Select option's
  `description`); the contract may leave it out. Every other field is required.
- A query's `sorts`: each sort a table's columns name (`; sorts NAME, STATUS`).
- One query read as a page and as a record: `readTwoWays`. Read it one way, or name another query.

The example: a customers list with search, a status filter, an add form and a row action, drawn
before its contract:

<!-- file: frontend/src/customers/customers.surface.json -->
```json
{
  "id": "customers",
  "data": {
    "customers": { "query": "customers" },
    "customersArgs": { "argsOf": "customers" },
    "choices": { "query": "customerChoices" },
    "draft": { "sends": "addCustomer" }
  },
  "components": [
    { "id": "root", "component": "Column", "children": ["header", "filters", "table"] },
    { "id": "header", "component": "PageHeader", "title": "Customers", "actions": ["adding"] },
    {
      "id": "adding",
      "component": "Dialog",
      "label": "New customer",
      "title": "Add a customer",
      "children": ["addForm"]
    },
    { "id": "addForm", "component": "Form", "child": "draftFields", "submit": "add", "actions": ["add"] },
    { "id": "draftFields", "component": "Column", "children": ["draftName", "draftPhone", "draftRegion"] },
    { "id": "draftName", "component": "TextField", "label": "Name", "value": { "@path": "/draft/name" } },
    { "id": "draftPhone", "component": "TextField", "label": "Phone", "value": { "@path": "/draft/phone" } },
    {
      "id": "draftRegion",
      "component": "Select",
      "label": "Region",
      "placeholder": "Choose a region",
      "value": { "@path": "/draft/regionId" },
      "options": { "@path": "/choices/regions" }
    },
    {
      "id": "add",
      "component": "Button",
      "label": "Add",
      "variant": "solid",
      "action": {
        "event": {
          "name": "addCustomer",
          "context": {
            "name": { "@path": "/draft/name" },
            "phone": { "@path": "/draft/phone" },
            "regionId": { "@path": "/draft/regionId" }
          }
        }
      }
    },
    { "id": "filters", "component": "Row", "children": ["search", "status"] },
    { "id": "search", "component": "TextField", "label": "Search", "value": { "@path": "/customersArgs/search" } },
    {
      "id": "status",
      "component": "Select",
      "label": "Status",
      "placeholder": "Any status",
      "value": { "@path": "/customersArgs/status" },
      "options": [
        { "value": "active", "label": "Active" },
        { "value": "closed", "label": "Closed" }
      ]
    },
    {
      "id": "table",
      "component": "DataTable",
      "rows": { "@path": "/customers" },
      "pageIndex": { "@path": "/customersArgs/pageIndex" },
      "sortBy": { "@path": "/customersArgs/sortBy" },
      "sortDirection": { "@path": "/customersArgs/sortDirection" },
      "emptyText": "No customers yet",
      "columns": [
        { "header": "Name", "field": "name", "sort": "NAME" },
        { "header": "Phone", "field": "phone" },
        { "header": "Status", "field": "status", "sort": "STATUS" }
      ],
      "actions": [{ "label": "Close", "event": "closeCustomer", "context": { "customerId": "id" } }]
    }
  ]
}
```

<!-- output: . go tool roux requires -->
```text
surfaces are right. The contracts must supply:
  query customers (not declared): data/*/id (text), data/*/name (text), data/*/phone (text), data/*/status (text); sorts NAME, STATUS
  query labels (internal/labels/labels.contract.json): supplied
  lookup customerChoices (not declared): regions/*/description (text) optional, regions/*/inactive (boolean) optional, regions/*/label (text), regions/*/value (text)
  lookup label (internal/labels/labels.contract.json): supplied
  args customers (not declared): search (text), status (text)
  args label (internal/labels/labels.contract.json): supplied
  args labels (internal/labels/labels.contract.json): supplied
  command addCustomer (not declared): name (text), phone (text), regionId (text)
  command addLabel (internal/labels/labels.contract.json): supplied
  command closeCustomer (not declared): customerId (text)
  command editLabel (internal/labels/labels.contract.json): supplied
```

The contract written from it: the row type holds what the table shows, `status` is the query's arg,
the Select's options come from a lookup, and each event is a command:

<!-- file: internal/customers/customers.contract.json -->
```json
{
  "permissions": {
    "customers.read": "See the customers",
    "customers.manage": "Add and close customers"
  },
  "types": {
    "CustomerRow": { "id": "id", "name": "text", "phone": "text", "status": "text" },
    "RegionOption": { "value": "id", "label": "text" },
    "CustomerChoices": { "regions": "RegionOption[]" },
    "CustomerAdded": { "id": "id" },
    "CustomerClosed": { "id": "id" }
  },
  "queries": {
    "customers": {
      "permission": "customers.read",
      "dependsOn": ["customersChanged"],
      "args": { "status": { "choice": ["active", "closed"], "optional": true } },
      "row": "CustomerRow",
      "sorts": ["NAME", "STATUS"],
      "defaultSort": "NAME",
      "search": true,
      "pageSize": 25
    }
  },
  "lookups": {
    "customerChoices": { "permission": "customers.manage", "result": "CustomerChoices" }
  },
  "commands": {
    "addCustomer": {
      "permission": "customers.manage",
      "emits": ["customersChanged"],
      "input": { "name": { "type": "text", "max": 80 }, "phone": "phone", "regionId": "id" },
      "result": "CustomerAdded"
    },
    "closeCustomer": {
      "permission": "customers.manage",
      "emits": ["customersChanged"],
      "input": { "customerId": "id" },
      "result": "CustomerClosed"
    }
  }
}
```

<!-- file: internal/customers/customers.go -->
```go
// Package customers is the business's customers: who they are and how to reach them.
package customers

// Validate has no rules beyond the contract's.
func (a AddCustomer) Validate() (AddCustomer, error) { return a, nil }

// Validate has no rules beyond the contract's.
func (c CloseCustomer) Validate() (CloseCustomer, error) { return c, nil }
```

<!-- run: . -->
```bash
go tool roux generate && go tool roux check
```

<!-- run: frontend -->
```bash
npm run surfaces
```

## Rules

- Write every screen as surface JSON plus a binding, never React: React screens bypass the catalog's
  checks. When the catalog can't draw something, tell the user it needs a roux-web primitive
  (`a2ui-catalog.md`).
- Run `npm run surfaces` (no arguments) after every JSON change; never edit `*.surface.gen.ts`: the
  build compiles the binding against it, and `npm run surfaces:check` fails on a stale one.
- Define each binding at module level (`export const labelsBinding = bind(...)`): one made in render
  restarts the surface every render.
- Give each source its own top-level path: the query's page (`/labels`), its args (`/labelsArgs`), a
  form's draft (`/draft`). Start every bound path with `/`; list children by id.
- Name every top-level path's source in the surface's `"data"` (required; `roux new surface` writes
  it): `npm run surfaces` checks each bound field against the contract with it, before any binding
  exists, and `bind<XSurface>` refuses a binding that fills a key from another source. One of six:
  - a query or lookup: `"labels": {"query": "labels"}` → `query("labels", ...)`;
  - its args: `"labelsArgs": {"argsOf": "labels"}` → `local(FIRST_ARGS)`;
  - a form a command sends: `"draft": {"sends": "addLabel"}` → `local(EMPTY)`;
  - an edit copy of a lookup's record: `"labelDraft": {"draft": "label"}` → `draft(query("label", ...))`;
  - page state: `"tab": {"local": true}` → `local(...)`;
  - page state in the URL: `"week": {"url": "week"}` → `url("week", ...)`.
  Which command an event runs stays the binding's (`sayOnMyWay` may run `onMyWay`).
- Put no rules on fields: send each field's path in the Form's submit Button's `context` (the Form's `submit` names it; it sits in the Form's `actions`, its fields in one `child`); the field
  then takes that input's rule from the contract (`forms.md`).
- A Card holds one `child` (a `Column` for several), and a Form one `child` of its fields, its
  submit Button named by `submit` and listed in `actions`. A Form that submits nothing (a search or
  filter row) is no Form: draw its fields alone.
- Navigate in the binding: `navigate("/route")` for an event that only moves; `onSuccess` ending
  `{ navigate: "/route" }` after a command.
- Never page, sort or filter in the browser: the query does (`lists.md`).
- Bind every `DataTable`'s `pageIndex`, `sortBy` and `sortDirection` to `/<rows>Args/...`, start them
  in a `local`, and pass all three to its query (`query("items", { pageIndex: d.itemsArgs.pageIndex,
  sortBy: d.itemsArgs.sortBy, sortDirection: d.itemsArgs.sortDirection })`): `<Surface>` throws when
  the query doesn't read one. Start them at the contract's `defaultSort` and `defaultSortDirection`
  (the generator does); a newest-first list changes the contract, not the page (`lists.md`).
- Give a column `sort` only from the contract query's `sorts`. Link a list's first column to its
  record's page (`link: {to, params}`): the whole row then opens it.
- Search: a `TextField` bound to `/<x>Args/search`, passed as the query's `search`; no `action`
  (the bound value refetches the list; `roux new surface` refuses a search field that sends an event). Filter: a
  `Select` (or `FilterChips`) bound to `/<x>Args/<arg>`, values spelled as the arg's choice, `""` for "any".
- Make a searchable or filtered list's `emptyText` a rule list, so it tells "nothing matches" from
  "nothing yet" (`roux new surface` writes it for search): the first true `if` wins, and the last rule
  is `{"then"}` alone (required for text; the types refuse a list without it). A `then` is text, a
  path to text or `{"@call": "formatString", "args": {"value": "No customers match \"${/customersArgs/search}\""}}`.
  An `if` is never bare text (text is never true): "has text" or "filter on" is
  `{"@call": "required", "args": {"value": {"@path": "/customersArgs/search"}}}`, several joined by
  `{"@call": "or", "args": {"values": [...]}}` (`and`, `not` too). Use only these functions:
  `formatString`, `required`, `and`, `or`, `not`; a column's `format` formats values.
- Show a list's total from its page, never a second query: `/customers/pagination/totalElementCount`
  (every page, after search and filters), in a Stat's `value` or a `formatString`.
- Start every surface with one `PageHeader` (`title`, fixed or `{"@path": "/customer/name"}`); a
  record's page adds `back: {to: "/customers", label: "All customers"}`; the page's Buttons and
  Dialogs go in its `actions`. Nothing else titles a page (there is no `Heading`).
- Put a list's add Form in a `Dialog` (`label` "New customer", `title`, `children: ["addForm"]`) in the
  `PageHeader`'s `actions`; write no Cancel: the Dialog adds one, closes on success and stays
  open on a refusal.
- Give a command that can't be undone (a delete, a void) `confirm: {title, message, confirmLabel,
  destructive: true}`: it is sent only once the person confirms.
- On a record page: the record in a `DataList` in a Card; child records in a DataTable in another
  Card, whose `actions` hold the Dialog that adds one. A Dialog that changes the page's record takes
  `"adds": false`. One solid action per page; the others `"variant": "outline"`.
- Bind a record's command Buttons' (and Dialogs') `visible` to the record's `can...` field: never a disabled button the
  person must guess about.
- Put a row's commands in the DataTable's `actions` (`{label, event, context: {key: field}, when?}`),
  bound with `command(...)`; `when` is a yes-or-no row field. Send `version` from the row
  (`context: {id: "id", version: "version"}`, a number): never build a record page just to get it.
- On a record's page (`/customers/$customerId`), declare the param in data
  (`"customerId": {"param": "customerId"}`) and pass it by path: to each query that belongs to the
  record (`"properties": {"query": "properties", "args": {"customerId": "/customerId"}}`) and in each
  command's context (`"customerId": {"@path": "/customerId"}`). Never read the route in a `build`.
  A param is read only: never bind a field, a table's paging or a calendar to it (`paramWritten`),
  nor `set`/`reset` it in `onSuccess`.
  A param nothing reads, a route `$param` the surface doesn't declare, and a declared param the
  route lacks are refused. `requires` marks a query that takes none of the page's params
  ("takes nothing from the page's $customerId"): fine for a dropdown, wrong for the record's list.
- Edit a record through `xDraft: draft(query("x", { id: d.xId }))`, never a hand-filled
  `local`: the draft copies the record when it comes and each time its Dialog opens. Put the Form in
  an `"adds": false` Dialog labelled "Edit" in the record Card's `actions`, bind fields under the
  draft (`/customerDraft/name`), and send `"version": {"@path": "/customerDraft/version"}` with them.
- Expect field problems under the fields that send them and any other refusal (a `409` too) as a
  toast, the form keeping what was typed: write no error handling.

## Names

- From `@jwcarman/roux-web/surface`:
  - `surfaces<Queries, Commands>(contract)` → `{ bind }`, made once in `src/surfaces.ts` from
    `contract.gen.ts` (`contract` is a `ContractEvents`: each query's `kind` and `dependsOn`, each
    command's `emits`).
  - `bind<XSurface>(({ d, query, local, url, param, draft, command, navigate, none }) => ({ data, events }))`
    → a `Binding`. `XSurface` is the generated `{ data, events, sources }`. `d` is the surface's data as typed paths (a `Ref`): `d.labelsArgs.colour` is
    `/labelsArgs/colour`.
  - `data`: every top-level path is `query(name, args?)` (args are values or `d` paths),
    `local(initial)`, or `url(param, initial)`: text kept in the URL's `?param=` (a change is a new
    history entry; Back undoes it; at `initial` it is left out). Use `url` for what a shared link
    or a refresh should keep: a calendar's date and view. A `{"param": "customerId"}` key is
    `param("customerId")`, the route's `$customerId` (a `ParamSource`; a route without it is refused
    at render, naming the fix); the args its data block declares read it as `d.customerId`, and a
    declared arg read from another path is refused at render.
    `draft(query(name, args))` (a `DraftSource`): a copy of a record a lookup answers, for a Form
    that edits it ("Rules": editing a record).
  - `events`: every event is `command(name, (context) => input, { confirm?, onSuccess? })` (a
    record's id arrives in the context, from the surface's `{"param"}` key; most builds are
    `(x) => x`),
    `navigate(to)` (goes to that page; no command) or `none()` (bound later; clicking it says so).
    The server's field problems show under the fields that send them; there is no errors path.
    `onSuccess` steps, in order: `{ reset: d.x }` (back to its `local` value; a draft to a fresh copy of its record), `{ set: d.x, value }`,
    `{ toast: "..." }`, and last, if at all, `{ navigate: to }`. `confirm` (a `ConfirmOptions`:
    `title`, `message`, `confirmLabel`, `destructive?`) asks first; Cancel sends nothing.
  - `to` is a route of the app's router (`"/customers"`). One with `$params` takes `params` from the
    command's result, in `onSuccess` only: `{ navigate: "/customers/$customerId", params: (added) =>
    ({ customerId: added.id }) }`. A route that doesn't exist, a wrong param, a result field the
    command doesn't answer, or a step after `navigate` doesn't compile.
  - `<Surface surface={json} binding={binding} />`: renders it, in a route's `component`.
  - `Money`, `Pagination`: the value types the generated files name (a date is a `yyyy-mm-dd` `string`).
  - `surfaceComponents`: the catalog's React implementation (`Catalog<ReactCatalogComponent>`).
- From `@jwcarman/roux-web/a2ui`: `SurfaceJson` (`{ id, data, components }`), `SurfaceComponent`
  (`{ id, component, ...props }`), `surfaceTypes(surface, catalog, contracts)` (the generated text;
  refuses with every problem at once), `runSurfaceTypes(args, io)` with `SurfaceTypesIo` (the bin's logic).
- The bin: `roux-surface-types <file.surface.json>...` writes each `<id>.surface.gen.ts`
  (`<Id>SurfaceData`, `<Id>SurfaceEvents`, `<Id>Surface`) from it and `src/contract.gen.json`
  (`make generate` writes it); `--check` writes nothing and exits 1 naming each stale file; `--json`
  writes nothing, compares nothing and prints every problem as data. The app's scripts:
  `npm run surfaces`, `npm run surfaces:check`.

- A prop is bound as `{ "@path": "/draft/name" }`; an action as
  `{ "event": { "name": "addLabel", "context": { "name": { "@path": "/draft/name" } } } }`; the
  context is what the event carries to its command's `build`.

## Check

Run `go tool roux check` (exit 0, `app.json is right`): it checks every surface against the catalog
and the contracts, and app.json, with no build. `--json` gives each finding's `file`, `code`,
`component`, `prop`, `path` and `message`; a contract that doesn't load is a `contractInvalid`
finding in its file, and nothing else is checked until it's fixed. The skill's check script runs `npm run surfaces`, the route
tests at 100% coverage and the type-checked build, where a binding that misses a path, an event or
an input fails at its line.
Add a route test for each event you add (`screen-tests.md`): MSW answers (`server.use`), never a
mock of roux.

## Pitfalls

- A path a component binds that `data` doesn't name, a field the contract's answer lacks, or one of
  another type: `npm run surfaces` and `go tool roux check` refuse, naming the component, the prop
  and what the contract has. Fix the surface's path or the contract, then `make generate`.
- A binding filling a key from another source than `data` names (`local` for a `{"query"}` key):
  it doesn't compile. Make the binding match `data`, or change `data`.

- A query answer lacking a field the surface shows, or a command input missing a member: the
  build fails at the binding's line. Fix the contract or the surface, then regenerate.
- A misspelled prop passes validation and draws nothing: copy props from `components.md`.
- One path used as two types: `npm run surfaces` refuses, naming it.
- An `if` bound straight to a search or other text path: text is never true, so the rule never
  wins; `npm run surfaces` refuses it and names the `required` form.
- Two fields with one label: tests that find by label fail.
- A filter option spelled differently from the arg's choice: choosing it is a `400`.

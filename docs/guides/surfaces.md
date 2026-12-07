# Surfaces

**An app's feature screens are surfaces.** A surface is a screen drawn, not coded: an
[A2UI](https://a2ui.org) JSON document made only of components from roux's catalog
([The A2UI catalog](a2ui-catalog.md)). Three files make one live:

- `<id>.surface.json`, the drawing: which components, in what layout, each prop written or bound to
  a path in the surface's data;
- `<id>.surface.gen.ts`, generated from the drawing and the typed catalog: what the surface needs
  from outside, the data at each top-level path and what each event carries;
- `<id>.binding.ts`, written: each path filled from a query ([Queries and commands](cqrs.md)) or
  kept locally, each event run as a command. The TypeScript compiler checks it against the
  generated types and the app's contract.

`<Surface>` renders the JSON with roux's catalog components and runs the binding. React is written
only for new catalog primitives (in roux-web) and roux's built-in pages: sign-in, users, appearance.
When a screen needs something the catalog can't draw, the fix is a new primitive
([Adding a primitive](adding-a-primitive.md)), never a hand-written screen.

Every step from the drawing to the running screen is deterministic: the types are generated, the
binding is compiled, and the JSON that was drawn is the JSON that runs. A change to a screen is a
JSON diff.

## Starting a page

A list page or a record page starts from the contract, with one command run in the app's root:

```bash
go tool roux new surface /labels --query labels --command addLabel
go tool roux new surface '/labels/$labelId' --lookup label --command editLabel
```

The route names the page. `/labels`, with no `$`, is a list: `--query` names the query whose rows it
shows, and `--command` the command its New dialog runs, if it adds. `/labels/$labelId` is one record:
`--lookup` names the lookup that answers it, with one arg read from the route, and `--command` the
command its Edit dialog runs, if it edits. A route with a `$` is quoted so the shell leaves it
alone.

Each writes four files and formats them with the app's Prettier: the surface's JSON and its binding
in `frontend/src/<feature>/`, the route in `frontend/src/routes/_signedIn/<feature>/`
(`index.tsx` or `$labelId.tsx`, guarded by the query's or lookup's permission), and the route's
test beside it (`-index.test.tsx`, `-$labelId.test.tsx`), which answers with MSW and checks what
the page sends. A list page also gets its sidebar entry in `app.json` (icon `list`, the query's
permission, a stand-in description). Then it prints what is left: `npm run surfaces && npm run build`
(the build puts the page in `routeTree.gen.ts`), an icon and description that fit, and
`go tool roux generate`.

- **A list** is a `PageHeader` with a New dialog holding the add form (a field per command input, each
  the field its kind needs: a `TextField`, a `Select` for a choice, a `MoneyInput`...), a
  search when the query searches, and a `DataTable` with a column per field of the row, formatted by
  its kind and sortable where the query sorts. With a search, the table's `emptyText` is a rule list that says
  `No customers match "bob"` while the search has text and `No customers yet` otherwise.
- **A record** is its name as the `PageHeader` (with `back` to its list), a Details card listing its fields, and an Edit dialog
  whose form is a `draft` of the lookup ([Editing a record](#editing-a-record)): it opens filled
  with the record and saves with the version it was loaded at.

It refuses, writing nothing, what it can't draw, and says what to do instead: a query in a fixed
order (a `DataTable` sorts; give the query sorts, or show it another way), a query arg the route
doesn't have (that list is a Card on its parent's page), a lookup of more than one arg, an edit
without `version` or with an input the record lacks, an id input (a `Select` needs a choices
lookup: draw it after), and a binding, route or test that already exists. It never overwrites: what
it writes is the app's from then on, edited like any other surface (below).

### A list page drawn first

When a list page's surface already exists (a designer drew it, or it was written before the
contract), `roux new surface` keeps it as it is and writes the binding, the route and the route's
test from it: it prints `kept frontend/src/customers/customers.surface.json`. It reads what the
surface binds, by name:

| The surface | Must be | The binding |
| --- | --- | --- |
| A `DataTable`'s `rows` (`/customers`) | the query's name | `customers: query("customers", ...)` |
| Its `pageIndex`, `sortBy`, `sortDirection` | `/customersArgs/<prop>` | a `local` at the query's `defaultSort` and `defaultSortDirection` |
| A column's `sort` | one of the query's `sorts` | (checked only) |
| A path under `/customersArgs/` | `search` (a query that searches) or one of its args | passed to the query, starting `""` |
| A Button's event (`saveCustomer`) | the `--command` | `saveCustomer: command("saveCustomer", ...)` |
| The paths that Button's `context` sends (`/draft/name`) | each named as an input of the command, under one path | `draft: local(...)`, each input's empty value |
| Another `{"query": "<lookup>"}` key (`"match": {"query": "customerMatch", "args": {"phone": "/draft/phone"}}`) | a lookup | `match: query("customerMatch", { phone: d.draft.phone })`: each arg read from the path its `args` declare; an optional one it doesn't declare left out, a required one refused |
| A `{"local": true}` key (`"duplicate": {"local": true}`) | (any paths) | `duplicate: local({ found: false, message: "" })`: each path bound by a `visible` or a `CheckBox` starts `false`, by a `Slider` `0`, any other `""`; the page's own code changes it |
| A `{"url": "<param>"}` key (`"view": {"url": "view"}`) | (any path) | `view: url("view", "")` |

The route test then checks what that surface shows: it waits for a row's value in a column, checks
the query was asked in its default order, and, for the Button, opens its Dialog by the Dialog's
`label`, fills each field by the field's own `label`, clicks the Button by its `label` and checks
the command was sent each value. A name that doesn't line up is refused before anything is written,
naming the fix: *column "Name" sorts by "name", which is not one of the customers query's sorts
(NAME, CREATED_AT): write "NAME"*; *the "Save customer" button sends saveCustomer, but the command
is addCustomer: name the command saveCustomer in the contract (then make generate), or the event
addCustomer*. So is a key a list page can't fill: a path its `data` doesn't name, another query, another
query's args, a draft, a second form, or a lookup arg that is required and no add-form field gives.
The route test answers each lookup with an example of its result. A record page's surface is still
drawn by the command, never kept.

## Setting up an app

`create-roux-app` ships the surfaces' setup, so an app's first surface adds only its own files:

- **The SDK.** `@a2ui/react` and `@a2ui/web_core` (the A2UI SDK) and Zod 3 under the alias `zod3`,
  which web_core's schemas are built on. They are roux-web's optional peers; the template installs
  them.
- **The scripts.** `"surfaces": "roux-surface-types"` writes the types of every surface under
  `src/`, at any depth; `"surfaces:check": "roux-surface-types --check"` fails naming a stale one,
  for CI. The bin finds the surfaces itself, so no shell glob decides which it sees; an app with no
  surface yet passes, saying so. Surfaces live at `src/<feature>/<id>.surface.json`.
- **Vite's chunks.** The SDK is large (about 500 kB minified, with Zod 3). Without help Vite bundles
  it into the first surface's route chunk and warns that the chunk is over 500 kB. The template's
  `vite.config.ts` puts it in chunks of its own (`build.rolldownOptions.output.codeSplitting`, an
  `a2ui` group and a `zod3` group), which the browser fetches once and caches apart from the app's
  code.
- **The contract.** `make generate` writes `frontend/src/contract.gen.ts` from the features'
  contract files ([Queries and commands](cqrs.md#what-it-generates)). A new app's is empty: `Queries` and `Commands` with no members. It also writes
  `frontend/src/contract.gen.json`, the same contracts as JSON Schema (each query's `kind`, `args` and `answer`, each
  command's `input`), which `roux-surface-types` checks every surface against. They and the surfaces' types are
  generated, so `frontend/.prettierignore` lists `src/contract.gen.ts`, `src/contract.gen.json` and
  `src/**/*.surface.gen.ts`.
- **The binder.** `frontend/src/surfaces.ts` makes the app's `bind` once from the contract:

  ```ts
  import { surfaces } from "@jwcarman/roux-web/surface";
  import { contract, type Commands, type Queries } from "./contract.gen";

  export const { bind } = surfaces<Queries, Commands>(contract);
  ```

  The contract is a type parameter the app supplies, not something roux-web imports. `contract` is
  a `ContractEvents`: what the runtime needs at run time, each query's `kind` and `dependsOn` and
  each command's `emits`.

## Drawing a surface

```json
{
  "id": "items",
  "data": {
    "items": { "query": "items" },
    "itemsArgs": { "argsOf": "items" },
    "counts": { "query": "itemCounts" },
    "draft": { "sends": "addItem" }
  },
  "components": [
    { "id": "root", "component": "Column", "children": ["header", "counts", "table", "addCard"] },
    { "id": "header", "component": "PageHeader", "title": "Items" },
    { "id": "counts", "component": "Row", "children": ["openCard"] },
    { "id": "openCard", "component": "Card", "child": "openStat" },
    { "id": "openStat", "component": "Stat", "label": "Open", "value": { "@path": "/counts/open" } },
    {
      "id": "table",
      "component": "DataTable",
      "rows": { "@path": "/items" },
      "pageIndex": { "@path": "/itemsArgs/pageIndex" },
      "sortBy": { "@path": "/itemsArgs/sortBy" },
      "sortDirection": { "@path": "/itemsArgs/sortDirection" },
      "columns": [
        { "header": "Day", "field": "day", "format": "date", "sort": "DAY" },
        { "header": "Title", "field": "title", "link": { "to": "/items/$itemId", "params": { "itemId": "id" } } }
      ]
    },
    { "id": "addCard", "component": "Card", "title": "Add item", "child": "addForm" },
    { "id": "addForm", "component": "Form", "child": "draftTitle", "submit": "add", "actions": ["add"] },
    {
      "id": "draftTitle",
      "component": "TextField",
      "label": "Title",
      "value": { "@path": "/draft/title" }
    },
    {
      "id": "add",
      "component": "Button",
      "label": "Add item",
      "variant": "solid",
      "action": { "event": { "name": "addItem", "context": { "title": { "@path": "/draft/title" } } } }
    }
  ]
}
```

A surface (a `SurfaceJson`, `{ id, data, components }`) is a flat list of components (each a
`SurfaceComponent`, `{ id, component, ...props }`) that name their children by id; `root` is drawn
first. A prop is written literally, or bound to the surface's data with `{"@path": "/..."}`. The
top-level paths are the surface's data, one per source: a query's answer (`/items`, `/counts`), a
query's args (`/itemsArgs`), a form's draft (`/draft`). `data` names the source of each.

### What fills each path: `data`

Every surface has a `data` block naming what fills each top-level path its components bind, so the
surface can be checked against the app's contracts while it is drawn, before any binding or handler
exists. Each key is exactly one of seven sources:

| Source | Example | What the key holds |
| --- | --- | --- |
| A query or a lookup | `"customers": {"query": "customers"}` | its answer: a page (`{data, pagination}`) or a record |
| A query with its own args | `"customer": {"query": "customer", "args": {"id": "/customerId"}}` | the same, each arg read from the path it names |
| A query's args | `"customersArgs": {"argsOf": "customers"}` | the args of the query under another key, with a page's `pageIndex`, `pageSize`, `search`, `sortBy`, `sortDirection` |
| A form a command sends | `"draft": {"sends": "addCustomer"}` | the fields the add form edits, by the command's input names |
| A draft of a record | `"contactDraft": {"draft": "customer"}` | an edit copy of the lookup's record under another key |
| Page state | `"tab": {"local": true}` | a value the page keeps itself |
| Page state in the URL | `"week": {"url": "week"}` | a value kept in the URL's search parameter |
| A route param | `"customerId": {"param": "customerId"}` | the route's `$customerId`, as text, read only |

`npm run surfaces` refuses a surface without `data`, a path a component binds that `data` does not
name, a query or command no contract declares, and a field the contract lacks or holds as another
type (`/customers/data/*/nickname`: "it has address, id, name, phone"). A query's key is typed by
the contract's answer, so the generated type is exactly what the server sends. Which command an
event runs stays the binding's (an event is not a command: `sayOnMyWay` may run `onMyWay`).

### A record's page: route params

A page about one record (`/customers/$customerId`) declares the route's param in its data and
passes it on by path, to the queries that belong to the record and to the commands that change it:

```json
"data": {
  "customerId": { "param": "customerId" },
  "customer": { "query": "customer", "args": { "id": "/customerId" } },
  "properties": { "query": "properties", "args": { "customerId": "/customerId" } },
  "propertiesArgs": { "argsOf": "properties" }
}
```

```json
{ "id": "addProperty", "component": "Button", "label": "Add", "action": { "event": { "name": "addProperty",
  "context": { "customerId": { "@path": "/customerId" }, "address": { "@path": "/draft/address" } } } } }
```

So the surface says whose properties these are, and `go tool roux requires` lists `customerId` as
an arg of `properties` and a field of `addProperty`. A query's `args` are its own args only (a
page's `pageIndex`, `sortBy` and the rest stay under its `argsOf` key), each a path the data names.
`npm run surfaces` and `go tool roux check` refuse:

- a param nothing reads (`paramUnused`): pass it in a query's `args` or an event's context;
- a component that writes a param (`paramWritten`): a field's `value`, a table's paging or a
  calendar's range bound to it. The route owns the value; bind the component to a
  `{"local": true}` key. A command's `onSuccess` that sets or resets a param is refused when the
  surface renders;
- a route's `$param` that the surface it renders doesn't declare (`paramNotDeclared`), and a
  declared param that a route rendering the surface lacks (`paramNotInRoute`); a surface no route
  renders yet (drawn first) has neither, and `requires` says the route it needs;
- an arg whose path the data doesn't name (`argUnnamedPath`), and an arg the query's contract
  doesn't take (`unknownArg`, `check` only).

A query that takes nothing from the page's params is not refused (a dropdown's choices are the
same on every record's page), but `requires` says so: `query dogs (not declared): ...; takes
nothing from the page's $clientId`, which is where a list of every record's rows shows.

A button's `action` is an event: a name the binding gives a command, and a `context` that carries
values from the data to it. A form's fields carry no rules of their own: they take them from the
command ([Forms](#forms)).

A `FilterChips` bound to a query's arg (`"value": {"@path": "/itemsArgs/when"}`) filters that query: choosing a
chip writes its value to the arg, and the list answers again. It needs no `Form`.

A `Calendar` writes the range it shows to its `from` and `to` paths, and its query reads them, as a table's query
reads its pager's `pageIndex`. The query takes `from` and `to` as dates (`date?` args in its contract), and the binding
passes them:

```ts
items: query("items", { from: d.itemsArgs.from, to: d.itemsArgs.to }),
itemsArgs: local({ from: "", to: "" }),
week: url("week", ""),
view: url("view", "week"),
```

The runtime fetches the whole range, page after page, and refuses a Calendar whose rows are not a query's answer,
whose query doesn't read its `from` and `to`, or that offers a switch (two views or layouts) with no path for it.

The catalog's components and their props are listed in [The A2UI catalog](a2ui-catalog.md). A
misspelled prop passes A2UI's validation and draws nothing, so copy props from there.

Three props shape how a screen looks: a `tone` (`neutral`, `info`, `success`, `warning` or `error`) colors a
component, and a rule list makes it follow the data (a `Stat`'s `"tone": [{ "if": { "@path":
"/counts/anyOverdue" }, "then": "error" }, { "then": "neutral" }]`: the first rule whose `if` is true wins, and a
last rule without `if` is the otherwise); a DataTable column's `emptyText` is what a cell shows, muted, when its
value is missing (`null`, `""` or an empty list); and a Button or a Checkbox in a Row takes its own width
and lines up with the bottom of the fields beside it.

## Forms

A `Form` names its submit Button (`"submit": "add"`), which sits in the Form's `actions`, with the fields in
the Form's one `child`; the Button's event's `context` names the command's inputs: each
entry sends a path (`"title": { "@path": "/draft/title" }`). A field bound to that path takes that
input's rule from the contract (`commandSchemas`, [Queries and commands](cqrs.md#limits)), so the
surface writes no rule and no message:

- the field shows the rule: an asterisk when the input is required, the most characters a text
  takes (`maxLength`), and its message on blur, in the server's words (`Must not be blank`, `Must
  be between 1 and 120 characters`);
- the submit (a click, or Enter in a field) checks every field and sends nothing while one fails;
- each value goes as its rule reads it: text trimmed, an optional one left blank as `null`;
- the binding's `build` gets each entry as its rule read it, and its type says so: an optional
  input's entry is `string | null`. A `build` that throws sends nothing and says so in a toast
  (`"addItem": its build threw: TypeError: ...`);
- a problem the server answers shows under the field that sends its input (`assigneeIds.0` under
  the field sending `assigneeIds`), and any other (`version`, a stale record) is a line of roux's
  `Could not save` toast (`version: Must not be empty`), so nothing the server says goes unseen. An edit clears the field's message; the next
  submit replaces them all.

A `CheckboxGroup` or a `MultiSelect` fills a list input (`"assigneeIds": { "type": "id[]", "max": 50 }`):
a `CheckboxGroup` draws a checkbox per option, for a short fixed list; a `MultiSelect` shows the chosen ones as chips
above a search box, for a longer or growing one (Roux The Day's item page assigns people with one). Either's value is a
path holding the chosen values, and its `options` a list of `{value, label}`, literal or bound to a lookup's answer.
Roux The Day's Add row assigns people from its `assignable` lookup:

```json
{
  "id": "draftAssignees",
  "component": "CheckboxGroup",
  "label": "Assigned to",
  "value": { "@path": "/draft/assigneeIds" },
  "options": { "@path": "/assignable/people" }
}
```

The binding reads `assignable: query("assignable")` and keeps `draft: local({ ..., assigneeIds: [] })`;
the submit's context sends `"assigneeIds": { "@path": "/draft/assigneeIds" }`. The rule shows as a
text field's does (an asterisk for a `min` of 1, `Must not be empty`), a reset after the
save unticks every box without a message.

A `NumberInput` fills a number input (`{ "type": "integer", "min": 0, "max": 1440, "optional": true }`)
and a `Checkbox` a yes-or-no one (`"done": "boolean?"`). Roux The Day's Add row has both:

```json
{ "id": "draftEstimate", "component": "NumberInput", "label": "Estimate (minutes)", "value": { "@path": "/draft/estimate" } },
{ "id": "draftDone", "component": "Checkbox", "label": "Done", "value": { "@path": "/draft/done" } }
```

The binding starts them `draft: local({ ..., estimate: null, done: false })`. A `NumberInput` the person
empties holds `null`, and an optional number left empty is sent as `null`. A reset after the save empties the number and unticks the box, without a message.

A `MoneyInput` fills an amount of money (`"cost": "money?"`) and a `DateTimeInput` a moment
(`"finishedAt": "moment?"`). Roux The Day's Add form has both, on its second line:

```json
{ "id": "draftCost", "component": "MoneyInput", "label": "Cost", "value": { "@path": "/draft/cost" }, "min": 0 },
{ "id": "draftFinishedAt", "component": "DateTimeInput", "label": "Finished at", "type": "datetime", "value": { "@path": "/draft/finishedAt" } }
```

The binding starts them `draft: local({ ..., cost: null, finishedAt: "" })`. The MoneyInput's amount is typed
in the organization's locale (`1,234.50`; `1.234,50` in de-DE) and its path holds
`{ "minorUnits": 123450, "currency": "USD" }` in the organization's currency (`null` while the box is empty or
holds no amount), which the submit sends as it is ([Money](money.md)); `"min": 0` refuses a negative amount as
the person types. The
DateTimeInput's path holds the instant (`2026-11-25T14:30:00.000Z`), typed and shown in the organization's
time zone. Left empty, an optional one is sent as `null`.

A filter or search row is not a Form: its fields have no submit, no rules and no action. A field bound to
the query's args refetches the list as it changes; `roux new surface` refuses one that sends an event. A filter's
show-everything option is `""`, and the list's `emptyText` says when nothing matches: a rule list whose `if` is
`required` of the search's path, or `or` of each filter's, and whose last rule, with only a `then`, is the text for an
empty list ([The A2UI catalog](a2ui-catalog.md) has the rules). Text is never true, so an `if` bound straight to the
search's path never wins; `npm run surfaces` refuses it and names `required`. `<Surface>` checks
every Form against its command when it starts, and refuses, naming the fix:

- `Form "addForm": its submit "save" names no Button inside it; set "submit" to the id of the Button that saves
  it, and put that Button in the Form's actions`;
- `TextField "draftTitle": "required" is gone: a field's rules come from its command's input in
  the contract` (the same for `serverError`, and for every other field);
- `Form "addForm": its submit "addItem" is not bound to a command; bind it with command(...)` (a
  submit bound with `navigate`; one left for later with `none()` is fine until it is bound);
- `TextField "draftNotes": no submit of its Form sends /draft/notes; add it to the submit's
  context, or move the field out of the Form`;
- `TextField "a" and TextField "b" are both bound to /draft/title; a path is one field's`;
- `TextField "draftTitle": its value is not bound to a path; bind it with { "@path": "/..." }`;
- `Form "addForm": its submit sends "colour", which addItem does not take`;
- `TextField "draftWho": addItem's "assigneeIds" is a list, which a TextField can't fill; draw a
  CheckboxGroup for it` (a `Select` is refused the same way, and the fix names the field the input
  needs: `NumberInput`, `Checkbox`, `MoneyInput`, `DateTimeInput with "type": "date"`, `"time"` or
  `"datetime"`);
- `CheckboxGroup "draftWho": addItem's "title" is text, which a CheckboxGroup can't fill; it sends a
  list (id[] in the contract)`, and the same for a `MultiSelect`, a `NumberInput` (`it sends a number (integer or
  number in the contract)`), a `Checkbox` (`it sends a yes or no (boolean in the contract)`), a
  `MoneyInput` (`it sends an amount of money (money in the contract)`) or a `DateTimeInput` (`it
  sends a date (date in the contract)`, `a time (time in the contract)` or `a moment (moment in the
  contract)`, by its `type`) sent as anything else;
- `Form "addForm": addItem needs "day"; add it to the submit's context`: a required input that
  neither the context nor the binding's `build` gives. A `build` that adds one (an id from the
  page) satisfies it.

## The generated types

`npm run surfaces` runs `roux-surface-types` on every surface, writing `<id>.surface.gen.ts` beside
each `<id>.surface.json`:

```ts
// Generated from items.surface.json and the typed catalog. Do not edit.
import type { Pagination } from "@jwcarman/roux-web/surface";

export interface ItemsSurfaceData {
  counts: { open: number };
  itemsArgs: { pageIndex: number; sortBy: string; sortDirection: "ASC" | "DESC" };
  items: { data: { day: string | null; title: string | null; id: string }[]; pagination: Pagination };
  draft: { title: string };
}

export interface ItemsSurfaceEvents {
  addItem: { title: string };
}

/** The items surface, for its binding: its data, its events, and what fills each path (its data block). */
export type ItemsSurface = {
  data: ItemsSurfaceData;
  events: ItemsSurfaceEvents;
  sources: {
    counts: { query: "itemCounts" };
    itemsArgs: { argsOf: "items" };
    items: { query: "items" };
    draft: { sends: "addItem" };
  };
};
```

Each bound prop's catalog type says what its path must hold, and the uses of each top-level path
merge into one type. A table's rows are a page (`{data, pagination}`); its row type comes from the
fields its columns name, typed by each column's `format` (`date` → `string`, `yyyy-mm-dd`, as a
contract's dates are; `money` → `Money`; no format → `string`; `null` for an empty cell); a `link`'s params are fields the row must have. A
`Stat`'s value is its format's type, a `number` by default. An event's type is its context, each
value typed from the data. One path used as two different types is an error naming the path and
both uses (a date and a text are two, though both are written `string`); a surface the generator can't type is refused, never guessed. Paths are absolute
(`"/draft/name"`; a relative `"name"` is an error), and a Column or Row lists its children by id (a
`{componentId, path}` template is an error until surfaces support them).

`roux-surface-types --check` writes nothing and exits 1 naming each generated file that is missing
or stale, with the command that fixes it. `roux-surface-types --json` writes nothing and compares
nothing (a surface being drawn has no generated file yet): it checks every surface and prints every
problem as data, `{"version": 1, "findings": [{"file", "code", "component", "prop", "path",
"message"}]}`, exit 1 when there is one. A surface reports all its problems at once, not the first.
The command's logic is `runSurfaceTypes(args, io)`, with its file access passed in as a
`SurfaceTypesIo`; the generator itself is `surfaceTypes(surface, catalog, contracts)`, from
`@jwcarman/roux-web/a2ui`. `Money` and `Pagination` are exported from `@jwcarman/roux-web/surface`
for the generated files.

### What a drawn surface requires: `go tool roux requires`

A surface drawn before its contract exists says what the contract must supply. The flow:

1. The designer draws the surfaces, each naming its paths in `data`, and runs
   `go tool roux requires` until it exits 0. Exit 1 lists the surfaces' own problems (the ones
   `go tool roux check` prints for a surface), never a missing query or command: those are the
   contract's. With the surfaces right, contracts that don't load are `contractInvalid` findings,
   as `go tool roux check` gives them, and nothing is listed.
2. The architect writes or extends the contracts from its list, plus what the business needs that no
   page shows.
3. `go tool roux generate`, then `go tool roux check` until clean. A contract finding goes back to
   step 2, a surface finding to step 1. Then the server and the page's binding and route
   (`roux new surface` keeps the drawn surface).

For a customers list with search, a status filter, an add form with a Region select whose options a
lookup fills, and a Close action on each row, before any contract:

```
surfaces are right. The contracts must supply:
  query customers (not declared): data/*/id (text), data/*/name (text), data/*/phone (text), data/*/status (text); sorts NAME, STATUS
  lookup customerChoices (not declared): regions/*/description (text) optional, regions/*/inactive (boolean) optional, regions/*/label (text), regions/*/value (text)
  args customers (not declared): search (text), status (text)
  command addCustomer (not declared): name (text), phone (text), regionId (text)
  command closeCustomer (not declared): customerId (text)
```

- **query**: a `{"query"}` key read as a page, under `data`; its pagination and its paging args
  (`pageIndex`, `pageSize`, `sortBy`, `sortDirection`) are roux's and not listed.
- **lookup**: a `{"query"}` key read as one record, or copied by a `{"draft"}`.
- **args**: the query's args its `{"argsOf"}` key's paths read. `search` is one: a search box needs
  the query's `"search": true`.
- **command**: each event. Its fields are its input: what the event's `context` carries, from a
  form's fields or from the row (`"context": {"customerId": "id"}` adds `customerId`).
- **optional**: every surface reading the field gets along without it (a Select option's
  `description`), so the contract may leave it out. Every other field is required.
- **sorts**: a query's, each sort its tables' columns name; the contract's `sorts` must hold them.
- A query read as a page on one surface and as a record on another is a finding, `readTwoWays`: read
  it one way, or name another query.

Once a name is declared, its line names the contract file and what it lacks (`add data/*/email
(text); sorts STATUS`), or says `supplied`. `--json` (version 1) gives each requirement's `kind`,
`name`, `files`, `fields` (`path`, `types`, `optional`) and a query's `sorts`; with `declared` (the
contract file, the entry and each type it names, as written), `missing` and `missingSorts`; and
`app`: app.json's roles with their grants and every permission with its contract file, so the
architect names permissions that exist. The skill's surfaces card carries the whole example, surface and contract, built by CI.

### Checking every surface: `go tool roux check`

`go tool roux check` checks every surface under `frontend/src` (by running the front end's
`roux-surface-types --json`) along with `app.json` ([Roles](roles.md#checking-appjson)), and needs no
build, binding, handler or database: only the contract files, `app.json` and the surfaces. Run it
before finishing:

```
surfaces are wrong:
  frontend/src/customers/customers.surface.json: count's text: customers's count binds /customersNote, which data does not name: add it to "data" ({"query": ...}, {"argsOf": ...} or {"sends": ...}), or bind a path it names.
```

Stale generated files are one finding naming `go tool roux generate`, and the surfaces wait for it
(they are checked against `contract.gen.json`). A front end without roux-web installed is a finding
naming `npm ci` in `frontend`: a skipped check is never reported as passed.

## The binding

```ts
import { bind } from "../surfaces";
import type { ItemsSurface } from "./items.surface.gen";

export const itemsBinding = bind<ItemsSurface>(({ d, query, local, command, none }) => ({
  data: {
    items: query("items", {
      pageIndex: d.itemsArgs.pageIndex,
      sortBy: d.itemsArgs.sortBy,
      sortDirection: d.itemsArgs.sortDirection,
    }),
    counts: query("itemCounts"),
    itemsArgs: local({ pageIndex: 0, sortBy: "DAY", sortDirection: "ASC" }),
    draft: local({ title: "" }),
  },
  events: {
    addItem: command("addItem", (item) => ({ title: item.title, day: null }), {
      onSuccess: [{ reset: d.draft }, { toast: "Item added" }],
    }),
  },
}));
```

- `d` is the surface's data as typed paths: `d.itemsArgs.pageIndex` is a `Ref` to
  `/itemsArgs/pageIndex`.
- A table's `pageIndex`, `sortBy` and `sortDirection` are the paths its pager and sortable headers
  write, and its query reads the same paths: that is how Next page reaches the server. A query
  declared with `cqrs.NoArgs` still takes these (and `pageSize`, `search`); it takes no filters.
  Their `local` starts at the query's `defaultSort` and `defaultSortDirection` (`roux new surface`
  writes both from the contract).
- `bind<ItemsSurface>` takes the surface's generated type. A path filled from another source than
  the surface's `data` names does not compile: a `{"query": "items"}` key takes `query("items", ...)`,
  an `{"url": ...}` key takes `url(...)`, a `{"draft": ...}` key takes `draft(...)`, and an `argsOf`,
  `sends` or `local` key takes `local(...)`.
- `data` names every top-level path. `query(name, args)` fills it from a query or lookup; each arg
  is a value, or a path the arg is read from. `local(initial)` is a value the surface keeps itself.
  `url(param, initial)` is a text value kept in the URL's search parameter `param`: it starts from
  the URL (or `initial`), each change is a new history entry, so Back undoes it and a shared link
  or a refresh keeps it, and at `initial` it is left out of the URL. `param(name)` fills a
  `{"param": ...}` key from the route's `$name` (`customerId: param("customerId")` on
  `/customers/$customerId`), and the args the data block declares read it by path
  (`query("customer", { id: d.customerId })`); a new id refetches. A surface whose route lacks the
  param, or whose binding passes a declared arg from another path, is refused when it renders,
  naming the fix. `draft(query(name, args))` is a copy of a record a lookup answers, for a Form that
  edits it ([Editing a record](#editing-a-record)).
- `events` names every event. `command(name, build, { confirm, onSuccess })` runs the command with the input
  `build` makes from what the event carries, each entry read by its input's rule first. A record's id
  comes in the event's context like any other value (`"customerId": {"@path": "/customerId"}`), so
  `build` is most often `(property) => property`; `navigate(to)` goes to another page of the app,
  with no command; `none()` leaves an event for later, and clicking it says it isn't bound yet.
- The server's problems land under the fields that send them ([Forms](#forms)). `onSuccess` steps
  run in order:
  `{ reset: d.draft }` puts a path back to its `local` value (a `draft` to a fresh copy of its record), `{ set: d.x, value }` sets one,
  `{ toast: "..." }` tells the person, and `{ navigate: to }`, last if it is there at all, goes to
  another page. To a route with `$params`, it says how to fill them from the command's result:
  `{ navigate: "/customers/$customerId", params: (added) => ({ customerId: added.id }) }`, so an
  add lands on the new record's page.
- `confirm` asks before a command that can't be undone, in the app's one confirmation dialog (the
  one `useConfirm` opens), and sends it only when the person confirms; Cancel sends nothing:
  `command("deleteItem", (item) => item, { confirm: { title: "Delete this
  item?", message: "It is gone for everyone on the team.", confirmLabel: "Delete", destructive: true
  }, onSuccess: [{ toast: "Item deleted" }, { navigate: "/items" }] })`.

## Moving between screens

A drawing of several screens is several surfaces, each on its own route, and the bindings move
between them. A list with an "Add customer" button and a form with Cancel and Save:

```ts
export const customersBinding = bind<CustomersSurface>(({ query, navigate }) => ({
  data: { customers: query("customers") },
  events: { openNewCustomer: navigate("/customers/new") },
}));

export const newCustomerBinding = bind<NewCustomerSurface>(({ local, command, navigate }) => ({
  data: { draft: local(emptyCustomer) },
  events: {
    cancelNewCustomer: navigate("/customers"),
    saveCustomer: command("addCustomer", (customer) => customer, {
      onSuccess: [{ toast: "Customer saved" }, { navigate: "/customers" }],
    }),
  },
}));
```

`to` is checked against the app's routes, as a navigation entry's is: a route that doesn't exist
fails to compile, naming it. A route with a `$param` needs `params`, and only after a command,
whose result fills them: a `params` that names another param, or a result field the command
doesn't answer, fails to compile. Nothing may follow `{ navigate }` in `onSuccess`, since it would
run on a page that no longer shows the surface. A toast before it still
shows on the next page. A refused command stays where it is.

### A page's title

Every surface starts with one `PageHeader`: the page's `title`, fixed or bound to the record's name,
at the size every page's title takes. A record's page gives it `back`, an arrow before the title to
the list the record belongs to; its `actions` are the page's Buttons and Dialogs, at the title's far
side:

```json
{
  "id": "header",
  "component": "PageHeader",
  "title": { "@path": "/item/title" },
  "back": { "to": "/items", "label": "All items" },
  "actions": ["remove"]
}
```

There is no other way to title a page: the catalog has no `Heading`.

### Adding in a dialog, acting on a row

A list's page adds a record in a `Dialog`: a button in the page's `PageHeader` actions,
that opens the add Form over the page. It closes once a command one of its Buttons sends succeeds
(after the `onSuccess` steps' reset and toast; a `navigate` leaves the page anyway), and stays open
showing a refusal under its field. The Dialog puts a Cancel in the Form's action row, before the submit
Button, on the right; write no Cancel Button yourself, and list only the submit in the Form's `actions`. The binding is the Form's, as on any page:

```json
{ "id": "header", "component": "PageHeader", "title": "Customers", "actions": ["adding"] },
{ "id": "adding", "component": "Dialog", "label": "New customer", "title": "Add a customer", "children": ["addForm"] }
```

A Dialog that changes the record on its page instead (a job's Schedule) takes `"adds": false`, so its button
has no plus icon, and `"variant": "outline"` when another action on the page is the solid one.

A DataTable's `actions` are buttons at the end of each row. Each sends its event carrying the row's
fields its `context` names, and the binding runs a command with them, as a Button's event:

```json
"actions": [{ "label": "Retire", "event": "retirePriceItem", "context": { "id": "id" }, "when": "canRetire" }]
```

```ts
retirePriceItem: command("retirePriceItem", (row) => row, { onSuccess: [{ toast: "Service retired" }] }),
```

`when` names a yes-or-no field of the row: the button shows only where it is true, so the server's
row says what may be done (`canRetire`, `canRestore`). The context sends each field as the row holds
it: a row's `version` is a number, so a command that checks the version (`completeJob {id,
version}`) runs from the row, with no page of its own. Two actions, or an action and a Button, that
send one event with different contexts are refused by `npm run surfaces`.

A table that can't reach its next page is refused, never drawn with a dead pager. `npm run
surfaces` refuses a `DataTable` without `pageIndex`, `sortBy` or `sortDirection` (*"t has no
pageIndex, which a DataTable always needs; bind it, e.g. "pageIndex": {"@path":
"/customersArgs/pageIndex"}"*). `<Surface>` refuses, when it renders, a table whose rows are not a
query's answer, or whose query doesn't read one of those paths (*"table writes pageIndex to
/customersArgs/pageIndex, but the customers query doesn't read it, so the table's pager would do
nothing: pass pageIndex: d.customersArgs.pageIndex to query("customers", ...) in the binding"*). The
route's test renders the surface, so either fails the build's tests.

### Editing a record

A Form that changes a record edits a draft copied from it. The binding names the draft
`draft(query(...))`, the same lookup the page shows the record from (react-query asks for it once):

```ts
export const customerBinding = bind<CustomerSurface>(({ d, draft, param, query, command }) => ({
  data: {
    customerId: param("customerId"),
    customer: query("customer", { id: d.customerId }),
    contactDraft: draft(query("customer", { id: d.customerId })),
  },
  events: {
    editCustomer: command("editCustomer", (contact) => contact, {
      onSuccess: [{ toast: "Contact saved" }],
    }),
  },
}));
```

The Form sits in a Dialog with `"adds": false` (an Edit button beside the Card's title, in its
`actions`), its fields bound under the draft (`/contactDraft/name`), and its submit Button sends the
record's id and `version` beside them:

```json
{ "id": "saveContact", "component": "Button", "label": "Save", "action": { "event": { "name": "editCustomer",
  "context": { "id": { "@path": "/customerId" }, "name": { "@path": "/contactDraft/name" },
  "version": { "@path": "/contactDraft/version" } } } } }
```

- The draft is copied when the record first comes, again each time a Dialog whose fields edit it
  opens (an edit cancelled before is gone), and on `{ reset: d.contactDraft }`, from the record as
  the command left it. A refetch in between leaves what is typed alone.
- The draft holds the record as the lookup answers it, field for field: an amount is its
  `{ minorUnits, currency }` (or `null`), a time `"14:30"`, a yes-or-no `true` or `false`; the
  `version` is copied with the rest.
- `version` is the one path a context may send that no component shows: `npm run surfaces` types it
  a `number` on the draft. The command's input takes it, and the service refuses a stale one with
  `problem.StaleVersion()` (`409`, [CQRS](cqrs.md)). The refusal is toasted and the Dialog stays
  open; Cancel and Edit again start from the record as it is now.
- The record must hold every field the draft does: `draft(query("customer", ...))` for a surface
  whose draft has a field the customer lacks does not compile, naming the field.
- A Form that sets a record up fresh (Schedule on a job with no schedule) still edits a draft of it:
  the fields start empty where the record has nothing.
- A `local(...)` draft whose Button sends a path no field edits and its first value lacks
  (`/draft/version` from `local({ name: "" })`) is refused when the surface renders, naming the path
  and the fix: add it to the first value, or make the draft a copy of a record with `draft(...)`.

It does not compile when a path or an event is left out, when a query's answer lacks a field the
surface shows, when an arg isn't one the query takes, or when a command's input misses a member: the
error is at the binding's line, naming what's missing. `bind` returns a `Binding`, which only
`<Surface>` reads.

Define each binding at module level. A `bind()` inside a component, or anywhere in render, is a new
binding on every render, and a new binding restarts the surface.

## Rendering

```tsx
export const Route = createFileRoute("/_signedIn/items/")({
  beforeLoad: ({ context }) => requirePermission(context.me, ITEMS_READ),
  component: () => <Surface surface={itemsSurface} binding={itemsBinding} />,
});
```

`<Surface>` draws the JSON with `surfaceComponents`, the catalog's Chakra implementation, through the
A2UI React renderer, on a data model that starts from the binding's `local` values. It belongs in a
route: a table's `link` columns are TanStack Router links.

What the runtime does, so the drawing doesn't have to:

- **Queries** run through TanStack Query, keyed by name and resolved args. A change to a path an arg
  reads refetches; a change to any arg but the page sets the page back to 0, since page 3 of the old
  filter is not a page of the new one. The last page stays on screen while the next loads.
- **Loading.** This round the surface shows a skeleton until each of its queries has answered once.
  A first-load failure shows the error with Retry in its place; a `410` (an [emailed
  link](email.md#emailed-links) that no longer works) shows "This link no longer works", with no
  Retry, since trying again can't help. (A skeleton and an error at each
  query's own place on the surface come later.)
- **Commands** run one at a time per event, each with an `Idempotency-Key`: a fresh key per attempt,
  kept after a failure so a retry reuses it, renewed after a success. A key reused after a network
  failure replays the stored result even if the draft changed since ([Queries and
  commands](cqrs.md#the-command-log-and-idempotency)).
- **After a success** the queries that depend on the command's events refetch, and then `onSuccess`
  runs, so the toast comes once the list shows the change.
- **Refusals.** A `problem.Validation` shows each message under the field that sends its input. Any
  other refusal, or a field problem no field sends, is roux's error toast, and the form keeps what
  was typed. A lost session goes to sign-in, as everywhere in roux-web.

## Testing

A surface is tested through its route, with MSW answering in the server's shapes, as the rest of an
app's front end is ([Testing](testing.md)):

```tsx
server.use(
  http.get("/api/queries/labels", () => HttpResponse.json(pageOf(rows, { pageIndex: 0, pageSize: 25 }))),
  http.post("/api/commands/addLabel", () => HttpResponse.json({ result: { id: "l-2" }, events: ["labelsChanged"] })),
);
renderRoute("/labels", { permissions: [LABELS_READ, LABELS_MANAGE] });
const table = await screen.findByRole("table", {}, { timeout: 5000 });
```

Test what the person does: the list and what each filter asks for (the request's query string), an
add (the command's body, the refreshed list, the toast, the cleared draft), a server field error
under its field (`invalidFields`), and the guard. The first render loads the A2UI runtime, so the
first wait gets a longer timeout. Playwright tests drive the same screen in a browser.

## Known limits

This round, a surface can't do everything a hand-written page could:

- **No permission gating inside a surface.** A person without the write permission sees the form;
  the server refuses the command (`403`) and the refusal is toasted. Guard the whole route with
  `requirePermission`.
- **No tabs or composites.** A surface is one screen; a table's column links to a record's page,
  which is a surface of its own.
- **A field's options are loaded whole.** A `CheckboxGroup` draws a checkbox for each, and a `Select` or
  `MultiSelect` searches them in the browser; a list of thousands (customers, products) needs a server-searched field,
  which roux does not have yet.

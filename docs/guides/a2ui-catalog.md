# The A2UI catalog

An app's feature screens are data: [A2UI](https://a2ui.org) JSON that names components and binds their props to a data model.
roux's catalog says which components exist and what each prop takes. It is written once, in a typed format, in
`@jwcarman/roux-web/a2ui`, and everything the A2UI SDK (`@a2ui/web_core`) needs is generated from it.

The format is typed more precisely than A2UI can say: a table's rows are a page of records of some type `T`, and each
column names a field of `T`. A2UI only knows "any value" and "a string". The precise typing is what later tells a
screen's data apart (which queries it reads, which commands its buttons send); the translation lowers it to what A2UI
understands.

To use it, install the SDK beside roux-web: `@a2ui/react`, `@a2ui/web_core` and Zod 3 under the alias `zod3`
(`"zod3": "npm:zod@^3.25.76"`), as [Surfaces](surfaces.md#setting-up-an-app) shows. Zod 3 appears only in the
generated schemas, because web_core is built on it; the format itself is plain TypeScript.

## roux's catalog

`rouxCatalog` is roux's primitives, translated:

```ts
import { rouxCatalog } from "@jwcarman/roux-web/a2ui";

const catalog = rouxCatalog.catalog();           // a web_core Catalog: for MessageProcessor and renderers
const header = rouxCatalog.apis.PageHeader;      // one component's web_core API, typed
const prompt = rouxCatalog.promptEntries;        // each component's description and JSON Schema
```

- `rouxCatalog.apis` — each component's web_core API by name (a `DescribedApi`: `name`, `description`, Zod 3
  `schema`). A renderer passes it to `createComponentImplementation`; the schema's type is the props it receives.
- `rouxCatalog.componentApis` — the same APIs, in order.
- `rouxCatalog.catalog()` — a new web_core `Catalog` of the components and A2UI v1.0's check functions, under
  `CATALOG_ID` (`https://jwcarman.org/roux/a2ui/catalog-v1.json`; the old `https://jwcarman.github.io/roux/a2ui/catalog-v1.json` is deprecated). `CATALOG_VERSION` (`0.20.0`) is the catalog's
  version (0.20.0: a DataTable's, CardList's and Calendar's `emptyText` may be a rule list; 0.16.0: `MultiSelect` is new, `Select` is searchable, and an option may be `inactive`; a2ui-chakra 0.6.0; 0.15.0: the fields are a2ui-chakra's, renamed: `InputField` is `TextField` (`type` `multiline` for a long text), `SelectField` is `Select`, `MultiSelectField` is `CheckboxGroup` (a checkbox per option, no search), `NumberField` is `NumberInput`, `CheckboxField` is `Checkbox`, `MoneyField` is `MoneyInput`, `DateTimeField` is `DateTimeInput` (`type` `date`, `time` or `datetime`), and `helperText` is `description`; `Heading` is gone for `PageHeader`; a2ui-chakra 0.5.0; 0.14.0: a `delivery` format, a DataList item's `detail`; 0.13.0: a DataList item's `hideWhenEmpty`; 0.12.0: a `moment` format, a CardList's `link`, a Dialog's `adds` and `variant`; 0.11.0: `BarChart` is new; 0.10.0: `DataList` is new, a Button and a Dialog take `when`, and a click on a DataTable's row opens its first
  link column's route; 0.9.0: `Dialog` is new, a DataTable takes `actions` and a `number` column, an InputField `search` and
  `url`; 0.8.0: `MoneyField` and `DateTimeField` are new; 0.7.0: `NumberField` and `CheckboxField` are new; 0.6.0: `MultiSelectField` is new; 0.5.0: `InputField` and `SelectField` lost `required`,
  `serverError` and `@checks`; a field's rules come from its command's input).
- `rouxCatalog.document` — the A2UI catalog document (JSON), with the typed definitions under
  `metadata.extensions.roux`.
- `rouxCatalog.promptEntries` — a `PromptEntry` per component (`name`, `description`, `schema`): what a drawing
  agent reads about each one.

`PRIMITIVES` is the list of definitions roux writes itself, seven: PageHeader, FilterChips, CardList, DataList, Dialog,
DataTable and Calendar, the ones that know roux's server and router. The rest of the catalog is a2ui-chakra's
(and a2ui-chakra-charts' `BarChart`): Column, Row, Card, Text, Stat, Button, Form, TextField, Select, CheckboxGroup, MultiSelect,
NumberInput, Checkbox, MoneyInput, DateTimeInput and BarChart. `rouxCatalog.apis`, `.componentApis`, `.catalog()` and
`.promptEntries` hold roux's seven; `rouxCatalog.document` is the whole catalog's JSON, and `rouxCatalog.definition` the
a2ui-chakra definition it and the renderer are made from. Every component takes `visible` (below), and a child of a Row
or Column takes `weight`. Row and Column lay out like flexbox: `gap` (`sm`, `md`, `lg`), `justify` (start, center,
end, spaceBetween, spaceAround, spaceEvenly, stretch), `align` (start, center, end, stretch), and a child's
`weight` (its share of the spare space). A Row's children share its width equally; once the Row sets `justify`,
each takes its own width and `justify` places them, while a weighted child still grows.
A Button in a Row takes its own width and lines up with the bottom of the inputs beside it, and a Checkbox does the
same. A `Card` holds one `child` (a `Column` when it has several things), a `title`, a `description` and `tone`, and
its `actions` (Buttons, or a Dialog) sit in its footer, or in its title row with `"actionsPlacement": "header"`, which
suits a card whose actions are always in reach, as a record's Edit. A DataTable alone in a Card fills it edge to edge.
A `Text` takes `text` (Markdown works), a `size` (`sm` for fine print, `md`, `lg`) and a `tone`; it has no `muted`.

A `Form` holds the fields of something the person submits: one `child` (a `Column` or `Row` of the fields), its
`actions` (the Buttons), and `submit`, the id of the Button in its `actions` that saves it. A click on that Button, or
Enter in a one-line field, checks every field, shows each failing check, and runs the Button's action only if all
pass, so an add bar works from the keyboard. Make the submit `"variant": "solid"` (a Button is outline unless it says
so). A Form with nothing to submit (a search or filter row) is not a Form: draw its fields and Buttons without one.

```json
{ "id": "addForm", "component": "Form", "child": "addFields", "submit": "add", "actions": ["add"] }
```

Every component takes `visible`: `false` leaves it, and everything inside it, off the screen, and bound to a yes-or-no
value it shows the component only while that is true. A hidden input keeps its value. A slot whose only child shows
nothing (a Button hidden by `visible`) takes no space.

A `tone` is `neutral` (the default), `info`, `success`, `warning` or `error`: there is no `danger` and no `accent`. A
component's own `tone`, and a Stat's `trend`, may instead be a list of rules, `{ "if", "then" }`, where the first
rule whose `if` is true gives the value and a last rule without `if` is the otherwise. A column's or an item's `tones`
is not a rule list but a lookup by the value itself (`{ "Done": "success" }`).

A DataTable's, CardList's or Calendar's `emptyText`, what it says with no rows, may be a rule list too, so a list can
tell "nothing matches your search" from "nothing yet":

```json
"emptyText": [
  { "if": { "@call": "required", "args": { "value": { "@path": "/customersArgs/search" } } },
    "then": { "@call": "formatString", "args": { "value": "No customers match \"${/customersArgs/search}\"" } } },
  { "then": "No customers yet" }
]
```

Each `then` is text: written, a path to text, or a `formatString` call, which puts data into text with `${/path}`. A
text rule list ends in a rule with only a `then`, the text shown when no `if` matches; without one, or with a rule
lacking `if` before the last, the surface's types are refused, naming the rule. An `if` is a path to a yes-or-no value
or a call, and text is never true, so "the search has text" is `required` of its path, and `or`, `and` and `not` join
conditions (`{ "@call": "or", "args": { "values": [...] } }`). A filter's show-everything option has the value `""`,
so `required` of its path says the filter is on. These five, `formatString`, `required`, `and`, `or` and `not`, are
the functions a surface uses: a column's `format` formats numbers, money and dates. A column's or an item's own
`emptyText` stays plain text.

A list's total is in its page: `/customers/pagination/totalElementCount` is how many rows the query found, across every
page and after its search and filters. Bind it to a Stat's `value` (`"format": "integer"`), or put it in text with
`formatString` (`"${/customers/pagination/totalElementCount} customers"`). The page's other fields are `pageIndex`,
`pageSize`, `totalPageCount`, `hasNext` and `hasPrevious`.

`Stat` shows one headline figure: a `label`, a `value` (a number with a `format`, or a short text), and optionally a
`description` under it and a `change` with its `trend` (`up`, `down`, `flat`): "vs 1,110 last year". Its `format` is
`integer`, `decimal`, `currency` (a plain number in the app's currency), `percent` (a fraction: 0.25 is 25%), `compact`
or `money` (an amount, `{ minorUnits, currency }`). A Stat in good standing takes no `tone`; one that should warn follows
the data with a rule list, so a "Late" count is red only when something is late. Have the lookup answer a yes-or-no
beside the count (`anyLate`) for the rule to read. A DataTable column takes
`emptyText`, what the cell shows, muted, when its value is `null`, `""` or an empty list, in any format:

```json
{ "id": "late", "component": "Stat", "label": "Late", "value": { "@path": "/counts/late" },
  "tone": [{ "if": { "@path": "/counts/anyLate" }, "then": "error" }, { "then": "neutral" }] }
```

```json
{ "header": "At", "field": "at", "format": "time", "emptyText": "All day" }
```

A column's `format` is `text`, `number` (a count, `1,204`), `money`, `date`, `time`, `moment` (an instant, written
in the organization's time zone: `Dec 1, 2026, 9:30 AM`), `badge`, `list` or `boolean` (a yes or no, `Yes` or `No`); `money` and
`number` columns line up at the end of their cells, heading and all, as a ledger's do. A DataTable's `actions` are
buttons at the end of each row: each sends its `event` carrying the row's fields its `context` names (`{key: field}`),
and `when`, a yes-or-no field of the row, shows it only where that field is true. `npm run surfaces` types the event's
context from the row: a field a column shows has the column's type, `version` is the number a record's version is, and
any other field is a text (an id). It refuses an event sent with two different contexts:

```json
"actions": [{ "label": "Retire", "event": "retirePriceItem", "context": { "id": "id" }, "when": "canRetire" }]
```

So a row can send its record's version to a command that checks it, with no page of its own:
`{ "label": "Complete", "event": "completeJob", "context": { "id": "id", "version": "version" }, "when": "canComplete" }`.

A column's `link` makes its cells links to an app route, `{ "to": "/customers/$customerId", "params": { "customerId":
"id" } }`, and a click anywhere else on the row (not on a button, link or field in it) opens the first link column's
route too: put the record's own page on the first linked column. The linked cell stays a real link, for the keyboard
and a screen reader.

A Button's or a Dialog's `visible`, bound to a yes-or-no value, shows it only while that is true: what the record on
the page allows now, as a row action's `when` (above) does for a row. The server's record says it (`canSend`,
`canDecide`), so the page never offers what the server would refuse; a hidden Button takes no room in its Row:

```json
{ "id": "send", "component": "Button", "label": "Send", "visible": { "@path": "/estimate/canSend" },
  "action": { "event": { "name": "sendEstimate", "context": { "id": { "@path": "/estimate/id" } } } } }
```

`DataList` shows one record's fields as labelled values, a label beside each: how a detail page shows its record.
`record` binds to the record (a lookup's answer), and each of its `items` names a field under a `label`, with a
DataTable column's `format`, `tones` and `emptyText`. A missing value shows `emptyText`, or a muted dash without one,
and a yes or no shows `Yes` or `No` (`format: "boolean"`, a customer's "Send texts"); an item with `hideWhenEmpty: true` is left out, label and all, until its field has a value (an estimate's "Accepted
by" before anyone has accepted it). An item's `detail` names a text field that explains its value: a
button after the value (an alert icon when the value's tone is error or warning, an info icon otherwise)
opens it in a popover headed by the item's label and value, a line per line (why a delivery failed). It
shows only while the field has a value. `format: "delivery"` shows `roux_delivery.state` (a contract
`delivery`) as Delivered, Sent, Sending or Not delivered, in success, neutral or error. The labels share one column, as wide as the longest, so the values line up; `money` and `number` values sit flush
right in even-width digits, so a Totals card reads like a receipt:

```json
{ "id": "contact", "component": "DataList", "record": { "@path": "/customer" },
  "items": [{ "label": "Phone", "field": "phone" }, { "label": "Email", "field": "email" }] }
```

`BarChart` draws a few numbers per label as bars, from a lookup's list of rows (an array, not a page): money by
month, estimates won against lost. `data` is the rows and `x` names the field each bar group is labelled by. A month
is the text `YYYY-MM` (`2026-09`), which the chart labels `Sep 26`; a full date (`2026-09-01`) would label `Sep 1`, so
a lookup that answers months answers them as `YYYY-MM` text, a row for every month in range (zero when empty), as a
chart never skips one. Each of its `series` is one bar per row: `key` the row's number field, `label` its name in the
legend, and an optional `tone` (`neutral`, `info`, `success`, `warning`, `error`) that colours it by what it means; a
series with no `tone` takes the next chart colour. `format` is `integer`, `decimal`, `currency`, `percent`,
`compact` or `money` (every value an amount in one currency, `{ minorUnits, currency }`). `stacked` piles a row's
series into one bar, and `orientation` is `vertical` (columns, the default) or `horizontal` (best for long names).
The chart has its own `title` and `description` and shows `emptyText` when it has no rows, so it needs no Card of its
own, and a Chart/Table toggle makes every number readable. The picture loads on first use, so an app that shows no
chart never downloads Recharts; `@chakra-ui/charts` and `recharts` are roux-web's peer dependencies:

```json
{ "id": "decided", "component": "BarChart", "data": { "@path": "/summary/months" }, "x": "month",
  "title": "Estimates decided", "format": "money",
  "series": [{ "key": "won", "label": "Won", "tone": "success" },
             { "key": "lost", "label": "Lost", "tone": "error" }] }
```

`Dialog` is a button (`label`, after a plus icon) that opens a dialog (`title`) over the page holding its `children`: a list page's add
Form. It closes when a command one of its Buttons sends succeeds;
a refusal keeps it open, showing the problem under its field, and Cancel, Escape and its close button close it
without sending. The Dialog adds a Cancel to its Form's action row, before the submit Button, so the Form lists only its
submit in `actions`. `visible`, bound to a yes-or-no value, shows the Dialog only while that is true (a record's
`canEdit`):

```json
{ "id": "adding", "component": "Dialog", "label": "New customer", "title": "Add a customer", "children": ["addForm"] }
```

A Dialog that changes the record on the page rather than adding one (Schedule, Correct times) takes `"adds": false`,
which drops the plus icon, and `variant` (`solid`, the default, `outline` or `ghost`) as a Button's: one solid
action per page, the rest outline.

`CardList` shows a query's rows as cards, one under another: what a phone shows. `title` names the field each card is
titled by, `lines` the fields under it (`{field, format?}`, `format` `text`, `number`, `money`, `date`, `time` or
`moment`), and `badge` a field shown as a badge with its `tones`. `link`, as a DataTable column's, makes each card a
link to the record's page, the whole card a tap target:

```json
{ "id": "jobs", "component": "CardList", "rows": { "@path": "/myJobs" }, "title": "customerName",
  "lines": [{ "field": "at", "format": "time" }, { "field": "address" }],
  "link": { "to": "/today/$jobId", "params": { "jobId": "id" } } }
```

`TextField` is a text input: `label`, `value` bound to a path holding the text, and optional `description` (a line
under the input), `placeholder` and `type` (`text`, `email`, `password`, `multiline` for a longer text, `tel`
or `url`; a `tel` field writes an E.164 number, `+16145550142`, whatever was typed). `Select` picks one of `options`, a list of `{value, label}` (and an optional `description` and `inactive`), literal or
bound to a lookup's answer (a `Select` suits more than about six). It is a searchable box: typing filters the options by
label, and its list opens below it (inside the Dialog it is in). An option with `inactive: true`, such as a deactivated
person, is never offered but still shows, marked `(inactive)`, where it is already chosen. Both belong in a `Form`, sent
as a text or a choice input, whose rule they take ([Surfaces](surfaces.md#forms)).

`CheckboxGroup` picks several: a checkbox for each of `options`. `label` names it, `value` is bound to a path
holding the chosen values (a list of text), `options` is a list of `{value, label}`, literal or bound to a lookup's
answer, and `description` is optional; its `variant` is `list` (the default, a box per option in a column) or `chips`. It belongs in a `Form`, sent as a list input (`id[]` in the contract), whose
rule it takes:

```json
{
  "id": "draftAssignees",
  "component": "CheckboxGroup",
  "label": "Assigned to",
  "value": { "@path": "/draft/assigneeIds" },
  "options": { "@path": "/assignable/people" }
}
```

`MultiSelect` picks several of many: the chosen ones show as chips (each with a `Remove <label>` button) above a search
box that offers the rest. It takes `CheckboxGroup`'s `label`, `value`, `options` (with `inactive`, as `Select`'s) and
`description`, and an optional `max`, the most it lets a person choose. It belongs in a `Form`, sent as a list input,
whose rule it takes. Use a `CheckboxGroup` for a short fixed list (up to about five) and a `MultiSelect` for a longer or
growing one, such as the people an item is assigned to:

```json
{
  "id": "editAssignees",
  "component": "MultiSelect",
  "label": "Assigned to",
  "value": { "@path": "/itemDraft/assigneeIds" },
  "options": { "@path": "/item/people" }
}
```

`NumberInput` is a number input: `label`, `value` bound to a path holding a number (or `null` while the box is empty:
`number | null` in the generated types), and an optional `description`, `min`, `max`, `step` and `format`. `Checkbox`
is a checkbox: `label`, `value` bound to a path holding `true` or `false`, and an optional `description`. Both belong
in a `Form`, sent as a number input (`integer` or `number`) or a yes-or-no one (`boolean`), whose rule they take.

`MoneyInput` is an amount of money: `label`, `value` bound to a path holding `{ minorUnits, currency }`, or `null` while
the box is empty, and an optional `description`, `min` and `max` (in minor units: `"min": 0` refuses a negative amount,
which an amount that is a price or a cost wants) and `currency`. The provider gives it the organization's currency and
locale: the currency's symbol is a panel joined to the input, on the side the locale writes it (`$` before in en-US, `€`
after in de-DE), and the amount is typed as that locale writes it (`1,234.50`, `1.234,50`). A draft starts it `null`.
`DateTimeInput` is a date, a time or both, by its `type` (`date`, `time` or `datetime`; none means date), typed and shown
in the organization's time zone: `label`, `value` bound to a path holding the date (`2026-11-30`), the time (`14:30`) or
the instant (ISO, `2026-11-30T14:30:00.000Z`), or `""` while empty, and an optional `description`, `min` and `max`.
Both belong in a `Form`, sent as a `money`, a `date`, a `time` or a `moment` input, whose rule they take.

`FilterChips` is one filter as a row of chips, one chosen at a time: `label` names the group and shows above the chips, like a field's label, `value` is bound to a
data-model path, and `options` is a literal list of `{value, label}`. Choosing a chip writes its `value` to the
path, and the pressed chip is the one whose value equals the bound value (none is pressed when no option matches).
Use it for a short fixed list (up to about five) and `Select` for a longer or growing one. It needs no `Form`:

```json
{ "id": "when", "component": "FilterChips", "label": "When", "value": { "@path": "/args/when" },
  "options": [{ "value": "today", "label": "Today" }, { "value": "week", "label": "This week" }] }
```

`Calendar` shows a query's rows over time, as a calendar app does. Its `views` are a list of `day`, `workWeek` (Monday
to Friday), `week`, `month` and `agenda` (a row a day); its `layouts` a list of `stacked` (a column a day, its items one
under another) and `timeGrid` (hours down the side, each item in the hour it starts, all-day items in a strip on top;
it opens at 8 in the morning, or earlier for an earlier item; hours and times are in the organization's locale,
`9 AM` and `2:30 PM` for en-US, `09` and `14:30` for en-GB), for day, workWeek and week. One entry fixes it; two or more give a switch, the first the
default, and then `view` (or `layout`) is bound to the path the switch writes. `rows` is bound to a query's answer,
and the runtime fetches every page of it: a calendar has no pager. Past 1,000 items it shows the first and says so.

- `fields` names the row's fields: `day` (a `yyyy-mm-dd` string), `time` (optional; none, or a `null` time, is all day) and
  `title`, the text shown.
- `date` is a day in the range shown, bound to a path: Previous, Next and Today write it, and so may anything else on
  the page. Empty is today.
- `from` and `to` are always bound to paths: the Calendar writes the first and last day it shows there, and its
  query's args read them. A week follows the organization's first day of the week (`ORG_WEEK_START`); a work week is
  always Monday to Friday; a month is the whole weeks that hold it.
- `badge` colours an item by one of its fields (`{"field": "status", "tones": {"Done": "success"}}`); `link` makes each
  item a link to an app route, its params read from the row (`{"to": "/jobs/$id", "params": {"id": "id"}}`).
- `navigation: false` hides Previous, Today and Next, for a page that moves the date itself; `emptyText` is what an
  empty day says, text or a rule list.

On a phone, week, workWeek and agenda draw as the agenda, and a month shows a dot an item.

```json
{ "id": "calendar", "component": "Calendar", "rows": { "@path": "/items" },
  "views": ["week", "month"], "view": { "@path": "/view" }, "date": { "@path": "/week" },
  "from": { "@path": "/itemsArgs/from" }, "to": { "@path": "/itemsArgs/to" },
  "fields": { "day": "day", "time": "at", "title": "title" },
  "badge": { "field": "status", "tones": { "Done": "success" } } }
```

## Defining a component

A definition is built with `component(name)`, then made with `.build()` into a `ComponentDef` (plain data):

```ts
import { array, bindable, component, conditional, fieldOf, list, literal, optional, param, record, text } from "@jwcarman/roux-web/a2ui";

const T = param("T");
const DataTable = component("DataTable")
  .generic(T)
  .prop("columns", literal(array(record({ header: text, field: fieldOf(T) }))))
  .prop("rows", bindable(list(T)))
  .prop("emptyText", optional(literal(conditional(text))))
  .rule("a column's format fits its field's type")
  .describe("A paged, sortable table of records. ...")
  .build();
```

**Types.** Scalars are named after roux-web's form rules: `text`, `email`, `url`, `phone`, `date` (yyyy-mm-dd),
`time`, `number`, `integer`, `money` (`{minorUnits, currency}`), `id`, `boolean`. Then `oneOf([...])` (one of some
words), `record({...}, name?)` (named fields; a name makes it one of the app's shared records), `map(type)` (any word
to a value), `list(type)` (a page: `{data, pagination}`; every list the server sends is paged), `options(type)` (a
capped set of `{value, label}`), `array(type)` (written in the component), `param("T")` (a type parameter, declared
with `.generic(T)`) and `fieldOf(T)` (the name of a field of `T`'s records; `fieldOf(T, boolean)` one holding that
scalar, as a row action's `when` must). `conditional(type)` is the value itself or a list of `{"if", "then"}`
rules whose `then`s are values of `type`, written or bound (`emptyText` is `conditional(text)`). `optional(type)` makes a record field
optional. `nullable(scalar)` is a scalar or `null` (`nullable(number)` is `number | null` in the generated types):
a field's value while empty.

**Props.** Each prop is one of:

- `bindable(type)` — written literally or bound to the data model with `{"@path": "/..."}`;
- `literal(type)` — written in the component; it cannot be bound;
- `event()` — an action the app handles;
- `children()` — component ids, or a template `{path, componentId}` repeated for each item of a list;
- `child()` — one component id;
- `checks()` — A2UI's `@checks` on a component of your own catalog. roux's fields use none: their rules come
  from the command's input in the contract ([Surfaces](surfaces.md#forms)).

`optional(prop)` lets a prop be left out. `.childProp(name, prop)` declares a prop the component's *children* may
carry (Row's `weight`). `.rule(text)` records a rule spanning props, for checks that come later. `.describe(text)` is
what the drawing agent reads; a component without one is refused.

Misuse fails at `.build()` or before, saying what to do: two props with one name, a type parameter declared twice,
`fieldOf(U)` or `U` used without `.generic(U)`.

`PropsOf<typeof def>` is the props type a renderer receives for a definition.

## Translating

`toA2ui(defs, { catalogId, version })` translates any list of definitions into an `A2uiCatalog` — the shape of
`rouxCatalog` above. Two components with one name are refused. What A2UI can't say is lowered:

| Typed | A2UI |
|---|---|
| a bindable text-like type, `oneOf`, `fieldOf` | `DynamicString` |
| a bindable `number` or `integer` | `DynamicNumber` |
| a bindable `boolean` | `DynamicBoolean` |
| any other bindable type | `DynamicValue` |
| `fieldOf(T)` written literally | a string |
| `conditional(type)` written literally | the value, or a list of `{if: DynamicBoolean, then: <type, bound>}` |
| a child prop | an optional prop on every component |
| `children()`, `child()`, `event()`, `checks()` | `ChildList`, `Child`, `Action`, `@checks` |

The full typing is kept in the document's `metadata.extensions.roux`.

## Rendering it

`surfaceComponents`, from `@jwcarman/roux-web/surface`, is the catalog's React implementation: every primitive
drawn with Chakra, as a `Catalog<ReactCatalogComponent>` with `rouxCatalog`'s id and A2UI v1.0's check functions.
It needs `@a2ui/react` and `@a2ui/web_core` (optional peers). A `DataTable` shows the page its `rows` is bound
to, writes `pageIndex` when the person pages, and writes `sortBy` and `sortDirection` when they click a sortable
header. All three are required props, bound to paths the rows' query reads; `<Surface>` refuses a table whose
query doesn't read them, rather than draw a pager that can't reach the next page; its `link` columns are TanStack Router links, so render it inside the app's router.

## Surfaces

A screen drawn from this catalog is a surface: its JSON, the types generated from it, the binding that
makes it live and `<Surface>`, which renders it, are in [Surfaces](surfaces.md). A component the catalog
lacks is added as described in [Adding a primitive](adding-a-primitive.md).

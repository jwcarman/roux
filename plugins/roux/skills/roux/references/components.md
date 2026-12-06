# Components: the catalog's props

Purpose: the props of every component a surface can draw, for a page needing one the generated pages
lack. Form fields: `forms.md`.

## Contents

- Rules — counts, dashboards, calendars, permissions
- Names — every component's props, column formats, tones
- Example — a dashboard
- Check — how to know it is done
- Pitfalls — what goes wrong, and the fix


## Rules

- Copy prop names from here: a misspelled prop passes validation and draws nothing.
- Draw a count above a list as `Stat`s over a lookup with the list's `dependsOn`: a change then
  refreshes both.
- Draw a dashboard as one lookup answering numbers and lists (`openCount`, `months: Month[]`): a Row
  of `Stat`s, then each `BarChart` with its own `title`. Make every month in range a row (zero when
  empty): a chart never skips one. A month is a `text` `YYYY-MM` (`"2026-09"`, labelled `Sep 26`):
  a full date would label `Sep 1`. A series with no `tone` takes the next chart colour;
  `success`/`error` for good and bad.
- Colour by `tone`: `neutral` (default), `info`, `success`, `warning`, `error`: no `danger`, no
  `accent`. A `Stat` in good standing takes no `tone`; make one follow the data with `if`/`then`
  rules, first match wins, a last rule without `if` the otherwise: `"tone": [{ "if": { "@path":
  "/counts/anyOverdue" }, "then": "error" }, { "then": "neutral" }]` (`anyOverdue` a yes-or-no
  the lookup answers beside the count). Any component's own `tone`, and a `Stat`'s `trend`, take
  such rules; a column's or item's `tones` is a plain lookup by value (`{ "Done": "success" }`).
- Bind a Calendar's `date` and `view` with `url(...)`: a link then keeps them. Its query takes
  `from`/`to` as `date?` args and the binding passes them (`query("items", { from: d.itemsArgs.from,
  to: d.itemsArgs.to })`); the runtime fetches every page (1,000 items at most).
- Guard a whole route with `requirePermission`: parts of a surface can't be hidden by permission
  (the server refuses with a `403`, toasted). No tabs or composites.

## Names

Definitions: `a2ui-catalog.md`. `{ "@path": ... }` binds a prop; `[...]` is a literal list.

- `Column`, `Row`: `children` (ids), `gap` (`sm`, `md`, `lg`), `justify`, `align`; a child's `weight`.
- `PageHeader` (first on every page): `title`, `back` (`{to, label}`, a record's page), `actions` (ids).
- `Text`: `text` (Markdown), `size` (`sm` for fine print, `md`, `lg`), `tone`. No `muted`.
- `Card`: `child` (one id: a `Column` for several), `title`, `description`, `tone` (border),
  `actions` (Button or Dialog ids), `actionsPlacement` (`footer` default, or `header`: in the title
  row, for a card whose actions are always in reach).
- `Stat`: `label`, `value`, `format` (`integer`, `decimal`, `currency`, `percent`, `compact`,
  `money`: an amount `{minorUnits, currency}`), `description`, `change` (a comparison, "vs 1,110 last
  year"), `trend` (`up`, `down`, `flat`), `tone`. Give it a number, not text.
- `Button`: `label`, `action`, `icon`, `variant` (`solid` the page's main action, `outline`
  default, `ghost`), `tone` (`error` for a delete), `size`, `disabled`, `visible` (bound to a
  yes-or-no: `{ "@path": "/item/canDelete" }`; every component takes it).
- `DataTable`: `rows`, `columns` `[{header, field, sort?, format?, tones?, link?, emptyText?}]`,
  `pageIndex`, `sortBy`, `sortDirection` (always bound), `emptyText` (text, or `if`/`then` rules:
  `surfaces.md`), `actions` (row commands,
  `surfaces.md`: each `{label, event, context, when?}`, `when` the name of a yes-or-no field of the
  row, not a bound value).
- Column `format`: `text` (default), `number`, `money` (`{minorUnits, currency}`; both end-aligned),
  `phone` (an E.164 number, shown `(614) 555-0142`), `date` (`yyyy-mm-dd`), `time` (`HH:mm`), `moment` (an instant, shown in the organization's zone),
  `badge` (a status word; `tones` by value: `neutral`, `info`, `success`, `warning`, `error`),
  `list` (joined with ", "), `boolean` (`Yes`/`No`), `delivery` (a contract `delivery`).
- Column `link`: `{to, params}`, each param a row field the row must answer.
- `DataList`: `record` (a path to one record), `items` `[{label, field, format?, emptyText?,
  hideWhenEmpty?, tones?, detail?}]`; a missing field shows a dash.
- `CardList` (a phone's list): `rows`, `title`, `lines` `[{field, format?}]`, `badge`, `link`
  `{to, params}`, `emptyText`.
- `BarChart`: `data` (a lookup's list), `x` (a field), `series` `[{key, label, tone?}]` (at most 4;
  `key` a number field), `format` (`integer`, `decimal`, `currency`, `percent`, `compact`, `money`),
  `title`, `description`, `emptyText`, `stacked`, `orientation` (`vertical`, `horizontal`).
- `Form`: `submit` (the id of its submit Button), `child` (one id: a `Column` of its fields),
  `actions` (ids: the submit Button, and no Cancel in a Dialog), `title`, `description`; its fields
  are `forms.md`'s. `Dialog`: `label`, `title`, `children`, `visible` (bound to a yes-or-no),
  `adds` (`false` drops the plus), `variant`.
- `FilterChips`: `label`, `value`, `options`; outside a `Form`.
- `Calendar`: `rows`, `views` (`day`, `workWeek`, `week`, `month`, `agenda`), `layouts` (`stacked`,
  `timeGrid`), `date`, `view`, `layout`, `from`, `to` (paths it writes: the first and last day
  shown), `fields` `{day, time?, title}`, `badge` `{field, tones}`, `link` `{to, params}`,
  `navigation`, `emptyText`. One entry in `views` (or `layouts`) fixes it; two or more give a
  switch, and `view` (or `layout`) must then be a path.

## Example

A `DataTable` with formats, a status badge and a link to each record:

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

## Check

`npm run surfaces` refuses a missing required prop, naming the component and the prop; the route
test renders the page.

## Pitfalls

- A `Calendar` whose `rows` aren't a query's answer, or whose query doesn't read `from` or `to`:
  refused, naming the arg to pass.
- A `Calendar` with two or more `views` (or `layouts`) and `view` (or `layout`) not a path: refused;
  bind it (`url("view", "week")`).
- A column `format` that doesn't fit its field compiles; the cell shows the raw value.

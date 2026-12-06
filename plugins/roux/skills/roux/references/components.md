# Components: the catalog's props

Purpose: the props of every component a surface can draw, for a page needing one the generated pages
lack. Form fields: `forms.md`.

## Rules

- Copy prop names from here: a misspelled prop passes validation and draws nothing.
- Draw a count above a list as `Stat`s over a lookup with the list's `dependsOn`: a change then
  refreshes both.
- Draw a dashboard as one lookup answering numbers and lists (`openCount`, `months: Month[]`): `Stat`s
  in Cards in a Row, then each `BarChart` in a Card titled with what it shows. Make every month in
  range a row (zero when empty): a chart never skips one. A month is a first-of-month `date` with
  `xFormat: "month"`. The first series takes the app's colour; `success`/`danger` for good and bad.
- Bind a Calendar's `date` and `view` with `url(...)`: a link then keeps them. Its query takes
  `from`/`to` as `date?` args and the binding passes them (`query("items", { from: d.itemsArgs.from,
  to: d.itemsArgs.to })`); the runtime fetches every page (1,000 items at most).
- Guard a whole route with `requirePermission`: parts of a surface can't be hidden by permission
  (the server refuses with a `403`, toasted). No tabs or composites.

## Names

Definitions: `a2ui-catalog.md`. `{ "@path": ... }` binds a prop; `[...]` is a literal list.

- `Column`, `Row`: `children` (ids), `gap`, `justify`, `align`; a child's `weight`.
- `PageHeader` (first on every page): `title`, `back` (`{to, label}`, a record's page), `actions` (ids).
- `Text`: `text`, `muted`.
- `Card`: `title`, `tone`, `children`, `actions` (ids, right of the title).
- `Stat`: `label`, `value`, `format` (`number` or `money`).
- `Button`: `label`, `action`, `variant`, `disabled`, `when`.
- `DataTable`: `rows`, `columns` `[{header, field, sort?, format?, tones?, link?, emptyText?}]`,
  `pageIndex`, `sortBy`, `sortDirection` (always bound), `emptyText`, `actions` (row commands,
  `surfaces.md`).
- Column `format`: `text` (default), `number`, `money` (`{minorUnits, currency}`; both end-aligned),
  `date` (`yyyy-mm-dd`), `time` (`HH:mm`), `moment` (an instant, shown in the organization's zone),
  `badge` (a status word; `tones` by value: `neutral`, `info`, `success`, `warning`, `danger`),
  `list` (joined with ", "), `boolean` (`Yes`/`No`), `delivery` (a contract `delivery`).
- Column `link`: `{to, params}`, each param a row field the row must answer.
- `DataList`: `record` (a path to one record), `items` `[{label, field, format?, emptyText?,
  hideWhenEmpty?, tones?, detail?}]`; a missing field shows a dash.
- `CardList` (a phone's list): `rows`, `title`, `lines` `[{field, format?}]`, `badge`, `link`
  `{to, params}`, `emptyText`.
- `BarChart` (in a titled Card): `rows` (a lookup's list), `x` (a field), `xFormat` (`text`, `month`,
  `date`), `format` (`number`, `money`), `series` `[{label, field, tone?}]`, `stacked`, `emptyText`.
- `Form`: `children`; its fields are `forms.md`'s. `Dialog`: `label`, `title`, `children`, `adds`.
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

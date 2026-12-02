# Components: the catalog's props

Every component a surface can draw, and its props. The pages `roux new surface` writes use a few of
them; read this when a page needs one it doesn't have. Form fields are `forms.md`'s. Copy prop names
from here: a misspelled one draws nothing.

## Components

Components (`a2ui-catalog.md` has their definitions): `Column`, `Row` (`children`, `gap`, `justify`,
`align`; a child's `weight`), `Heading` (`text`, `size`), `Text` (`text`, `muted`), `Card` (`title`,
`tone`, `children`, `actions`: ids at the right of its title), `Stat` (`label`, `value`, `format` `number`/`money`), `Button` (`label`,
`action`, `variant`, `disabled`), `DataTable` (`rows`, `columns`, and always `pageIndex`, `sortBy`,
`sortDirection`, `emptyText`: below), `CardList` (`rows`, `title`, `lines` `[{field, format?}]`, `badge`,
`link` `{to, params}`: each card opens its record, `emptyText`; a phone's list), `BarChart` (`rows` bound to a lookup's list, `x` a field, `xFormat`
text/month/date, `format` number/money, `series` `[{label, field, tone?}]`, `stacked`, `emptyText`; in a titled
Card), `Form` (`children`) and its fields (`InputField`, `SelectField`, `MultiSelectField`, `NumberField`,
`CheckboxField`, `MoneyField`, `DateTimeField`: `forms.md`), `FilterChips` (`label`, `value`, `options`; no
`Form`), `Calendar` (`rows`, `views` of `day`/`workWeek`/`week`/`month`/`agenda`, `layouts` of
`stacked`/`timeGrid`, `date`, `view`, `layout`, `from`, `to`, `fields` `{day, time?, title}`,
`badge` `{field, tones}`, `link` `{to, params}`, `navigation`, `emptyText`).

A Calendar writes the first and last day it shows to `from` and `to` (always paths); its query takes
`from`/`to` as `date?` args and the binding reads them: `query("items", { from: d.itemsArgs.from,
to: d.itemsArgs.to })`. The runtime fetches every page (no pager; 1,000 items at most). One entry in
`views` (or `layouts`) fixes it; two or more give a switch, and `view` (or `layout`) is then a path.
`timeGrid` puts each item in the hour it starts, all-day items in a strip on top; its hours and times are in the organization's locale (`9 AM`, `2:30 PM` for en-US).
Bind `date` and `view` with `url(...)` so a link keeps them.

## A table's JSON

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
- A count above the list is a `cqrs.Lookup` (one value, not paged) drawn as `Stat`s, with the same
  `DependsOn` as the list so a change refreshes both.

## A dashboard

- A dashboard is one lookup answering a record of numbers and lists (`openCount`, `months: Month[]`): `Stat`s
  in Cards in a Row, then `BarChart`s, each in a Card titled with what it shows. The lookup makes every month in
  range a row, a month with nothing at zero: a chart never skips one. A month is a first-of-month `date` with
  `xFormat: "month"`.
- `series` `tone`: the first series takes the app's color; `success` and `danger` for good and bad (won, lost).

## A record's details

A record page shows its record in a `DataList` (`record: {"@path": "/customer"}`, `items` of
`{label, field, format?}`; a yes-or-no field takes `format: "boolean"`, shown `Yes`/`No`) inside a
Card.

## Known limits (this round)

- No permission gating of parts of a surface: a user without the write permission sees the form,
  and the server refuses it (`403`, toasted). Guard the whole route with `requirePermission`.
- No tabs or composites. A `DataTable` column may link to a route (`link`).

## Pitfalls

- A `Calendar` whose `rows` aren't a query's answer, or whose query doesn't read its `from` or `to`:
  refused, naming the arg to pass (`from: d.itemsArgs.from`).
- A `Calendar` with two or more `views` (or `layouts`) and `view` (or `layout`) not a path: refused;
  bind it (`url("view", "week")`).
- A missing prop the catalog requires: `npm run surfaces` refuses, naming the component and prop.
- A column's `format` that doesn't fit the field compiles; the cell shows the raw value.

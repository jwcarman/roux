# The A2UI catalog

The catalog is what a feature's screens (surfaces, `surfaces.md`) are drawn from. roux's A2UI
components are defined once, typed, in `@jwcarman/roux-web/a2ui`; the A2UI SDK's schemas, the
catalog document and the drawing prompt's entries are generated from them. Needs `@a2ui/react`,
`@a2ui/web_core` and `"zod3": "npm:zod@^3.25.76"` installed beside roux-web; the template installs
them.

## Contents

- Rules — how a primitive is defined and translated
- Names — the catalog's exports
- Example — a primitive end to end
- Lowering — how a prop type becomes an A2UI dynamic value
- Rendering — `surfaceComponents`, the Chakra implementation
- Surfaces — where surfaces are covered
- roux-web's React layer — lists, forms and problems in hand-written React
- Pitfalls — what goes wrong, and the fix

## Rules

- Never write an A2UI component schema by hand: define the component with `component(...)` and translate with
  `toA2ui`. roux's own seven are `PRIMITIVES`, already translated as `rouxCatalog`.
- Zod 3 only reaches the generated schemas (`zod3`); a definition is plain TypeScript.
- Every component has `.describe(...)`: the drawing agent reads it.
- Every list a component binds is a page: `list(T)` is `{data, pagination}`.
- A field reference into a generic component's records is `fieldOf(T)`, with `T` declared by `.generic(T)`.

## Names

- `rouxCatalog` (an `A2uiCatalog`): `.apis.PageHeader` (a `DescribedApi`: `name`, `description`, Zod 3 `schema`;
  pass it to `createComponentImplementation`), `.componentApis` (in order), `.catalog()` (a new web_core `Catalog`
  with v1.0's checks), `.document` (the A2UI catalog JSON; typing under `metadata.extensions.roux`),
  `.promptEntries` (a `PromptEntry` each: `name`, `description`, `schema`).
- `CATALOG_ID` (`https://jwcarman.org/roux/a2ui/catalog-v1.json`; the old `jwcarman.github.io` id is deprecated), `CATALOG_VERSION` (`0.20.0`),
  `PRIMITIVES`: roux's own seven, PageHeader, FilterChips, CardList, DataList, Dialog, DataTable,
  Calendar. The rest of the catalog is a2ui-chakra's (and a2ui-chakra-charts' BarChart): Column, Row,
  Card, Text, TextField, Select, CheckboxGroup, MultiSelect, NumberInput, Checkbox, MoneyInput, DateTimeInput, Form,
  Button, Stat, BarChart. `rouxCatalog.apis`, `.componentApis`, `.catalog()` and `.promptEntries` hold
  roux's seven; `.document` (and `.definition`, a2ui-chakra's) the whole catalog. Props by component:
  `components.md` and `forms.md`; every component takes `visible` and a child its `weight`.
  Column and Row take `gap` (sm, md, lg), `justify` (start, center, end, spaceBetween, spaceAround,
  spaceEvenly, stretch), `align` (start, center, end, stretch). A Row's children share its width
  unless `justify` is set: then each takes its own width (a weighted child still grows).
  A Form names its submit Button by `submit`, lists it in `actions` and holds its fields in one
  `child`: a click or Enter in a one-line field checks every field and runs the action only if all
  pass. A Dialog (`label`, `title`, `children`, `visible`) is a button (a plus icon before its label)
  opening its children over the page; it closes when a command its Buttons send succeeds, and adds a
  Cancel to its Form's action row before the submit; `adds: false` drops the plus (a Dialog that
  changes the record, not adds one), `variant` solid/outline/ghost as a Button's. A DataTable
  column's `format`: `text`, `number`, `money` (both end-aligned), `phone` (E.164), `date`, `time`,
  `moment` (an instant in the organization's zone), `badge`, `list`, `boolean` (`Yes`/`No`),
  `delivery` (a contract `delivery`: Delivered, Sent, Sending, Not delivered, toned); its `actions`
  are row buttons (`{label, event, context: {key: field}, when?: booleanField}`; each field sent as
  its column types it, `version` a number, others text); a click on a row opens its first `link`
  column's route, so link the record's page on its first column. A DataList (`record` bound to one
  record, `items: [{label, field, format?, emptyText?, hideWhenEmpty?, tones?, detail?}]`) shows a
  detail page's fields, a dash for a missing one; `hideWhenEmpty: true` leaves an item out until it
  has a value (an "Accepted by" not yet accepted); `detail` (a text field) puts it behind an icon
  button after the value, opening a popover (why a delivery failed). Its `money` and `number` values
  sit flush right, so a Totals DataList reads like a receipt. `visible` (bound to a yes-or-no value,
  `{"@path": "/estimate/canSend"}`) on a Button or Dialog shows it only while true. A Card's `actions`
  (ids: an add Dialog) sit in its footer, or in its title row with `actionsPlacement: "header"`.
  `tone` is `neutral`, `info`, `success`, `warning` or `error` (no `danger`, no `accent`), or a list
  of `{if?, then}` rules, first match wins. A BarChart (`data` bound to a list, not a page; `x` a
  field; `format` integer, decimal, currency, percent, compact or money; `series: [{key, label,
  tone?}]`, at most 4; `title?`, `description?`, `emptyText?`, `stacked?`, `orientation?`) draws
  money by month and the like; a month is the text `YYYY-MM`. A CardList (`rows`, `title`,
  `lines: [{field, format?}]`, `badge`, `link: {to, params}`) is a phone's list; with `link` each
  card opens its record.
- `component(name)` → `.generic(T)`, `.prop(name, prop)`, `.childProp(name, prop)`, `.rule(text)`,
  `.describe(text)`, `.build()` → `ComponentDef`. `PropsOf<typeof def>` is the renderer's props type.
- Types: `text`, `email`, `url`, `phone`, `date`, `time`, `number`, `integer`, `money`, `id`, `boolean`,
  `oneOf([...])`, `record({...}, name?)`, `map(type)`, `list(type)`, `options(type)`, `array(type)`, `param("T")`,
  `fieldOf(T)` (`fieldOf(T, boolean)`: a field of that type, a row action's `when`), `conditional(type)` (the value, or `{"if", "then"}` rules whose `then`s are `type`, written or bound; `emptyText` is `conditional(text)`), `optional(type)`, `nullable(scalar)` (`number | null`: a field's value while empty).
- Props: `bindable(type)` (literal or `{"@path"}`), `literal(type)`, `event()`, `children()` (ids; a template
  `{path, componentId}` is refused by the surface generator), `child()`, `checks()`; `optional(prop)`.
- `toA2ui(defs, { catalogId, version })` → `A2uiCatalog`.

## Example

```ts
import { bindable, component, literal, oneOf, optional, text, toA2ui } from "@jwcarman/roux-web/a2ui";

const Badge = component("Badge")
  .prop("label", bindable(text))
  .prop("tone", optional(literal(oneOf(["neutral", "warning"]))))
  .describe("A short status word.")
  .build();

const { catalog, apis } = toA2ui([Badge], { catalogId: "https://example.test/catalog.json", version: "0.1.0" });
```

## Lowering

A bindable text-like type, `oneOf` or `fieldOf` → `DynamicString`; `number`/`integer` → `DynamicNumber`;
`boolean` → `DynamicBoolean`; anything else bound → `DynamicValue`. A literal `fieldOf(T)` → a string. A literal `conditional(type)` → the value, or a list of `{if: DynamicBoolean, then: <type, bound>}`. A child prop
→ an optional prop on every component.

## Rendering

`surfaceComponents` (`@jwcarman/roux-web/surface`) is the catalog's Chakra implementation: a
`Catalog<ReactCatalogComponent>` with `rouxCatalog`'s id. Needs `@a2ui/react` and `@a2ui/web_core`. `DataTable`
shows the page `rows` is bound to; paging writes `pageIndex`, a sortable header writes `sortBy`/`sortDirection`
(all three required, read by the rows' query; `<Surface>` refuses a table whose query doesn't read them);
`link` columns are TanStack Router links, so render inside the app's router.

## Surfaces

A screen drawn from this catalog is a surface: its JSON (`SurfaceJson`), its generated types
(`surfaceTypes`, the `roux-surface-types` bin), its binding (`bind`) and `<Surface>` are
`surfaces.md`. A component the catalog lacks is added as a primitive (this reference's "Rules").

## roux-web's React layer

What the catalog's primitives and roux's built-in pages (users, sign-in, appearance) are drawn with.
A feature's screen never uses it: it is a surface. It matters when adding a primitive.

### Lists

- `/paging`: `PageParams`, `PageDto`, `PaginationDto`, `SortDirection`, `PageQuery`, `pageQuery`,
  `TableSearch`, `tableSearchOf`, `enumSearchOf`, `idSearchOf`, `dateSearchOf`, `searchTermOf`,
  `pageParamsOf`, `nextPageIndex`, `rowRange`, `queryStringOf`,
  `fetchAllPages(fetcher, params?, { maxPages })` (pages of `MAX_PAGE_SIZE`, at most `MAX_PAGES`), `InfiniteList`
  (`InfiniteListProps`), `InfiniteSelect` (`InfiniteSelectProps`), `LoadMode`.
- `/table`: `QueryTable` (`QueryTableProps`), `SimpleQueryTable` (`SimpleQueryTableProps`),
  `DebouncedSearchInput` (`DebouncedSearchInputProps`), `FilterChips` (`FilterChipsProps`,
  `FilterOption`), `SearchInput` (`SearchInputProps`), `useDebounce(value, ms)`,
  `DEFAULT_PAGE_SIZE`, `PAGE_SIZES`, `TableParams`, `useQueryTable` (`UseQueryTableOptions`,
  `UseQueryTableResult`), `TanstackTable` (`TanstackTableProps`), `TableView` (`TableViewProps`),
  `TablePagination`, `TableStatus`, `TablePageSizeSelect` (`TablePageSizeSelectProps`),
  `createSelectColumn` (`SelectColumnOptions`).

### Forms

`@jwcarman/roux-web/form`.

- Rule helpers, each in the server's words (`commandSchemas` is built from them): `text()`,
  `email()`, `url()`, `phone()`, `date()`, `time()`, `moment()`, `number()`, `integer()`,
  `boolean()`, `oneOf(values)`, `id()`, `list(rule)`, `money()` (`money.md`), with `.max(n)`,
  `.min(n)`, `.notInFuture()`, `.optional()`; `after(schema, { field, other, otherLabel })` for two
  in order. Rule types: `TextRule`, `DateRule`, `TimeRule`, `MomentRule`, `ChoiceRule`,
  `NumberRule`, `BooleanRule`, `ListRule`, `AfterRule`; `fieldRules` holds each schema's
  `FieldRule` (`{ required, maxLength?, maxItems?, kind? }`; `maxItems` is a list's `.max(n)`; `kind` is what the rule reads: `text`, `date`, `time`,
  `choice`, `number`, `list`, `boolean`, `moment`, `money`).
- A form outside a surface (roux's own pages) takes a command's rules the same way:
  `commandSchemas.updateItem.omit({ id: true, version: true })` is a page's schema.
- `useSchemaForm({ schema, defaultValues, mutation, onSuccess?, failure? })` (`SchemaFormOptions`)
  returns a `SchemaForm<S>` (`restart()`, `onSaved(listener)`); `FormDialog` (`FormDialogProps`)
  takes a `DialogForm`; `useAppForm` for a form that doesn't save; `fieldErrorsOf(problem)`. A
  long form's sections take a `SchemaForm<typeof schema>`, not `withForm` (which takes only
  `useAppForm` forms).
- Fields: `InputField`, `TextAreaField`, `NumberField`, `SelectField` (values are `SelectValue`,
  options `Option`), `MultiSelectField` (a `list(...)` field's `string[]`; options
  `MultiSelectOption` `{ value, label, inactive? }`, an inactive one shown when chosen, never offered;
  `maxItems` from the rule), `RadioGroupField`, `CheckboxField`, `MoneyField`, `DateTimeField` (an ISO instant
  as a `datetime-local` input in the organization's time zone; `DateTimeFieldProps`), with `InputFieldProps`,
  `TextAreaFieldProps`, `NumberFieldProps`, `SelectFieldProps`, `MultiSelectFieldProps`, `RadioGroupFieldProps`,
  `CheckboxFieldProps`, `FormFieldProps`; `Form`, `SubmitButton`, `ResetButton`,
  `SubmittingIndicator`.
- A custom control: `FormField` with `useFieldContext<T>()`; `useFormContext()`;
  `errorMessages(errors)`; `fieldContext` and `formContext`.
- Inputs from records: `inputOf(v)`, `numberInputOf(v)`, `timeInputOf(iso)`, `moneyInputOf(m)`; a moment's
  `DateTimeField` takes the record's instant as it is (`item.finishedAt ?? ""`). `InputField`'s `type` is an
  `InputFieldType` (`text`, `email`, `tel`, `url`, `password`, `search`, `date`, `time`): never a moment
  (`datetime-local` does not compile; the browser's zone is not the organization's).
- Dates on the wire: `parseIsoDate`, `formatIsoDate`, `parseIsoTime`, `formatIsoTime` (`/dates`).

### Problems

`@jwcarman/roux-web/problem`: `Problem` (`type`, `title`, `status`, `detail?`, `instance?`,
`errors?: FieldProblem[]`, `errorId?`), `FieldProblem` (`field`, `message`), and
`problemOf(response)` (never throws). `getJson`/`sendJson` reject with `ApiError` (`status`,
`problem`, `message` = `detail`): branch on `error instanceof ApiError` and `error.status`.

What the user sees (`failure` = the toast title passed, default `Could not save`):

| Answer | `useSchemaForm` | `useServerAction` |
| --- | --- | --- |
| 400 with `errors` | messages under their fields; unknown fields toasted | toast `failure` + `detail` (field messages not shown) |
| 400 / 403 / 404 / 409 | toast `failure` + `detail`; a 409 restarts the form from the refreshed record | toast `failure` + `detail` |
| 401 | nothing; sign-in takes over | nothing |
| 500 | toast + `Reference: <errorId>` | same |
| no answer | toast `failure` alone | same |

Outside those hooks: `notify.problem(problem, title)` (`/feedback`), `fieldErrorsOf(problem)` (`/form`).

## Pitfalls

- `fieldOf(U)` without `.generic(U)` throws at `.build()`, naming the fix; so do duplicate props and a missing
  `.describe`.
- `toA2ui` refuses two components with one name.
- A2UI's schemas don't reject unknown props: a misspelled prop name passes validation.

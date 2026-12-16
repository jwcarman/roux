// roux's catalog: a2ui-chakra's components (and a2ui-chakra-charts' BarChart) for everything generic, and roux's own
// seven, which know roux's server and router: a page's title and way back, a page's paging and sorting, rows' links, a
// calendar's range, a dialog closed by a command's success. roux's seven are an a2ui-chakra extension, so the catalog is one document and one renderer.
import { FAMILIES, defineChakraCatalog, type ChakraCatalogDefinition } from "@jwcarman/a2ui-chakra/catalog";
import { BarChartApi, charts } from "@jwcarman/a2ui-chakra-charts/catalog";
import { ROUX_VALUE_TYPES } from "./annotations";
import {
  array,
  bindable,
  boolean,
  children,
  component,
  conditional,
  date,
  fieldOf,
  integer,
  literal,
  list,
  map,
  oneOf,
  optional,
  options,
  param,
  record,
  text,
} from "./builder";
import { toA2ui, type A2uiCatalog } from "./translate";

/**
 * roux's catalog id. Up to 0.21.1 it was `https://jwcarman.github.io/roux/a2ui/catalog-v1.json`, now deprecated:
 * roux names the id on both ends (the surface it creates and the catalog it renders with), so nothing in roux
 * matches the old one.
 */
export const CATALOG_ID = "https://jwcarman.org/roux/a2ui/catalog-v1.json";
export const CATALOG_VERSION = "0.20.0";

const tone = oneOf(["neutral", "info", "success", "warning", "error"]);

const Dialog = component("Dialog")
  .prop("label", bindable(text))
  .prop("title", bindable(text))
  .prop("children", children())
  .prop("visible", optional(bindable(boolean)))
  .prop("adds", optional(literal(boolean)))
  .prop("variant", optional(literal(oneOf(["solid", "outline", "ghost"]))))
  .describe(
    "A button (label, after a plus icon) that opens a dialog (title) over the page holding its children: how a list's page adds a " +
      'record ("New customer", holding the add Form). It closes when a command one of its Buttons sends ' +
      "succeeds; Cancel, Escape and its close button close it without sending. The Dialog adds the Cancel at its " +
      "foot: give its Form no Cancel of its own, only its submit Button in the Form's actions. Put it in " +
      "the page's PageHeader actions. visible, bound to a yes-or-no value, shows it only while that is " +
      'true ({"@path": "/estimate/canEdit"}). A Dialog that acts on the record instead of adding one ("Schedule", ' +
      '"Correct times") is adds: false, which drops the plus; variant is a Button\'s (solid, outline, ghost).',
  )
  .build();

const PageHeader = component("PageHeader")
  .prop("title", bindable(text))
  .prop("back", optional(literal(record({ to: text, label: text }))))
  .prop("actions", optional(children()))
  .describe(
    "The page's title, at the top of the page: Every page starts with one, and nothing else titles a page. title is " +
      'fixed ("Customers") or bound to the record\'s name ({"@path": "/customer/name"}). back links a record\'s page to ' +
      'the list it belongs to, as an arrow before the title ({"to": "/customers", "label": "All customers"}). actions ' +
      'are the page\'s buttons and Dialogs ("New customer", "Delete"), at the title\'s far side.',
  )
  .build();

const TableRow = param("T");
const DataTable = component("DataTable")
  .generic(TableRow)
  .prop(
    "columns",
    literal(
      array(
        record({
          header: text,
          field: fieldOf(TableRow),
          sort: optional(text),
          emptyText: optional(text),
          format: optional(
            oneOf([
              "text",
              "number",
              "money",
              "phone",
              "date",
              "time",
              "moment",
              "badge",
              "delivery",
              "list",
              "boolean",
            ]),
          ),
          tones: optional(map(tone)),
          link: optional(record({ to: text, params: map(fieldOf(TableRow)) })),
        }),
      ),
    ),
  )
  .prop("rows", bindable(list(TableRow)))
  .prop("pageIndex", bindable(integer))
  .prop("sortBy", bindable(text))
  .prop("sortDirection", bindable(oneOf(["ASC", "DESC"])))
  .prop("emptyText", optional(literal(conditional(text))))
  .prop(
    "actions",
    optional(
      literal(
        array(
          record({
            label: text,
            event: text,
            context: map(fieldOf(TableRow)),
            when: optional(fieldOf(TableRow, boolean)),
          }),
        ),
      ),
    ),
  )
  .rule("a column's format fits its field's type: money for a money field, date for a date field")
  .describe(
    "A paged, sortable table of records. rows binds to a page of records in the data model; paging writes pageIndex. " +
      "pageIndex, sortBy and sortDirection are always bound to paths (the query's args read them): without them its pager and headers would do nothing. " +
      "Each column shows one field; a column with sort is sortable: clicking its header writes sortBy (the column's sort) and sortDirection. " +
      'link makes the column\'s cells links to an app route whose $params are row fields: {to: "/jobs/$id", params: {id: "id"}}; ' +
      "a click anywhere on a row opens its first link column's route, so link the record's own page on its first column. " +
      "format: date for ISO dates (yyyy-mm-dd), time for a time of day as HH:mm (10:30), moment for an instant " +
      "(2026-12-01T14:30:00Z) shown with its date and time where the organization is, money for {minorUnits, currency}, " +
      "phone for an E.164 number (+16145550142) shown as people write it, (614) 555-0142, " +
      'badge for a short status word, list for an array of strings shown joined with ", ". ' +
      "delivery for a contract field of kind delivery (roux_delivery's state): Delivered, Sent, Sending or " +
      "Not delivered, as a badge in roux's tones. " +
      'emptyText is what a column shows for a missing value (null, "" or an empty list), e.g. "All day" for a time column. ' +
      'tones colors badges by value: {"Unassigned": "warning", "Done": "success"} (neutral, info, success, warning, error). ' +
      "actions are buttons at the end of each row: each sends its event (a command the app binds) carrying row fields, " +
      'context {key: field}: {"label": "Remove", "event": "removeLine", "context": {"id": "id"}, "when": "canRemove"}; ' +
      "when names a yes-or-no field of the row, and the button shows only where it is true.",
  )
  .build();

const CardRow = param("T");
const CardList = component("CardList")
  .generic(CardRow)
  .prop("rows", bindable(list(CardRow)))
  .prop("title", literal(fieldOf(CardRow)))
  .prop(
    "lines",
    literal(
      array(
        record({
          field: fieldOf(CardRow),
          format: optional(oneOf(["text", "number", "money", "date", "time", "moment"])),
        }),
      ),
    ),
  )
  .prop("badge", optional(literal(record({ field: fieldOf(CardRow), tones: optional(map(tone)) }))))
  .prop("link", optional(literal(record({ to: text, params: map(fieldOf(CardRow)) }))))
  .prop("emptyText", optional(literal(conditional(text))))
  .rule("a line's format fits its field's type: money for a money field, date for a date field")
  .describe(
    "The phone-friendly list: one card per record. Use instead of DataTable on phone moments. " +
      "rows binds to an array in the data model; title is the field shown as each card's heading; " +
      "lines are further fields shown under it, formatted as a DataTable column's format says (text, number, money, " +
      "date, time, moment); badge shows one field as a status word, with tones mapping value to neutral, info, " +
      'success, warning or error. link makes each card a link to an app route ({"to": "/jobs/$id", "params": ' +
      '{"id": "id"}}): a tap anywhere on it opens the record\'s page.',
  )
  .build();

const ListedRecord = param("T");
const DataList = component("DataList")
  .generic(ListedRecord)
  .prop("record", bindable(ListedRecord))
  .prop(
    "items",
    literal(
      array(
        record({
          label: text,
          field: fieldOf(ListedRecord),
          format: optional(
            oneOf([
              "text",
              "number",
              "money",
              "phone",
              "date",
              "time",
              "moment",
              "badge",
              "delivery",
              "list",
              "boolean",
            ]),
          ),
          emptyText: optional(text),
          hideWhenEmpty: optional(boolean),
          tones: optional(map(tone)),
          detail: optional(fieldOf(ListedRecord, text)),
        }),
      ),
    ),
  )
  .rule("an item's format fits its field's type: money for a money field, date for a date field")
  .describe(
    "One record's fields as labelled values, a label beside each: how a detail page shows its record " +
      '(record bound to a lookup\'s answer, {"@path": "/customer"}). Each item shows one field under its label, ' +
      "formatted as a DataTable column's format says (money, phone, date, time, moment, badge with tones, list, number, " +
      "boolean: Yes or No). " +
      'A missing value (null, "" or an empty list) shows emptyText, or a muted dash without one; ' +
      "an item with hideWhenEmpty: true is left out, label and all, until its field has a value " +
      '(an estimate\'s "Accepted by" before anyone has accepted it). ' +
      "detail names a text field shown small under the value when it has one: why a delivery failed " +
      '({"label": "Delivery", "field": "delivery", "format": "delivery", "detail": "deliveryFailure"}).',
  )
  .build();

const FilterChips = component("FilterChips")
  .prop("label", bindable(text))
  .prop("value", bindable(text))
  .prop("options", literal(options(text)))
  .describe(
    "One filter as a row of chips, one chosen at a time, bound to a data-model path; options is a list of " +
      "{value, label}. Use for a short fixed list (up to about five); use Select for longer or growing " +
      "lists. Needs no Form.",
  )
  .build();

const CalendarRow = param("T");
const CALENDAR_VIEWS = oneOf(["day", "workWeek", "week", "month", "agenda"]);
const CALENDAR_LAYOUTS = oneOf(["stacked", "timeGrid"]);
const Calendar = component("Calendar")
  .generic(CalendarRow)
  .prop("rows", bindable(list(CalendarRow)))
  .prop("views", literal(array(CALENDAR_VIEWS)))
  .prop("layouts", optional(literal(array(CALENDAR_LAYOUTS))))
  .prop("date", bindable(date))
  .prop("view", optional(bindable(CALENDAR_VIEWS)))
  .prop("layout", optional(bindable(CALENDAR_LAYOUTS)))
  .prop("from", bindable(date))
  .prop("to", bindable(date))
  .prop(
    "fields",
    literal(record({ day: fieldOf(CalendarRow), time: optional(fieldOf(CalendarRow)), title: fieldOf(CalendarRow) })),
  )
  .prop("badge", optional(literal(record({ field: fieldOf(CalendarRow), tones: optional(map(tone)) }))))
  .prop("link", optional(literal(record({ to: text, params: map(fieldOf(CalendarRow)) }))))
  .prop("navigation", optional(literal(boolean)))
  .prop("emptyText", optional(literal(conditional(text))))
  .rule("a Calendar's query takes from and to as dates, read from the paths the Calendar writes")
  .describe(
    "Records over time, in the views of a calendar app: day, workWeek (Monday to Friday), week, month, agenda (a row " +
      "a day). rows binds to a query's answer; the runtime fetches every page of it, so there is no pager. " +
      "fields names the row's date field (day), its time-of-day field (time; none, or a null time, is all day) and " +
      "the text shown (title). views and layouts (stacked or timeGrid, for day, workWeek and week) are lists: one " +
      "entry fixes it, more give a switch, the first the default; bind view (and layout) to a path when there is a " +
      "switch. date is a day in the range shown (empty is today): its buttons write it, and so may anything else. " +
      "It writes from and to, the first and last day shown, which are always bound to paths: its query's args read " +
      'them. badge colours an item by a field\'s value ({"field": "status", "tones": {"Done": "success"}}); link ' +
      'makes each item a link to an app route ({"to": "/jobs/$id", "params": {"id": "id"}}). navigation: false ' +
      "hides previous, Today and next, for an app that moves it itself.",
  )
  .build();

/** roux's own components, in the order the drawing prompt lists them. */
export const PRIMITIVES = [PageHeader, FilterChips, CardList, DataList, Dialog, DataTable, Calendar] as const;

/** The a2ui-chakra components roux draws with; every other a2ui-chakra component is left out. */
const FROM_CHAKRA = new Set([
  "Column",
  "Row",
  "Card",
  "Text",
  "TextField",
  "NumberInput",
  "MoneyInput",
  "DateTimeInput",
  "Checkbox",
  "Select",
  "CheckboxGroup",
  "MultiSelect",
  "Form",
  "Button",
  "Stat",
]);

/** a2ui-chakra-charts' guidance, cut to the one chart roux offers. */
function barChartInstructions(): string {
  const lines = String(charts.instructions).split("\n");
  const lead = lines.slice(0, 1).map((line) => line.replace(" Choose by the question:", ""));
  const bar = lines
    .filter((line) => line.startsWith("- BarChart:"))
    .map((line) => line.slice("- ".length).replace(/ BarList:.*/, ""));
  const rest = lines.slice(1).filter((line) => !line.startsWith("- "));
  return [...lead, ...bar, ...rest].join("\n");
}

const own = toA2ui(PRIMITIVES, { catalogId: CATALOG_ID, version: CATALOG_VERSION });

const definition: ChakraCatalogDefinition = defineChakraCatalog({
  id: CATALOG_ID,
  dateTime: "instant",
  excludeComponents: Object.values(FAMILIES)
    .flatMap((family) => family.apis.map((api) => api.name))
    .filter((name) => !FROM_CHAKRA.has(name)),
  extensions: [
    { ...charts, apis: [BarChartApi], instructions: barChartInstructions() },
    {
      name: "roux",
      apis: own.componentApis,
      instructions: PRIMITIVES.map((def) => `${def.name}: ${def.description}`).join("\n"),
    },
  ],
});

/**
 * roux's catalog: its own seven as web_core APIs, the a2ui-chakra definition the renderer and the drawing prompt are
 * built from, and the A2UI document, carrying roux's typed definitions and valueSchema types.
 */
/**
 * The catalog document a2ui-chakra writes, with NumberInput's value typed as it is written: a2ui-chakra writes null
 * when the box is emptied but does not annotate it, so a draft starting empty would not type.
 */
function documentOf(def: ChakraCatalogDefinition): ReturnType<ChakraCatalogDefinition["catalog"]["toJson"]> {
  const json = def.catalog.toJson();
  const components = json.components as Record<string, Record<string, unknown>>;
  components.NumberInput = {
    ...components.NumberInput,
    metadata: {
      extensions: {
        com_jwcarman_valueSchema: {
          binds: { value: { mode: "readWrite", type: { anyOf: [{ type: "number" }, { type: "null" }] } } },
        },
      },
    },
  };
  return json;
}

export const rouxCatalog: A2uiCatalog<typeof PRIMITIVES> & { definition: ChakraCatalogDefinition } = {
  ...own,
  definition,
  document: {
    ...documentOf(definition),
    metadata: {
      extensions: {
        roux: { version: CATALOG_VERSION, components: [...PRIMITIVES] },
        com_jwcarman_valueSchema: { version: "1", types: ROUX_VALUE_TYPES },
      },
    },
  },
};

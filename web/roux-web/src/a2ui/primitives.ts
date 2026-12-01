// roux's A2UI primitives: the components the renderer implements and the drawing agent draws with. Everything above
// them (composites, screens) is built from these.
import {
  array,
  bindable,
  boolean,
  children,
  component,
  date,
  event,
  fieldOf,
  integer,
  literal,
  list,
  map,
  nullable,
  number,
  oneOf,
  optional,
  options,
  param,
  record,
  text,
} from "./builder";
import { toA2ui } from "./translate";

export const CATALOG_ID = "https://jwcarman.github.io/roux/a2ui/catalog-v1.json";
export const CATALOG_VERSION = "0.14.0";

const tone = oneOf(["neutral", "info", "success", "warning", "danger"]);
const justify = optional(
  literal(oneOf(["start", "center", "end", "spaceBetween", "spaceAround", "spaceEvenly", "stretch"])),
);
const align = optional(literal(oneOf(["start", "center", "end", "stretch"])));
const weight = optional(literal(number));

const Column = component("Column")
  .prop("children", children())
  .prop("gap", optional(literal(number)))
  .prop("justify", justify)
  .prop("align", align)
  .childProp("weight", weight)
  .describe(
    "Stacks its children vertically. The usual root of a screen. " +
      "justify places the children along the column (spaceBetween pushes them to the top and bottom); align lines " +
      "them up across it. A child's weight (1, 2, ...) gives it that many shares of the spare height.",
  )
  .build();

const Row = component("Row")
  .prop("children", children())
  .prop("gap", optional(literal(number)))
  .prop("justify", justify)
  .prop("align", align)
  .childProp("weight", weight)
  .describe(
    "Lays its children side by side; wraps on narrow screens. Children share the width equally, unless justify is " +
      "set: then each takes its own width and justify places them (end for buttons on the right, spaceBetween to " +
      "push them to the edges). align lines them up vertically. A child's weight (1, 2, ...) gives it that many " +
      "shares of the width. A Button in a Row takes its own width and lines up with the bottom of the fields beside it.",
  )
  .build();

const Heading = component("Heading")
  .prop("text", bindable(text))
  .prop("size", optional(literal(oneOf(["sm", "md", "lg", "xl", "2xl"]))))
  .describe("A heading. Use size xl for the screen's title (one per screen).")
  .build();

const Text = component("Text")
  .prop("text", bindable(text))
  .prop("muted", optional(literal(boolean)))
  .describe("A paragraph. muted for secondary text such as a screen's one-line explanation.")
  .build();

const Card = component("Card")
  .prop("title", optional(bindable(text)))
  .prop("tone", optional(literal(oneOf(["neutral", "warning", "danger"]))))
  .prop("children", children())
  .prop("actions", optional(children()))
  .describe(
    'A bordered panel with an optional title; groups related content. tone colors the border: warning or danger for "needs attention" groups. ' +
      "actions are Buttons or Dialogs drawn at the right of its header, beside the title: what adds to or acts on what " +
      'the Card holds (a Properties Card\'s "New property" Dialog).',
  )
  .build();

const Dialog = component("Dialog")
  .prop("label", bindable(text))
  .prop("title", bindable(text))
  .prop("children", children())
  .prop("when", optional(bindable(boolean)))
  .prop("adds", optional(literal(boolean)))
  .prop("variant", optional(literal(oneOf(["solid", "outline", "ghost"]))))
  .describe(
    "A button (label, after a plus icon) that opens a dialog (title) over the page holding its children: how a list's page adds a " +
      'record ("New customer", holding the add Form). It closes when a command one of its Buttons sends ' +
      "succeeds; Cancel, Escape and its close button close it without sending. Its Form's solid Button sits at the " +
      "bottom right with a Cancel beside it, which the Dialog adds: give the Form no Cancel of its own. Put it in " +
      "the page's header Row, beside the Heading. when, bound to a yes-or-no value, shows it only while that is " +
      'true ({"@path": "/estimate/canEdit"}). A Dialog that acts on the record instead of adding one ("Schedule", ' +
      '"Correct times") is adds: false, which drops the plus; variant is a Button\'s (solid, outline, ghost).',
  )
  .build();

const StatValue = param("V");
const Stat = component("Stat")
  .generic(StatValue)
  .prop("label", bindable(text))
  .prop("value", bindable(StatValue))
  .prop("format", optional(literal(oneOf(["number", "money"]))))
  .prop("tone", optional(literal(oneOf(["accent", "danger"]))))
  .rule("value is money when format is money, otherwise a number")
  .describe(
    'One headline number with a label, e.g. "Customers 42". format money expects {minorUnits, currency}. tone colors the number: accent for the app color, danger for red; a zero or empty value stays plain, so danger on "Overdue" lights up only when something is overdue. Put each Stat in its own Card inside a Row.',
  )
  .build();

const Button = component("Button")
  .prop("label", bindable(text))
  .prop("action", event())
  .prop("variant", optional(literal(oneOf(["solid", "outline", "ghost"]))))
  .prop("disabled", optional(bindable(boolean)))
  .prop("when", optional(bindable(boolean)))
  .describe(
    "A button. Its action is an event the app handles (name it as a verb: saveCustomer, sendInvoice). when, bound " +
      "to a yes-or-no value of the record, shows it only while that is true: what the record allows now " +
      '({"@path": "/estimate/canSend"}), as a DataTable action\'s when does for a row.',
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
            oneOf(["text", "number", "money", "date", "time", "moment", "badge", "delivery", "list", "boolean"]),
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
  .prop("emptyText", optional(literal(text)))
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
      'badge for a short status word, list for an array of strings shown joined with ", ". ' +
      "delivery for a contract field of kind delivery (roux_delivery's state): Delivered, Sent, Sending or " +
      "Not delivered, as a badge in roux's tones. " +
      'emptyText is what a column shows for a missing value (null, "" or an empty list), e.g. "All day" for a time column. ' +
      'tones colors badges by value: {"Unassigned": "warning", "Done": "success"} (neutral, info, success, warning, danger). ' +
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
  .prop("emptyText", optional(literal(text)))
  .rule("a line's format fits its field's type: money for a money field, date for a date field")
  .describe(
    "The phone-friendly list: one card per record. Use instead of DataTable on phone moments. " +
      "rows binds to an array in the data model; title is the field shown as each card's heading; " +
      "lines are further fields shown under it, formatted as a DataTable column's format says (text, number, money, " +
      "date, time, moment); badge shows one field as a status word, with tones mapping value to neutral, info, " +
      'success, warning or danger. link makes each card a link to an app route ({"to": "/jobs/$id", "params": ' +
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
            oneOf(["text", "number", "money", "date", "time", "moment", "badge", "delivery", "list", "boolean"]),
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
      "formatted as a DataTable column's format says (money, date, time, moment, badge with tones, list, number, " +
      "boolean: Yes or No). " +
      'A missing value (null, "" or an empty list) shows emptyText, or a muted dash without one; ' +
      "an item with hideWhenEmpty: true is left out, label and all, until its field has a value " +
      '(an estimate\'s "Accepted by" before anyone has accepted it). ' +
      "detail names a text field shown small under the value when it has one: why a delivery failed " +
      '({"label": "Delivery", "field": "delivery", "format": "delivery", "detail": "deliveryFailure"}).',
  )
  .build();

const ChartRow = param("T");
const BarChart = component("BarChart")
  .generic(ChartRow)
  .prop("rows", bindable(array(ChartRow)))
  .prop("x", literal(fieldOf(ChartRow)))
  .prop("xFormat", optional(literal(oneOf(["text", "month", "date"]))))
  .prop(
    "series",
    literal(
      array(
        record({
          label: text,
          field: fieldOf(ChartRow),
          tone: optional(oneOf(["accent", "neutral", "info", "success", "warning", "danger"])),
        }),
      ),
    ),
  )
  .prop("format", literal(oneOf(["number", "money"])))
  .prop("stacked", optional(literal(boolean)))
  .prop("emptyText", optional(bindable(text)))
  .rule("every series field is money when format is money, otherwise a number")
  .describe(
    "Bars for a few numbers per label, from a lookup's list of rows (not a page): money by month, estimates won " +
      "against lost. x names the field each bar group is labelled by; xFormat month writes a first-of-month date " +
      "as its month, date as a date. Each series is one bar per row, its field a number (format number) or money " +
      "(format money); tone colors it (accent, the app's color, for the first by default; success and danger for " +
      "good and bad). stacked piles a row's series into one bar. Put it in a Card titled with what it shows; " +
      "rows with nothing to show give emptyText.",
  )
  .build();

const Form = component("Form")
  .prop("children", children())
  .describe(
    "Holds input fields and the button that saves them. Every InputField must be inside a Form. " +
      "Its one solid Button is its submit: its event's context sends each field's path as a command input, and a click " +
      "or Enter in a field checks every field against its input's rule, then runs the action only if all pass. " +
      "An outline or ghost Button (a Cancel) runs its own action and never on Enter.",
  )
  .build();

const InputField = component("InputField")
  .prop("label", bindable(text))
  .prop("value", bindable(text))
  .prop("type", optional(literal(oneOf(["text", "email", "tel", "url", "search", "date", "time"]))))
  .prop("helperText", optional(bindable(text)))
  .describe(
    "A labelled text input bound to a data-model path, inside a Form. Its rules (required, length, format) are those " +
      "of the command input its path is sent as by the Form's submit; the server's message for it shows under it.",
  )
  .build();

const SelectField = component("SelectField")
  .prop("label", bindable(text))
  .prop("value", bindable(text))
  .prop("options", bindable(options(text)))
  .prop("placeholder", optional(literal(text)))
  .prop("helperText", optional(bindable(text)))
  .describe(
    "A labelled drop-down of choices, bound to a data-model path. options is a list of {value, label} " +
      "(literal, or bound to a list in the data). Must be inside a Form; its rules are its command input's, as InputField's.",
  )
  .build();

const MultiSelectField = component("MultiSelectField")
  .prop("label", bindable(text))
  .prop("value", bindable(array(text)))
  .prop("options", bindable(options(text)))
  .prop("placeholder", optional(literal(text)))
  .prop("helperText", optional(bindable(text)))
  .describe(
    "A labelled pick-several field: a search box, each choice a chip, bound to a data-model path holding a list. " +
      "options is a list of {value, label} (literal, or bound to a list in the data). Must be inside a Form; its " +
      "rules are its command input's, a list's.",
  )
  .build();

const NumberField = component("NumberField")
  .prop("label", bindable(text))
  .prop("value", bindable(nullable(number)))
  .prop("helperText", optional(bindable(text)))
  .describe(
    "A labelled number input bound to a data-model path holding a number, or null while empty. Must be inside a " +
      "Form; its rules are its command input's, an integer or a number.",
  )
  .build();

const CheckboxField = component("CheckboxField")
  .prop("label", bindable(text))
  .prop("value", bindable(boolean))
  .prop("helperText", optional(bindable(text)))
  .describe(
    "A labelled checkbox bound to a data-model path holding true or false. Must be inside a Form; its rules are " +
      "its command input's, a boolean.",
  )
  .build();

const MoneyField = component("MoneyField")
  .prop("label", bindable(text))
  .prop("value", bindable(text))
  .prop("helperText", optional(bindable(text)))
  .describe(
    "A labelled amount of money, typed as text beside the organization's currency symbol, bound to a data-model " +
      "path holding that text. Must be inside a Form; its rules are its command input's, money.",
  )
  .build();

const DateTimeField = component("DateTimeField")
  .prop("label", bindable(text))
  .prop("value", bindable(text))
  .prop("helperText", optional(bindable(text)))
  .describe(
    "A labelled date and time, typed and shown in the organization's time zone, bound to a data-model path holding " +
      'the instant (ISO, "2026-11-30T14:30:00.000Z") or "" while empty. Must be inside a Form; its rules are its ' +
      "command input's, a moment.",
  )
  .build();

const FilterChips = component("FilterChips")
  .prop("label", bindable(text))
  .prop("value", bindable(text))
  .prop("options", literal(options(text)))
  .describe(
    "One filter as a row of chips, one chosen at a time, bound to a data-model path; options is a list of " +
      "{value, label}. Use for a short fixed list (up to about five); use SelectField for longer or growing " +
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
  .prop("emptyText", optional(literal(text)))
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

/** roux's primitives, in the order the drawing prompt lists them. */
export const PRIMITIVES = [
  SelectField,
  MultiSelectField,
  NumberField,
  CheckboxField,
  MoneyField,
  DateTimeField,
  FilterChips,
  CardList,
  DataList,
  BarChart,
  Column,
  Row,
  Heading,
  Text,
  Card,
  Dialog,
  Stat,
  Button,
  DataTable,
  Form,
  InputField,
  Calendar,
] as const;

/** roux's catalog, translated for the A2UI SDK. */
export const rouxCatalog = toA2ui(PRIMITIVES, { catalogId: CATALOG_ID, version: CATALOG_VERSION });

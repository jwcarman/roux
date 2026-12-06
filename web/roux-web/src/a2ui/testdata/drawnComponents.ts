// roux's drawing components before it drew with a2ui-chakra, kept as fixtures: the builder, annotations and
// surfaceTypes are catalog-agnostic, and these exercise every kind of prop they handle.
import {
  array,
  bindable,
  boolean,
  children,
  component,
  event,
  fieldOf,
  literal,
  nullable,
  number,
  oneOf,
  optional,
  options,
  param,
  record,
  text,
} from "../builder";
import { PRIMITIVES } from "../primitives";

const [, FilterChips, CardList, DataList, Dialog, DataTable, Calendar] = PRIMITIVES;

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

/** The components a surface in these tests draws with: the old drawing set and roux's six. */
export const DRAWN = [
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

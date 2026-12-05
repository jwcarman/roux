import { describe, expect, it } from "vitest";
import { ROUX_VALUE_TYPES, valueSchemaOf } from "./annotations";
import {
  array,
  bindable,
  component,
  date,
  fieldOf,
  literal,
  nullable,
  oneOf,
  optional,
  param,
  record,
  text,
  type ComponentDef,
} from "./builder";
import { DRAWN } from "./testdata/drawnComponents";

const def = (name: string): ComponentDef => DRAWN.find((d) => d.name === name) as ComponentDef;

/** A table cell: typed by its record's format, null when empty. */
const CELL_CASES = { date: "date", number: "number", money: "money", list: "textList", boolean: "boolean" };

describe("valueSchemaOf", () => {
  it("annotates nothing for a component with no bindable prop", () => {
    expect(valueSchemaOf(def("Column"))).toBeUndefined();
  });

  it("types a bindable scalar by its name: text, phone as text, money, a date as IsoDate", () => {
    expect(valueSchemaOf(def("Heading"))?.binds?.text).toEqual({ type: "text" });
    expect(valueSchemaOf(def("MoneyField"))?.binds?.value).toEqual({ type: "text" });
    expect(valueSchemaOf(def("Calendar"))?.binds?.date).toEqual({ type: "date" });
  });

  it("marks a nullable scalar nullable", () => {
    expect(valueSchemaOf(def("NumberField"))?.binds?.value).toEqual({ type: "number", nullable: true });
  });

  it("types a one-of as text, as the surface types always have", () => {
    expect(valueSchemaOf(def("DataTable"))?.binds?.sortDirection).toEqual({ type: "text" });
  });

  it("types an integer as an integer", () => {
    expect(valueSchemaOf(def("DataTable"))?.binds?.pageIndex).toEqual({ type: "integer" });
  });

  it("types a generic with no fields by its format: a Stat's value", () => {
    expect(valueSchemaOf(def("Stat"))?.binds?.value).toEqual({
      select: "/format",
      cases: { money: "money" },
      default: "number",
    });
  });

  it("types a page's records by the fields its columns name, each cell by its column's format", () => {
    expect(valueSchemaOf(def("DataTable"))?.binds?.rows).toEqual({
      container: "page",
      fields: [
        { name: "/columns/*/field", select: "/columns/*/format", cases: CELL_CASES, default: "text", nullable: true },
        { name: "/columns/*/link/params/*" },
        { name: "/actions/*/context/*" },
        { name: "/actions/*/when", type: "boolean" },
      ],
    });
  });

  it("types one record by its items' fields; a detail is text that may be missing", () => {
    expect(valueSchemaOf(def("DataList"))?.binds?.record).toEqual({
      container: "one",
      fields: [
        { name: "/items/*/field", select: "/items/*/format", cases: CELL_CASES, default: "text", nullable: true },
        { name: "/items/*/detail", type: "text", nullable: true },
      ],
    });
  });

  it("types an array's records, a series cell by the chart's own format", () => {
    expect(valueSchemaOf(def("BarChart"))?.binds?.rows).toEqual({
      container: "array",
      fields: [
        { name: "/x" },
        { name: "/series/*/field", select: "/format", cases: CELL_CASES, default: "text", nullable: true },
      ],
    });
  });

  it("types a cell by its own format first, then its component's", () => {
    const T = param("T");
    const probe = component("Probe")
      .generic(T)
      .prop("rows", bindable(array(T)))
      .prop("format", literal(oneOf(["date", "number"])))
      .prop("series", literal(array(record({ field: fieldOf(T), format: optional(oneOf(["date", "number"])) }))))
      .describe("A series whose items may have a format of their own.")
      .build();
    expect(valueSchemaOf(probe)?.binds?.rows?.fields).toContainEqual({
      name: "/series/*/field",
      select: ["/series/*/format", "/format"],
      cases: CELL_CASES,
      default: "text",
      nullable: true,
    });
  });

  it("types a field named outside a record as a text cell", () => {
    const fields = valueSchemaOf(def("CardList"))?.binds?.rows?.fields;
    expect(fields).toContainEqual({ name: "/badge/field", type: "text", nullable: true });
  });

  it("types options as value and label pairs", () => {
    expect(valueSchemaOf(def("SelectField"))?.binds?.options).toEqual({
      type: {
        type: "array",
        items: {
          type: "object",
          properties: { value: { type: "string" }, label: { type: "string" } },
          required: ["value", "label"],
        },
      },
    });
  });

  it("types a record's optional field as the field, a nullable one with null, and a one-of as text", () => {
    const def = component("Probe")
      .prop("value", bindable(record({ note: optional(text), due: nullable(date), size: oneOf(["s", "m"]) })))
      .describe("A probe.")
      .build();
    expect(valueSchemaOf(def)?.binds?.value).toEqual({
      type: {
        type: "object",
        properties: {
          note: { type: "string" },
          due: { anyOf: [ROUX_VALUE_TYPES.date, { type: "null" }] },
          size: { type: "string" },
        },
        required: ["note", "due", "size"],
      },
    });
  });

  it("types a bound array of scalars as an array of them", () => {
    expect(valueSchemaOf(def("MultiSelectField"))?.binds?.value).toEqual({
      type: { type: "array", items: { type: "string" } },
    });
  });
});

describe("ROUX_VALUE_TYPES", () => {
  it("names money, a date and a page so the surface types can name them", () => {
    expect(ROUX_VALUE_TYPES.money).toMatchObject({ title: "Money", required: ["minorUnits", "currency"] });
    expect(ROUX_VALUE_TYPES.date).toMatchObject({ title: "IsoDate", type: "string" });
    expect(ROUX_VALUE_TYPES.page).toMatchObject({
      required: ["data", "pagination"],
      properties: { data: { type: "array", items: { $record: true } }, pagination: { title: "Pagination" } },
    });
  });
});

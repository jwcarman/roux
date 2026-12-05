import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { z } from "zod3";
import { CATALOG_ID, CATALOG_VERSION, PRIMITIVES, rouxCatalog } from "./primitives";

/** tasting's catalog before the typed format, as web_core wrote it: what the primitives must still be. */
const golden = JSON.parse(readFileSync(new URL("./testdata/tasting-catalog.json", import.meta.url), "utf8")) as {
  components: Record<string, { properties: Record<string, unknown> }>;
};

/** tasting's component descriptions before the typed format. */
const descriptions = JSON.parse(
  readFileSync(new URL("./testdata/tasting-descriptions.json", import.meta.url), "utf8"),
) as Record<string, string>;

type Components = Record<string, { properties: Record<string, unknown> }>;

/**
 * The document without what the typed format added: Row and Column's justify and align, every weight, and a
 * DataTable's paging paths made required.
 */
function withoutAdditions(document: Record<string, unknown>): Record<string, unknown> {
  const rest = Object.fromEntries(Object.entries(document).filter(([key]) => key !== "metadata"));
  const components = structuredClone(rest.components) as Components;
  for (const [name, schema] of Object.entries(components)) {
    delete schema.properties.weight;
    // roux's own addition: each component's valueSchema annotation (annotations.test.ts).
    delete (schema as { metadata?: unknown }).metadata;
    if (name === "DataTable") {
      const paging = ["pageIndex", "sortBy", "sortDirection"];
      const required = (schema as unknown as { required: string[] }).required;
      (schema as unknown as { required: string[] }).required = required.filter((prop) => !paging.includes(prop));
    }
    if (name === "Row" || name === "Column") {
      delete schema.properties.justify;
      delete schema.properties.align;
    }
  }
  return { ...rest, components };
}

/** Tasting's catalog without the field props roux dropped: a field's rules come from its command's input. */
function withoutRemovals(document: typeof golden): typeof golden {
  const components = structuredClone(document.components);
  for (const name of ["InputField", "SelectField"]) {
    const schema = components[name] as unknown as { properties: Record<string, unknown>; required?: string[] };
    for (const prop of ["required", "serverError", "@checks"]) delete schema.properties[prop];
    if (schema.required) schema.required = schema.required.filter((prop) => prop !== "@checks");
  }
  return { ...document, components };
}

const accepts = (name: string, props: unknown) =>
  (rouxCatalog.apis[name as keyof typeof rouxCatalog.apis].schema as unknown as z.ZodTypeAny).safeParse(props).success;

describe("roux's primitives", () => {
  it("are tasting's catalog, plus Row and Column's layout, a child's weight, a DataTable's required paging and annotations, less a field's rules", () => {
    expect(withoutAdditions(rouxCatalog.document)).toEqual(withoutRemovals(golden));
  });

  it("are listed in the prompt's order", () => {
    expect(PRIMITIVES.map((def) => def.name)).toEqual(Object.keys(golden.components));
    expect(rouxCatalog.catalog().id).toBe(CATALOG_ID);
    expect(CATALOG_VERSION).toBe("0.14.0");
  });

  it("keep tasting's descriptions, with Row and Column's layout, a Form's Enter and a DataTable's paging explained", () => {
    const described = Object.fromEntries(rouxCatalog.promptEntries.map((entry) => [entry.name, entry.description]));
    const paging =
      "pageIndex, sortBy and sortDirection are always bound to paths (the query's args read them): without them its pager and headers would do nothing. ";
    expect({
      ...described,
      Row: descriptions.Row,
      Column: descriptions.Column,
      Form: descriptions.Form,
      InputField: descriptions.InputField,
      SelectField: descriptions.SelectField,
      DataTable: described.DataTable?.replace(paging, ""),
    }).toEqual(descriptions);
    expect(described.DataTable).toContain(paging);
    expect(described.Form).toBe(
      "Holds input fields and the button that saves them. Every InputField must be inside a Form. " +
        "Its one solid Button is its submit: its event's context sends each field's path as a command input, and a click " +
        "or Enter in a field checks every field against its input's rule, then runs the action only if all pass. " +
        "An outline or ghost Button (a Cancel) runs its own action and never on Enter.",
    );
    expect(described.InputField).toBe(
      "A labelled text input bound to a data-model path, inside a Form. Its rules (required, length, format) are those " +
        "of the command input its path is sent as by the Form's submit; the server's message for it shows under it.",
    );
    expect(described.SelectField).toBe(
      "A labelled drop-down of choices, bound to a data-model path. options is a list of {value, label} " +
        "(literal, or bound to a list in the data). Must be inside a Form; its rules are its command input's, as InputField's.",
    );
    expect(described.Column).toBe(
      "Stacks its children vertically. The usual root of a screen. " +
        "justify places the children along the column (spaceBetween pushes them to the top and bottom); align lines " +
        "them up across it. A child's weight (1, 2, ...) gives it that many shares of the spare height.",
    );
    expect(described.Row).toBe(
      "Lays its children side by side; wraps on narrow screens. Children share the width equally, unless justify is " +
        "set: then each takes its own width and justify places them (end for buttons on the right, spaceBetween to " +
        "push them to the edges). align lines them up vertically. A child's weight (1, 2, ...) gives it that many " +
        "shares of the width. A Button in a Row takes its own width and lines up with the bottom of the fields beside it.",
    );
  });

  it("offer the basic catalog's justify and align values", () => {
    const components = rouxCatalog.document.components as Components;
    for (const name of ["Row", "Column"]) {
      expect(components[name].properties.justify).toEqual({
        type: "string",
        enum: ["start", "center", "end", "spaceBetween", "spaceAround", "spaceEvenly", "stretch"],
      });
      expect(components[name].properties.align).toEqual({
        type: "string",
        enum: ["start", "center", "end", "stretch"],
      });
      expect(components[name].properties.weight).toEqual({ type: "number" });
    }
  });

  it("lay out a Row or Column with justify, align and weighted children", () => {
    for (const name of ["Row", "Column"]) {
      expect(accepts(name, { children: ["a"], justify: "spaceBetween", align: "center" })).toBe(true);
      expect(accepts(name, { children: ["a"], justify: "around" })).toBe(false);
      expect(accepts(name, { children: ["a"], align: "spaceBetween" })).toBe(false);
    }
    for (const def of PRIMITIVES) {
      expect(rouxCatalog.document.components).toHaveProperty([def.name, "properties", "weight"]);
    }
    expect(accepts("Heading", { text: "Jobs", weight: 2 })).toBe(true);
  });

  it("repeat a template for each item of a list", () => {
    const template = { path: "/jobs", componentId: "jobCard" };
    for (const name of ["Row", "Column", "Card", "Form"]) {
      expect(accepts(name, { children: template })).toBe(true);
    }
  });

  it("carry their typing for later checks", () => {
    const roux = (rouxCatalog.document.metadata as { extensions: { roux: { components: typeof PRIMITIVES } } })
      .extensions.roux;
    const table = roux.components.find((def) => def.name === "DataTable");
    expect(table?.generics).toEqual(["T"]);
    const typing = Object.fromEntries(roux.components.map((def) => [def.name, [def.generics, def.rules]]));
    expect(typing.Stat).toEqual([["V"], ["value is money when format is money, otherwise a number"]]);
    expect(typing.DataTable).toEqual([
      ["T"],
      ["a column's format fits its field's type: money for a money field, date for a date field"],
    ]);
    expect(typing.CardList).toEqual([
      ["T"],
      ["a line's format fits its field's type: money for a money field, date for a date field"],
    ]);
    expect(typing.BarChart).toEqual([["T"], ["every series field is money when format is money, otherwise a number"]]);
    expect(typing.DataList).toEqual([
      ["T"],
      ["an item's format fits its field's type: money for a money field, date for a date field"],
    ]);
    expect(table?.props.rows).toEqual({
      kind: "bindable",
      type: { kind: "list", of: { kind: "param", name: "T" } },
      optional: false,
    });
  });

  it("let a DataTable page, sort and link on the server's terms", () => {
    const roux = (rouxCatalog.document.metadata as { extensions: { roux: { components: typeof PRIMITIVES } } })
      .extensions.roux;
    const props = roux.components.find((def) => def.name === "DataTable")?.props;
    expect(props?.pageIndex).toEqual({
      kind: "bindable",
      type: { kind: "scalar", scalar: "integer" },
      optional: false,
    });
    expect(props?.sortBy).toEqual({ kind: "bindable", type: { kind: "scalar", scalar: "text" }, optional: false });
    expect(props?.sortDirection).toEqual({
      kind: "bindable",
      type: { kind: "oneOf", values: ["ASC", "DESC"] },
      optional: false,
    });
    const columns = JSON.stringify(props?.columns);
    expect(columns).toContain(
      '"values":["text","number","money","date","time","moment","badge","delivery","list","boolean"]',
    );
    expect(columns).toContain('"sort"');
    expect(columns).toContain('"link"');
    expect(columns).toContain('"kind":"map","of":{"kind":"fieldOf","param":"T"}');
  });

  it("lower a DataTable's paging, sorting and column link", () => {
    const column = { header: "Name", field: "name", sort: "name", link: { to: "/jobs/$id", params: { id: "id" } } };
    const table = {
      rows: { "@path": "/jobs" },
      columns: [column],
      pageIndex: { "@path": "/page" },
      sortBy: { "@path": "/sortBy" },
      sortDirection: { "@path": "/sortDirection" },
    };
    expect(accepts("DataTable", table)).toBe(true);
    expect(accepts("DataTable", { ...table, pageIndex: 2 })).toBe(true);
    expect(accepts("DataTable", { ...table, sortBy: "name", sortDirection: "DESC" })).toBe(true);
    expect(accepts("DataTable", { ...table, pageIndex: "two" })).toBe(false);
    expect(accepts("DataTable", { ...table, columns: [{ ...column, format: "time" }] })).toBe(true);
    expect(accepts("DataTable", { ...table, columns: [{ ...column, format: "list" }] })).toBe(true);
    expect(accepts("DataTable", { ...table, columns: [{ ...column, format: "html" }] })).toBe(false);
    expect(accepts("DataTable", { ...table, columns: [{ ...column, emptyText: "All day" }] })).toBe(true);
    expect(accepts("DataTable", { ...table, columns: [{ ...column, emptyText: 1 }] })).toBe(false);
    expect(accepts("DataTable", { ...table, columns: [{ ...column, link: { to: "/x", params: { id: 1 } } }] })).toBe(
      false,
    );
  });
});

describe("Stat tone and Row's buttons", () => {
  it("lets a Stat be accent or danger, and no other tone", () => {
    const stat = { label: "Owed", value: 3 };
    expect(accepts("Stat", { ...stat, tone: "accent" })).toBe(true);
    expect(accepts("Stat", { ...stat, tone: "danger" })).toBe(true);
    expect(accepts("Stat", { ...stat, tone: "info" })).toBe(false);
    expect(accepts("Stat", stat)).toBe(true);
  });

  it("tells an agent how a Button sits in a Row", () => {
    const row = rouxCatalog.promptEntries.find((entry) => entry.name === "Row");
    expect(row?.description).toContain(
      "A Button in a Row takes its own width and lines up with the bottom of the fields beside it.",
    );
  });
});

describe("FilterChips", () => {
  const chips = {
    label: "When",
    value: { "@path": "/args/when" },
    options: [{ value: "today", label: "Today" }],
  };

  it("takes a label, a bound value and literal options, and nothing else is needed", () => {
    expect(accepts("FilterChips", chips)).toBe(true);
    expect(accepts("FilterChips", { ...chips, value: "today" })).toBe(true);
    expect(accepts("FilterChips", { ...chips, options: { "@path": "/options" } })).toBe(false);
    expect(accepts("FilterChips", { ...chips, options: [{ value: "a" }] })).toBe(false);
    expect(accepts("FilterChips", { label: "When", value: chips.value })).toBe(false);
  });

  it("tells an agent when to use it instead of a SelectField", () => {
    const entry = rouxCatalog.promptEntries.find((e) => e.name === "FilterChips");
    expect(entry?.description).toBe(
      "One filter as a row of chips, one chosen at a time, bound to a data-model path; options is a list of " +
        "{value, label}. Use for a short fixed list (up to about five); use SelectField for longer or growing " +
        "lists. Needs no Form.",
    );
  });
});

describe("MultiSelectField", () => {
  const picker = {
    label: "Assigned to",
    value: { "@path": "/draft/assigneeIds" },
    options: { "@path": "/assignable/people" },
  };

  it("takes a label, a bound list and options, literal or bound, and nothing else is needed", () => {
    expect(accepts("MultiSelectField", picker)).toBe(true);
    expect(accepts("MultiSelectField", { ...picker, options: [{ value: "a", label: "Ann" }] })).toBe(true);
    expect(accepts("MultiSelectField", { ...picker, placeholder: "Me", helperText: "Who does it" })).toBe(true);
    expect(accepts("MultiSelectField", { label: "Assigned to", value: picker.value })).toBe(false);
  });

  it("tells an agent what it holds and where it goes", () => {
    const entry = rouxCatalog.promptEntries.find((e) => e.name === "MultiSelectField");
    expect(entry?.description).toBe(
      "A labelled pick-several field: a search box, each choice a chip, bound to a data-model path holding a list. " +
        "options is a list of {value, label} (literal, or bound to a list in the data). Must be inside a Form; its " +
        "rules are its command input's, a list's.",
    );
  });
});

describe("NumberField", () => {
  const field = { label: "Estimate (minutes)", value: { "@path": "/draft/estimate" } };

  it("takes a label and a bound number, and a hint", () => {
    expect(accepts("NumberField", field)).toBe(true);
    expect(accepts("NumberField", { ...field, helperText: "Leave it empty if unsure" })).toBe(true);
    expect(accepts("NumberField", { label: "Estimate" })).toBe(false);
  });

  it("tells an agent what it holds and where it goes", () => {
    const entry = rouxCatalog.promptEntries.find((e) => e.name === "NumberField");
    expect(entry?.description).toBe(
      "A labelled number input bound to a data-model path holding a number, or null while empty. Must be inside a " +
        "Form; its rules are its command input's, an integer or a number.",
    );
  });
});

describe("CheckboxField", () => {
  const field = { label: "Done", value: { "@path": "/draft/done" } };

  it("takes a label and a bound yes or no, and a hint", () => {
    expect(accepts("CheckboxField", field)).toBe(true);
    expect(accepts("CheckboxField", { ...field, helperText: "Already finished" })).toBe(true);
    expect(accepts("CheckboxField", { label: "Done" })).toBe(false);
  });

  it("tells an agent what it holds and where it goes", () => {
    const entry = rouxCatalog.promptEntries.find((e) => e.name === "CheckboxField");
    expect(entry?.description).toBe(
      "A labelled checkbox bound to a data-model path holding true or false. Must be inside a Form; its rules are " +
        "its command input's, a boolean.",
    );
  });
});

describe("Calendar", () => {
  const calendar = {
    rows: { "@path": "/items" },
    views: ["week", "month"],
    date: { "@path": "/week" },
    view: { "@path": "/view" },
    from: { "@path": "/itemsArgs/from" },
    to: { "@path": "/itemsArgs/to" },
    fields: { day: "day", time: "at", title: "title" },
  };

  it("takes its rows, views, paths and fields; the rest is optional", () => {
    expect(accepts("Calendar", calendar)).toBe(true);
    expect(
      accepts("Calendar", {
        ...calendar,
        layouts: ["stacked", "timeGrid"],
        layout: { "@path": "/layout" },
        badge: { field: "status", tones: { Done: "success" } },
        link: { to: "/items/$itemId", params: { itemId: "id" } },
        navigation: false,
        emptyText: "Nothing planned",
      }),
    ).toBe(true);
  });

  it("refuses a view or layout it doesn't have, and views bound to a path", () => {
    expect(accepts("Calendar", { ...calendar, views: ["year"] })).toBe(false);
    expect(accepts("Calendar", { ...calendar, layouts: ["grid"] })).toBe(false);
    expect(accepts("Calendar", { ...calendar, views: { "@path": "/views" } })).toBe(false);
    expect(accepts("Calendar", { ...calendar, fields: { day: "day" } })).toBe(false);
  });

  it("tells an agent what it writes and what its query must read", () => {
    const entry = rouxCatalog.promptEntries.find((e) => e.name === "Calendar");
    expect(entry?.description).toContain("writes from and to");
    expect(entry?.description).toContain("its query's args read them");
    expect(entry?.description).toContain("one entry fixes it");
  });

  it("carries its row type parameter and the rule tying its query to the paths it writes", () => {
    const roux = (rouxCatalog.document.metadata as { extensions: { roux: { components: typeof PRIMITIVES } } })
      .extensions.roux;
    const def = roux.components.find((component) => component.name === "Calendar");
    expect(def?.generics).toEqual(["T"]);
    expect(def?.props.rows).toEqual({
      kind: "bindable",
      type: { kind: "list", of: { kind: "param", name: "T" } },
      optional: false,
    });
    expect(def?.rules).toEqual([
      "a Calendar's query takes from and to as dates, read from the paths the Calendar writes",
    ]);
  });
});

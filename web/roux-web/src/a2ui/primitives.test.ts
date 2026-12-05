import { describe, expect, it } from "vitest";
import type { z } from "zod3";
import { CATALOG_ID, CATALOG_VERSION, PRIMITIVES, rouxCatalog } from "./primitives";

type Components = Record<string, { properties: Record<string, unknown>; description?: string }>;

const accepts = (name: string, props: unknown) =>
  (rouxCatalog.apis[name as keyof typeof rouxCatalog.apis].schema as unknown as z.ZodTypeAny).safeParse(props).success;

/** The a2ui-chakra components roux draws with, then roux's own six. */
const CHAKRA = [
  "BarChart",
  "Button",
  "Card",
  "Checkbox",
  "CheckboxGroup",
  "Column",
  "DateTimeInput",
  "Form",
  "Heading",
  "MoneyInput",
  "NumberInput",
  "Row",
  "Select",
  "Stat",
  "Text",
  "TextField",
];
const ROUX = ["Calendar", "CardList", "DataList", "DataTable", "Dialog", "FilterChips"];

describe("roux's catalog", () => {
  it("is a2ui-chakra's components roux draws with, its BarChart, and roux's own six", () => {
    const components = rouxCatalog.document.components as Components;
    expect(Object.keys(components).sort()).toEqual([...CHAKRA, ...ROUX].sort());
    expect(PRIMITIVES.map((def) => def.name).sort()).toEqual(ROUX);
    expect(rouxCatalog.document.catalogId).toBe(CATALOG_ID);
    expect(CATALOG_VERSION).toBe("0.15.0");
  });

  it("has one set of tones, a2ui-chakra's, with no danger", () => {
    expect(JSON.stringify(rouxCatalog.document)).not.toContain('"danger"');
    const card = { rows: { "@path": "/r" }, title: "name", lines: [{ field: "owed" }] };
    expect(accepts("CardList", { ...card, badge: { field: "status", tones: { Done: "error" } } })).toBe(true);
    expect(accepts("CardList", { ...card, badge: { field: "status", tones: { Done: "danger" } } })).toBe(false);
  });

  it("takes a date and time as an instant", () => {
    expect(rouxCatalog.definition.dateTime).toBe("instant");
  });

  it("tells an agent only about the chart it has", () => {
    const chart = rouxCatalog.definition.collections.find((collection) =>
      collection.apis.some((api) => api.name === "BarChart"),
    );
    expect(chart?.apis.map((api) => api.name)).toEqual(["BarChart"]);
    expect(chart?.instructions).toContain("BarChart:");
    expect(chart?.instructions).not.toContain("LineChart");
  });

  it("carries each of roux's components' description and valueSchema annotation", () => {
    const components = rouxCatalog.document.components as Components & Record<string, { metadata?: unknown }>;
    expect(components.DataTable.metadata).toHaveProperty(["extensions", "com_jwcarman_valueSchema"]);
    const roux = rouxCatalog.definition.collections.find((collection) => collection.name === "roux");
    expect(roux?.instructions).toContain("DataTable: ");
    expect(roux?.instructions).toContain("pageIndex, sortBy and sortDirection are always bound to paths");
  });

  it("carry their typing for later checks", () => {
    const roux = (rouxCatalog.document.metadata as { extensions: { roux: { components: typeof PRIMITIVES } } })
      .extensions.roux;
    const table = roux.components.find((def) => def.name === "DataTable");
    expect(table?.generics).toEqual(["T"]);
    const typing = Object.fromEntries(roux.components.map((def) => [def.name, [def.generics, def.rules]]));
    expect(typing.DataTable).toEqual([
      ["T"],
      ["a column's format fits its field's type: money for a money field, date for a date field"],
    ]);
    expect(typing.CardList).toEqual([
      ["T"],
      ["a line's format fits its field's type: money for a money field, date for a date field"],
    ]);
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

  it("tells an agent when to use it instead of a Select", () => {
    const entry = rouxCatalog.promptEntries.find((e) => e.name === "FilterChips");
    expect(entry?.description).toBe(
      "One filter as a row of chips, one chosen at a time, bound to a data-model path; options is a list of " +
        "{value, label}. Use for a short fixed list (up to about five); use Select for longer or growing " +
        "lists. Needs no Form.",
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

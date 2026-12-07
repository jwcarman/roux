import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  array,
  bindable,
  component,
  conditional,
  date,
  map,
  money,
  number,
  optional,
  options,
  record,
  text,
  boolean,
  email,
  fieldOf,
  id,
  integer,
  phone,
  time,
  url,
  list,
  literal,
  oneOf,
  param,
  type ComponentDef,
} from "./builder";
import { DRAWN } from "./testdata/drawnComponents";
import type { CatalogDocument } from "@jwcarman/a2ui-surface-schema";
import { boundPaths, topOf, type ContractSchemas } from "./surfaceData";
import {
  surfaceTypes as surfaceTypesOf,
  SurfaceRefusal,
  type SurfaceComponent,
  type SurfaceJson,
} from "./surfaceTypes";
import { rouxCatalog } from "./primitives";
import { toA2ui } from "./translate";

/** Roux The Day's contracts, as `go tool roux generate` writes them. */
const CONTRACTS = JSON.parse(
  readFileSync(new URL("./testdata/contract.gen.json", import.meta.url), "utf8"),
) as ContractSchemas;
/** A surface as a test writes it: without data, every top-level path is kept on the page, typed by its components. */
type Drawn = Omit<SurfaceJson, "data"> & { data?: SurfaceJson["data"] };
const localData = (components: SurfaceComponent[]): SurfaceJson["data"] =>
  Object.fromEntries(boundPaths(components).map(({ path }) => [topOf(path), { local: true as const }]));
/** The surface's types against a catalog document and Roux The Day's contracts. */
const typesOf = (s: Drawn, catalog: CatalogDocument): string =>
  surfaceTypesOf({ ...s, data: s.data ?? localData(s.components) }, catalog, CONTRACTS);
/** The surface's types against a catalog of `defs`, as roux's own catalog document carries them. */
const surfaceTypes = (s: Drawn, defs: readonly ComponentDef[]): string =>
  typesOf(s, toA2ui(defs, { catalogId: "test", version: "0" }).document as unknown as CatalogDocument);

const at = (path: string) => ({ "@path": path });
/** The codes of the problems a refused surface reports, in order; none when it is not refused. */
const codesOf = (draw: () => unknown): string[] => {
  try {
    draw();
  } catch (error) {
    if (error instanceof SurfaceRefusal) return error.problems.map((problem) => problem.code);
    throw error;
  }
  return [];
};
const column = (id: string, children: string[]): SurfaceComponent => ({ id, component: "Column", children });
const table = (id: string, columns: unknown[], rows = "/rows"): SurfaceComponent => ({
  id,
  component: "DataTable",
  rows: at(rows),
  pageIndex: at(`${rows}Args/pageIndex`),
  sortBy: at(`${rows}Args/sortBy`),
  sortDirection: at(`${rows}Args/sortDirection`),
  columns,
});
const without = (component: SurfaceComponent, prop: string): SurfaceComponent =>
  Object.fromEntries(Object.entries(component).filter(([key]) => key !== prop)) as SurfaceComponent;
const surface = (...components: SurfaceComponent[]): Drawn => ({ id: "demo", components });
const types = (...components: SurfaceComponent[]) => surfaceTypes(surface(...components), DRAWN);
const rowsOf = (columns: unknown[]) => types(column("root", ["t"]), table("t", columns));

const calendar = (extra: Record<string, unknown> = {}): SurfaceComponent => ({
  id: "c",
  component: "Calendar",
  rows: at("/items"),
  views: ["week"],
  date: at("/week"),
  from: at("/itemsArgs/from"),
  to: at("/itemsArgs/to"),
  fields: { day: "day", time: "at", title: "title" },
  ...extra,
});

describe("surfaceTypes", () => {
  it("aDataListItemsDetailIsTextItsRecordMayLack", () => {
    const listed = {
      id: "l",
      component: "DataList",
      record: at("/estimate"),
      items: [{ label: "Delivery", field: "delivery", format: "delivery", detail: "deliveryFailure" }],
    };
    expect(types(column("root", ["l"]), listed)).toContain(
      "    delivery: string | null;\n    deliveryFailure: string | null;\n",
    );
  });

  it("aRowActionIsAnEventCarryingItsRowsFieldsAndItsWhenIsAYesOrNo", () => {
    const withActions = {
      ...table("t", [{ header: "Name", field: "name" }]),
      actions: [
        { label: "Remove", event: "removeLine", context: { id: "id" }, when: "canRemove" },
        { label: "Copy", event: "copyLine", context: { lineId: "id", estimateId: "estimateId" } },
      ],
    };
    const out = types(column("root", ["t"]), withActions);
    expect(out).toContain(
      "      name: string | null;\n      id: string;\n      estimateId: string;\n      canRemove: boolean;\n",
    );
    expect(out).toContain("  removeLine: {\n    id: string;\n  };\n");
    expect(out).toContain("  copyLine: {\n    lineId: string;\n    estimateId: string;\n  };\n");
  });

  it("aRowActionSendsARowsVersionAsTheNumberItIs", () => {
    const withActions = {
      ...table("t", [{ header: "Title", field: "title" }]),
      actions: [{ label: "Complete", event: "completeJob", context: { id: "id", version: "version" } }],
    };
    const out = types(column("root", ["t"]), withActions);
    expect(out).toContain("      title: string | null;\n      id: string;\n      version: number;\n");
    expect(out).toContain("  completeJob: {\n    id: string;\n    version: number;\n  };\n");
  });

  it("aRowActionSendsAFieldAColumnShowsAsTheColumnTypesIt", () => {
    const withActions = {
      ...table("t", [{ header: "Seats", field: "seats", format: "number" }]),
      actions: [{ label: "Book", event: "book", context: { seats: "seats" } }],
    };
    const out = types(column("root", ["t"]), withActions);
    expect(out).toContain("      seats: number;\n");
    expect(out).toContain("  book: {\n    seats: number;\n  };\n");
  });

  it("aRowActionsWhenNarrowsAYesOrNoColumnToPresent", () => {
    const withActions = {
      ...table("t", [{ header: "Done", field: "done", format: "boolean" }]),
      actions: [{ label: "Reopen", event: "reopen", context: { id: "id" }, when: "done" }],
    };
    expect(types(column("root", ["t"]), withActions)).toContain("      done: boolean;\n");
  });

  it("aRowActionSentWithAnotherContextElsewhereIsRefused", () => {
    const action = (context: Record<string, string>) => ({
      ...table("t", [{ header: "Name", field: "name" }]),
      actions: [{ label: "Remove", event: "removeLine", context }],
    });
    expect(() =>
      types(column("root", ["t", "u"]), action({ id: "id" }), { ...action({ lineId: "id" }), id: "u" }),
    ).toThrow("removeLine is sent with different contexts in different places; give each its own event name.");
    expect(
      codesOf(() => types(column("root", ["t", "u"]), action({ id: "id" }), { ...action({ lineId: "id" }), id: "u" })),
    ).toEqual(["eventContexts"]);
  });

  it("aCardsActionsAreItsChildrenNotRowActions", () => {
    const card: SurfaceComponent = { id: "card", component: "Card", title: "Lines", actions: ["add"], children: [] };
    const add: SurfaceComponent = {
      id: "add",
      component: "Button",
      label: "Add",
      action: { event: { name: "addLine", context: { name: at("/draft/name") } } },
    };
    const name: SurfaceComponent = { id: "name", component: "InputField", label: "Name", value: at("/draft/name") };
    const out = types(column("root", ["card", "name"]), card, add, name);
    expect(out).toContain("  addLine: {\n    name: string;\n  };\n");
  });

  it("aBarChartsSeriesTakeItsFormat", () => {
    const chart = (format: string): SurfaceComponent => ({
      id: "chart",
      component: "BarChart",
      rows: at("/months"),
      x: "month",
      format,
      series: [{ label: "Won", field: "won" }],
    });
    expect(types(column("root", ["chart"]), chart("money"))).toContain(
      "  months: {\n    month: string;\n    won: Money | null;\n  }[];\n",
    );
    expect(types(column("root", ["chart"]), chart("number"))).toContain("    won: number | null;\n");
  });

  it("aCalendarTypesItsRowsAndPaths", () => {
    const out = types(
      column("root", ["c"]),
      calendar({
        view: at("/view"),
        badge: { field: "status" },
        link: { to: "/items/$itemId", params: { itemId: "id" } },
      }),
    );
    for (const line of [
      "      day: string | null;\n",
      "      at: string | null;\n",
      "      title: string | null;\n",
      "      status: string | null;\n",
      "      id: string;\n",
      "  week: string;\n",
      "  view: string;\n",
      "    from: string;\n",
      "    to: string;\n",
    ]) {
      expect(out).toContain(line);
    }
    expect(out).toContain("pagination: Pagination;");
  });

  it("aCalendarWithoutFromIsRefused", () => {
    expect(() => types(column("root", ["c"]), without(calendar(), "from"))).toThrow(
      'c has no from, which a Calendar always needs; bind it, e.g. "from": {"@path": "/itemsArgs/from"}.',
    );
  });

  it("typesTheItemsSurface", () => {
    const read = (name: string) => readFileSync(new URL(`testdata/${name}`, import.meta.url), "utf8");
    const items = JSON.parse(read("items.surface.json")) as SurfaceJson;
    expect(surfaceTypes(items, DRAWN)).toBe(read("items.surface.gen.ts"));
  });

  it("aColumnFieldIsNullable", () => {
    expect(rowsOf([{ header: "Name", field: "name" }])).toContain("      name: string | null;\n");
  });

  it("aFormatTypesItsField", () => {
    const out = rowsOf([
      { header: "D", field: "d", format: "date" },
      { header: "M", field: "m", format: "money" },
      { header: "T", field: "t", format: "time" },
      { header: "L", field: "l", format: "list" },
      { header: "B", field: "b", format: "badge" },
      { header: "X", field: "x", format: "text" },
      { header: "N", field: "n", format: "number" },
      { header: "Y", field: "y", format: "boolean" },
    ]);
    for (const line of [
      "d: string | null;",
      "m: Money | null;",
      "t: string | null;",
      "l: string[] | null;",
      "b: string | null;",
      "x: string | null;",
      "n: number | null;",
      "y: boolean | null;",
    ]) {
      expect(out).toContain(`      ${line}\n`);
    }
  });

  it("aColumnWithEmptyTextIsStillNullable", () => {
    const out = rowsOf([
      { header: "T", field: "t", format: "time", emptyText: "All day" },
      { header: "L", field: "l", format: "list", emptyText: "Nobody" },
    ]);
    expect(out).toContain("      t: string | null;\n      l: string[] | null;\n");
  });

  it("aLinkParamIsAStringField", () => {
    const out = rowsOf([{ header: "N", field: "n", link: { to: "/x/$k", params: { k: "key" } } }]);
    expect(out).toContain("      n: string | null;\n      key: string;\n");
  });

  it("aLinkParamNarrowsANullableColumn", () => {
    const out = rowsOf([{ header: "N", field: "n", link: { to: "/x/$k", params: { k: "n" } } }]);
    expect(out).toContain("      n: string;\n");
    expect(out).not.toContain("null");
  });

  it("aCardListTypesItsFields", () => {
    const out = types(column("root", ["c"]), {
      id: "c",
      component: "CardList",
      rows: at("/cards"),
      title: "name",
      lines: [{ field: "owed", format: "money" }],
      badge: { field: "state" },
    });
    expect(out).toContain("      name: string;\n      owed: Money | null;\n      state: string | null;\n");
  });

  it("aStatTakesItsFormat", () => {
    const stat = (id: string, path: string, format?: string): SurfaceComponent => ({
      id,
      component: "Stat",
      label: "L",
      value: at(path),
      ...(format === undefined ? {} : { format }),
    });
    const out = types(column("root", ["a", "b"]), stat("a", "/owed", "money"), stat("b", "/count"));
    expect(out).toContain("  owed: Money;\n  count: number;\n");
    expect(types(column("root", ["a"]), stat("a", "/n", "number"))).toContain("  n: number;\n");
  });

  it("aFilterChipsValueIsAString", () => {
    const chips = { id: "c", component: "FilterChips", label: "When", value: at("/args/when"), options: [] };
    expect(types(column("root", ["c"]), chips)).toContain("when: string;");
  });

  it("aMultiSelectFieldsValueIsAListOfStrings", () => {
    const picker = {
      id: "p",
      component: "MultiSelectField",
      label: "People",
      value: at("/draft/people"),
      options: at("/team/people"),
    };
    const out = types(column("root", ["p"]), picker);
    expect(out).toContain("people: string[];");
    expect(out).toContain("  team: {\n    people: {\n      value: string;\n      label: string;\n    }[];\n  };");
  });

  it("aNumberInputsValueIsANumberOrNullInRouxsCatalog", () => {
    const estimate = { id: "e", component: "NumberInput", label: "Estimate", value: at("/draft/estimate") };
    const out = typesOf(surface(column("root", ["e"]), estimate), rouxCatalog.document as unknown as CatalogDocument);
    expect(out).toContain("  draft: {\n    estimate: number | null;\n  };");
  });

  it("aBoundOptionKeepsItsDescriptionOptional", () => {
    const pick = { id: "p", component: "Select", label: "Who", value: at("/draft/who"), options: at("/team/people") };
    const out = typesOf(surface(column("root", ["p"]), pick), rouxCatalog.document as unknown as CatalogDocument);
    expect(out).toContain("description?: string;");
    expect(out).toContain("label: string;");
  });

  it("aNumberFieldsValueIsANumberOrNullAndACheckboxFieldsABoolean", () => {
    const estimate = { id: "e", component: "NumberField", label: "Estimate", value: at("/draft/estimate") };
    const done = { id: "d", component: "CheckboxField", label: "Done", value: at("/draft/done") };
    const out = types(column("root", ["e", "d"]), estimate, done);
    expect(out).toContain("  draft: {\n    estimate: number | null;\n    done: boolean;\n  };");
  });

  it("aBoundFlagAndAMapAreTyped", () => {
    const out = types(
      column("root", ["b", "t"]),
      {
        id: "b",
        component: "Button",
        label: "Go",
        disabled: at("/busy"),
        action: { event: { name: "go" } },
      },
      table("t", [{ header: "S", field: "s", tones: { Done: "success" } }]),
    );
    expect(out).toContain("  busy: boolean;\n");
    expect(out).toContain("  go: Record<string, never>;\n");
  });

  it("anEventIsTypedByItsContext", () => {
    const out = types(
      column("root", ["name", "go"]),
      { id: "name", component: "InputField", label: "N", value: at("/draft/name") },
      {
        id: "go",
        component: "Button",
        label: "Go",
        action: {
          event: {
            name: "save",
            context: {
              name: at("/draft/name"),
              fixed: "x",
              count: 2,
              on: true,
              odd: null,
            },
          },
        },
      },
    );
    expect(out).toContain(
      'export interface DemoSurfaceEvents {\n  save: {\n    name: string;\n    fixed: "x";\n    count: 2;\n    on: true;\n    odd: null;\n  };\n}\n',
    );
  });

  it("anEventContextMayReadTheVersionBesideTheFieldsItEditsAsANumberTheDraftHolds", () => {
    const name = { id: "name", component: "InputField", label: "N", value: at("/draft/name") };
    const send = (path: string): SurfaceComponent => ({
      id: "go",
      component: "Button",
      label: "Go",
      action: { event: { name: "save", context: { name: at("/draft/name"), version: at(path) } } },
    });
    const out = types(column("root", ["name", "go"]), name, send("/draft/version"));
    expect(out).toContain("  draft: {\n    name: string;\n    version: number;\n  };\n");
    expect(out).toContain("  save: {\n    name: string;\n    version: number;\n  };\n");
    expect(() => types(column("root", ["name", "go"]), name, send("/draft/name/version"))).toThrow(
      "conflictingTypes: /draft/name is used as",
    );
    for (const path of ["/draft/versoin", "/elsewhere/version"]) {
      expect(() => types(column("root", ["name", "go"]), name, send(path))).toThrow(
        `demo: ${path} has no type: nothing on the surface shows or edits it (bound by go); bind it to a path a component uses.`,
      );
    }
  });

  it("anEventContextMayReadTheVersionBesideFieldsDeeperInTheData", () => {
    const atField = { id: "at", component: "InputField", label: "At", value: at("/job/schedule/at") };
    const go: SurfaceComponent = {
      id: "go",
      component: "Button",
      label: "Go",
      action: {
        event: { name: "save", context: { at: at("/job/schedule/at"), version: at("/job/schedule/version") } },
      },
    };
    expect(types(column("root", ["at", "go"]), atField, go)).toContain(
      "  job: {\n    schedule: {\n      at: string;\n      version: number;\n    };\n  };\n",
    );
  });

  it("anEventContextReadingAnUntypedPathIsAnError", () => {
    const name = { id: "name", component: "InputField", label: "N", value: at("/draft/name") };
    const send = (path: string): SurfaceComponent => ({
      id: "go",
      component: "Button",
      label: "Go",
      action: { event: { name: "save", context: { x: at(path) } } },
    });
    for (const path of ["/draft/nme", "/nowhere/deeper"]) {
      expect(() => types(column("root", ["name", "go"]), name, send(path))).toThrow(
        `demo: ${path} has no type: nothing on the surface shows or edits it (bound by go); bind it to a path a component uses.`,
      );
    }
    // Under a field the surface edits as text, a path makes that field an object too.
    expect(() => types(column("root", ["name", "go"]), name, send("/draft/name/x"))).toThrow(
      "conflictingTypes: /draft/name is used as",
    );
  });

  it("onlyTheTypesTheTextUsesAreImported", () => {
    const first = (out: string) => out.split("\n")[1];
    const input = { id: "i", component: "InputField", label: "D", value: at("/a") };
    expect(first(types(column("root", ["i"]), input))).toBe("");
    expect(first(rowsOf([{ header: "M", field: "m", format: "money" }]))).toBe(
      'import type { Money, Pagination } from "@jwcarman/roux-web/surface";',
    );
    expect(first(rowsOf([{ header: "D", field: "d", format: "date" }]))).toBe(
      'import type { Pagination } from "@jwcarman/roux-web/surface";',
    );
    const stat = { id: "s", component: "Stat", label: "S", value: at("/s"), format: "money" };
    expect(first(types(column("root", ["s"]), stat))).toBe('import type { Money } from "@jwcarman/roux-web/surface";');
  });

  it("anEventNameUsedWithTwoContextsIsAnError", () => {
    const button = (id: string, context: unknown): SurfaceComponent => ({
      id,
      component: "Button",
      label: "Go",
      action: { event: { name: "save", context } },
    });
    expect(() => types(column("root", ["a", "b"]), button("a", { x: "1" }), button("b", { x: 1 }))).toThrow(
      'eventContextsDiffer: "save" is sent with different contexts: { x: string } by a, { x: number } by b; give each its own event name.',
    );
    expect(() => types(column("root", ["a", "b"]), button("a", { x: "1" }), button("b", { x: "1" }))).not.toThrow();
  });

  it("aPathUsedAsTwoTypesIsAnError", () => {
    const input = { id: "i", component: "InputField", label: "D", value: at("/draft/day") };
    const stat = { id: "s", component: "Stat", label: "D", value: at("/draft/day") };
    expect(() => types(column("root", ["i", "s"]), input, stat)).toThrow(
      'conflictingTypes: /draft/day is used as {"type":"string"} (i.value) and as {"type":"number"} (s.value)',
    );
  });

  it("aPathUsedAsALeafAndAnObjectIsAnError", () => {
    const input = { id: "i", component: "InputField", label: "D", value: at("/a") };
    const deeper = { id: "j", component: "InputField", label: "D", value: at("/a/b") };
    expect(() => types(column("root", ["i", "j"]), input, deeper)).toThrow(
      'conflictingTypes: /a is used as {"type":"string"} (i.value) and as an object (j.value)',
    );
  });

  it("aTableFieldUsedAsTwoTypesIsAnError", () => {
    const clash = () =>
      types(
        column("root", ["a", "b"]),
        table("a", [{ header: "X", field: "x", format: "date" }]),
        table("b", [{ header: "X", field: "x", format: "money" }]),
      );
    expect(clash).toThrow(/conflictingTypes: \/rows\/data\/\*\/x is used as \{"title":"IsoDate"/);
  });

  it("twoTablesOnOnePathMergeTheirFields", () => {
    const out = types(
      column("root", ["a", "b"]),
      table("a", [{ header: "X", field: "x" }]),
      table("b", [
        { header: "X", field: "x" },
        { header: "Y", field: "y" },
      ]),
    );
    expect(out).toContain("      x: string | null;\n      y: string | null;\n");
  });

  it("anUnknownFormatTypesItsFieldAsText", () => {
    expect(rowsOf([{ header: "H", field: "h", format: "html" }])).toContain("      h: string | null;\n");
  });

  it("aPathOfNoKeysIsAnError", () => {
    const input = { id: "i", component: "InputField", label: "D", value: at("/") };
    expect(() => types(column("root", ["i"]), input)).toThrow('emptyPath: i binds "/", which names nothing.');
  });

  it("aRelativePathIsAnError", () => {
    const input = { id: "i", component: "InputField", label: "D", value: at("name") };
    expect(() => types(column("root", ["i"]), input)).toThrow(
      'outsideTemplate: i reads "name", a relative path outside a template; write it as "/name".',
    );
  });

  it("aRelativePathInAnEventContextIsAnError", () => {
    const button = {
      id: "b",
      component: "Button",
      label: "Go",
      action: { event: { name: "go", context: { n: at("name") } } },
    };
    expect(() => types(column("root", ["b"]), button)).toThrow(
      'outsideTemplate: b reads "name", a relative path outside a template; write it as "/name".',
    );
  });

  it("aTemplateChildListTypesItsRecords", () => {
    const root = { id: "root", component: "Column", children: { componentId: "row", path: "/people" } };
    const row = { id: "row", component: "Text", text: at("name") };
    // a2ui-surface-schema types a template's records by the relative paths its children read.
    expect(types(root, row)).toContain("  people: {\n    name: string;\n  }[];\n");
  });

  it("anActionThatIsNotAnEventIsIgnored", () => {
    for (const action of ["go", {}, { event: "go" }, { event: {} }]) {
      const button = { id: "b", component: "Button", label: "Go", action };
      expect(types(column("root", ["b"]), button)).toContain("export type DemoSurfaceEvents = Record<string, never>;");
    }
  });

  it("childrenThatAreNeitherAListNorATemplateAreIgnored", () => {
    expect(types({ id: "root", component: "Column", children: "x" })).toContain("Record<string, never>");
  });

  it("anUnknownComponentIsAnError", () => {
    expect(() => types(column("root", ["table1"]), { id: "table1", component: "Grid" })).toThrow(
      'table1 is a "Grid", which the catalog doesn\'t define.',
    );
  });

  it("anUnknownChildIsAnError", () => {
    expect(() => types(column("root", ["ghost"]))).toThrow(
      'root lists the child "ghost", which the surface doesn\'t define.',
    );
  });

  it("anIdThatIsNotAWordIsAnError", () => {
    for (const id of ["", "my-items", "1st"]) {
      expect(() => surfaceTypes({ id, components: [] }, DRAWN)).toThrow(
        `Surface id "${id}" must be letters and digits, starting with a letter.`,
      );
      expect(codesOf(() => surfaceTypes({ id, components: [] }, DRAWN))).toEqual(["surfaceId"]);
    }
  });

  it("aBoundCompoundValueIsTyped", () => {
    const probe = component("Probe")
      .prop("rec", bindable(record({ a: text, b: optional(number) })))
      .prop("tones", bindable(map(money)))
      .prop("days", bindable(array(date)))
      .prop("choices", bindable(options(text)))
      .describe("A probe.")
      .build();
    const out = surfaceTypes(
      {
        id: "demo",
        components: [
          {
            id: "root",
            component: "Probe",
            rec: at("/rec"),
            tones: at("/tones"),
            days: at("/days"),
            choices: at("/choices"),
          },
        ],
      },
      [probe],
    );
    expect(out).toContain(
      "  rec: {\n    a: string;\n    b: number;\n  };\n  tones: Record<string, Money>;\n  days: string[];\n" +
        "  choices: {\n    value: string;\n    label: string;\n  }[];\n",
    );
  });

  it("aTypeParameterTakesOnlyItsOwnFields", () => {
    const A = param("A");
    const B = param("B");
    const two = component("Two")
      .generic(A)
      .generic(B)
      .prop("rows", bindable(list(A)))
      .prop("first", literal(fieldOf(A)))
      .prop("second", literal(fieldOf(B)))
      .prop("third", optional(literal(fieldOf(A))))
      .prop("many", optional(literal(array(fieldOf(A)))))
      .describe("Two parameters.")
      .build();
    const out = surfaceTypes(
      { id: "demo", components: [{ id: "root", component: "Two", rows: at("/rows"), first: "a", second: "b" }] },
      [two],
    );
    expect(out).toContain("    data: {\n      a: string;\n    }[];\n");
  });

  it("everyScalarHasItsType", () => {
    const names = ["text", "email", "url", "phone", "id", "time", "date", "number", "integer", "boolean", "money"];
    const defs = { text, email, url, phone, id, time, date, number, integer, boolean, money };
    let probe = component("Probe").describe("Every scalar.");
    // A prop named id would replace the component's own id: the id scalar is bound as anId.
    const prop = (name: string) => (name === "id" ? "anId" : name);
    for (const name of names) probe = probe.prop(prop(name), bindable(defs[name as keyof typeof defs]));
    const bound = Object.fromEntries(names.map((name) => [prop(name), at(`/${name}`)]));
    const out = surfaceTypes({ id: "demo", components: [{ id: "root", component: "Probe", ...bound }] }, [
      probe.build(),
    ]);
    const types_ = [
      "string",
      "string",
      "string",
      "string",
      "string",
      "string",
      "string",
      "number",
      "number",
      "boolean",
      "Money",
    ];
    for (const [i, name] of names.entries()) expect(out).toContain(`  ${name}: ${types_[i]};\n`);
  });

  it("aMapOfRecordsIsIndentedWhereItSits", () => {
    const probe = component("Probe")
      .prop("deep", bindable(map(record({ a: text }))))
      .describe("A map of records.")
      .build();
    const out = surfaceTypes({ id: "demo", components: [{ id: "root", component: "Probe", deep: at("/x/y") }] }, [
      probe,
    ]);
    expect(out).toContain("  x: {\n    y: Record<string, {\n      a: string;\n    }>;\n  };\n");
  });

  it("aTableWithoutItsPagingPathsIsAnError", () => {
    // The pager and the sortable headers write these: without them Next page does nothing.
    const unpaged = without(table("t", [{ header: "Name", field: "name" }], "/customers"), "pageIndex");
    expect(() => types(column("root", ["t"]), unpaged)).toThrow(
      't has no pageIndex, which a DataTable always needs; bind it, e.g. "pageIndex": {"@path": "/customersArgs/pageIndex"}.',
    );
    const unsorted = without(table("t", [{ header: "Name", field: "name", sort: "NAME" }], "/customers"), "sortBy");
    expect(() => types(column("root", ["t"]), unsorted)).toThrow(
      't has no sortBy, which a DataTable always needs; bind it, e.g. "sortBy": {"@path": "/customersArgs/sortBy"}.',
    );
    // With nothing bound to name its args after, the example is named after the component.
    const literal = { id: "t", component: "DataTable", rows: { data: [], pagination: {} }, columns: [] };
    expect(() => types(column("root", ["t"]), literal)).toThrow('"pageIndex": {"@path": "/tArgs/pageIndex"}.');
  });

  it("aMissingRequiredPropIsAnErrorAndAnOptionalOneIsNot", () => {
    const noColumns = without(table("t", [], "/rows"), "columns");
    expect(() => types(column("root", ["t"]), noColumns)).toThrow("t has no columns, which a DataTable always needs.");
    const bare = { id: "b", component: "Button", label: "Go" };
    expect(() => types(column("root", ["b"]), bare)).toThrow("b has no action, which a Button always needs.");
    expect(types(column("root", ["b"]), { ...bare, action: { event: { name: "go" } } })).toContain("go:");
  });

  it("twoBoundMapsAndArraysMergeAndClash", () => {
    const probe = component("Probe")
      .prop("m", bindable(map(text)))
      .prop("n", bindable(map(text)))
      .prop("a", bindable(array(date)))
      .prop("b", bindable(array(date)))
      .prop("t", optional(bindable(text)))
      .describe("Same paths.")
      .build();
    const filled = { m: at("/m"), n: at("/n"), a: at("/a"), b: at("/b") };
    const make = (props: Record<string, unknown>) =>
      surfaceTypes({ id: "demo", components: [{ id: "root", component: "Probe", ...filled, ...props }] }, [probe]);
    const same = make({ m: at("/p"), n: at("/p"), a: at("/q"), b: at("/q") });
    expect(same).toContain("  p: Record<string, string>;\n  q: string[];\n");
    expect(() => make({ m: at("/p"), n: at("/p/k") })).toThrow("conflictingTypes: /p is used as");
    expect(() => make({ a: at("/q"), t: at("/q") })).toThrow("conflictingTypes: /q is used as");
    expect(() => make({ a: at("/q"), b: at("/q/z") })).toThrow("conflictingTypes: /q is used as");
  });

  it("anObjectBeforeALeafIsAnError", () => {
    const deeper = { id: "j", component: "InputField", label: "D", value: at("/a/b") };
    const input = { id: "i", component: "InputField", label: "D", value: at("/a") };
    expect(() => types(column("root", ["j", "i"]), deeper, input)).toThrow(
      'conflictingTypes: /a is used as an object (j.value) and as {"type":"string"} (i.value)',
    );
  });

  it("aFieldShownInTwoFormatsIsAnErrorWhichEverComesFirst", () => {
    expect(() =>
      rowsOf([
        { header: "A", field: "x", format: "money" },
        { header: "B", field: "x", format: "date" },
      ]),
    ).toThrow(/conflictingTypes: \/x is used as \{"title":"Money"/);
  });

  it("aFieldShownInTwoFormatsIsAnError", () => {
    expect(() =>
      rowsOf([
        { header: "A", field: "x", format: "date" },
        { header: "B", field: "x", format: "money" },
      ]),
    ).toThrow(/conflictingTypes: \/x is used as \{"title":"IsoDate"/);
  });

  it("aLinkParamStaysAStringWhateverTheOrder", () => {
    const link = { to: "/x/$k", params: { k: "x" } };
    const first = rowsOf([
      { header: "A", field: "a", link },
      { header: "X", field: "x" },
    ]);
    const second = rowsOf([
      { header: "X", field: "x" },
      { header: "A", field: "a", link },
    ]);
    for (const out of [first, second]) expect(out).toContain("      x: string;\n");
  });

  it("aCellFieldMayBeOptionalInItsRecord", () => {
    const A = param("A");
    const cells = component("Cells")
      .generic(A)
      .prop("rows", bindable(list(A)))
      .prop("cells", literal(array(record({ field: optional(fieldOf(A)), format: optional(oneOf(["date"])) }))))
      .describe("Cells.")
      .build();
    const out = surfaceTypes(
      {
        id: "demo",
        components: [{ id: "root", component: "Cells", rows: at("/r"), cells: [{ field: "d", format: "date" }] }],
      },
      [cells],
    );
    expect(out).toContain("      d: string | null;\n");
  });

  it("aBindingOnALiteralPropIsAnErrorAndAnEventInATextIsNoEvent", () => {
    const A = param("A");
    const odd = component("Odd")
      .generic(A)
      .prop("rows", bindable(list(A)))
      .prop("named", bindable(fieldOf(A)))
      .prop("size", optional(literal(text)))
      .describe("Odd.")
      .build();
    const out = surfaceTypes(
      {
        id: "demo",
        components: [
          // `named` holds a plain string: not a field of the rows.
          { id: "root", component: "Odd", rows: at("/r"), named: "name" },
          { id: "other", component: "Heading", text: { event: { name: "ghost" } } },
        ],
      },
      [odd, ...DRAWN],
    );
    expect(out).toContain("  r: {\n    data: Record<string, never>[];");
    expect(out).not.toContain("ghost");
    const sized = { id: "root", component: "Odd", rows: at("/r"), named: "name", size: at("/size") };
    expect(() => surfaceTypes({ id: "demo", components: [sized] }, [odd])).toThrow(
      "unexpectedBinding: root binds a value the catalog says must be written literally.",
    );
    const bound = surfaceTypes(
      { id: "demo", components: [{ id: "root", component: "Odd", rows: at("/r"), named: at("/n") }] },
      [odd],
    );
    expect(bound).toContain("  n: string;\n");
  });

  it("aComponentTheCatalogLeavesOutIsAnErrorNamingIt", () => {
    const accordion = { id: "a", component: "Accordion", title: at("/title") };
    expect(() => types(column("root", ["a"]), accordion)).toThrow("Accordion");
  });

  it("aPathNothingTypesIsAnErrorNamingThePathAndItsComponent", () => {
    const show = { id: "show", component: "Stat", label: "S", value: at("/shown") };
    const go = {
      id: "go",
      component: "Button",
      label: "Go",
      action: { event: { name: "go", context: { x: at("/lost") } } },
    };
    expect(() => types(column("root", ["show", "go"]), show, go)).toThrow(
      "demo: /lost has no type: nothing on the surface shows or edits it (bound by go); bind it to a path a component uses.",
    );
  });

  it("typesASurfaceDrawnWithTheRealCatalogEveryPathRequired", () => {
    const surface: Drawn = {
      id: "demo",
      components: [
        { id: "root", component: "Column", children: ["form", "owed"] },
        { id: "form", component: "Form", child: "fields", submit: "save" },
        { id: "fields", component: "Column", children: ["name", "save"] },
        { id: "name", component: "TextField", label: "Name", value: at("/draft/name") },
        {
          id: "save",
          component: "Button",
          label: "Save",
          action: { event: { name: "save", context: { name: at("/draft/name") } } },
        },
        { id: "owed", component: "Stat", label: "Owed", value: at("/owed"), format: "money" },
      ],
    };
    const out = typesOf(surface, rouxCatalog.document as unknown as CatalogDocument);
    expect(out).toContain('import type { Money } from "@jwcarman/roux-web/surface";');
    expect(out).toContain("  owed: Money;\n  draft: {\n    name: string;\n  };\n");
    expect(out).toContain("  save: {\n    name: string;\n  };\n");
  });

  it("aSurfaceBindingNothingHasEmptyTypes", () => {
    expect(surfaceTypes({ id: "plain", components: [] }, DRAWN)).toBe(
      [
        "// Generated from plain.surface.json and the typed catalog. Do not edit.",
        "",
        "/** What the plain surface shows, by top-level path: each is bound to a query or kept locally. */",
        "export type PlainSurfaceData = Record<string, never>;",
        "",
        "/** What each of the plain surface's events carries. */",
        "export type PlainSurfaceEvents = Record<string, never>;",
        "",
        "/** The plain surface, for its binding: its data, its events, and what fills each path (its data block). */",
        "export type PlainSurface = {",
        "  data: PlainSurfaceData;",
        "  events: PlainSurfaceEvents;",
        "  sources: Record<string, never>;",
        "};",
        "",
      ].join("\n"),
    );
  });

  it("aKeyThatIsNoIdentifierIsQuotedAndANumberedSegmentIsAnArrayIndex", () => {
    const input = { id: "i", component: "InputField", label: "D", value: at("/a-b/9") };
    expect(types(column("root", ["i"]), input)).toContain('  "a-b": string[];\n');
  });

  // Fields follow first use walking the tree from the root, so a child counts where its parent puts it: each of
  // these puts the wanted component ahead of "early", which sits before it in the file.
  const early = { id: "early", component: "Stat", label: "E", value: at("/early") };
  const wanted = { id: "wanted", component: "Stat", label: "W", value: at("/wanted") };
  const firstIsWanted = (out: string) => expect(out.indexOf("wanted")).toBeLessThan(out.indexOf("early"));

  it("aListedChildIsFollowedInOrder", () => {
    firstIsWanted(types(column("root", ["wanted", "early"]), early, wanted));
  });

  it("aSingleChildIsFollowed", () => {
    const props: ComponentDef["props"] = { content: { kind: "child", optional: false } };
    const wrap = { ...DRAWN[0], name: "Wrap", props };
    const out = surfaceTypes(
      { id: "demo", components: [{ id: "root", component: "Wrap", content: "wanted" }, early, wanted] },
      [wrap, ...DRAWN],
    );
    firstIsWanted(out);
  });

  it("aChildThatIsNotAnIdIsIgnored", () => {
    expect(() => types(column("root", [1, "wanted"] as unknown as string[]), wanted)).not.toThrow();
    const props: ComponentDef["props"] = { content: { kind: "child", optional: false } };
    const wrap = { ...DRAWN[0], name: "Wrap", props };
    const loose = { id: "root", component: "Wrap", content: 1 };
    expect(() => surfaceTypes({ id: "demo", components: [loose] }, [wrap])).not.toThrow();
  });

  it("aPropThatIsNotChildrenIsNotFollowed", () => {
    // These strings and objects are words a component shows, not child ids: none may be read as one.
    const labels = component("Labels")
      .prop("words", literal(array(text)))
      .prop("template", literal(record({ componentId: text })))
      .describe("Words.")
      .build();
    const root = { id: "root", component: "Labels", words: ["ghost"], template: { componentId: "ghost" } };
    expect(() => surfaceTypes({ id: "demo", components: [root] }, [labels])).not.toThrow();
  });

  it("aDeepPathNestsInOrder", () => {
    const input = { id: "i", component: "InputField", label: "D", value: at("/a/b/c") };
    expect(types(column("root", ["i"]), input)).toContain("  a: {\n    b: {\n      c: string;\n    };\n  };\n");
  });

  it("twoTablesMergeANullableFieldWithARequiredOne", () => {
    const out = types(
      column("root", ["a", "b"]),
      table("a", [{ header: "X", field: "x" }]),
      table("b", [{ header: "N", field: "n", link: { to: "/n/$k", params: { k: "x" } } }]),
    );
    expect(out).toContain("      x: string;\n      n: string | null;\n");
  });

  it("aMapOfOnePathHoldingTwoTypesIsAnError", () => {
    const probe = component("Probe")
      .prop("m", bindable(map(text)))
      .prop("d", bindable(map(date)))
      .describe("Maps.")
      .build();
    const root = { id: "root", component: "Probe", m: at("/p"), d: at("/p") };
    expect(() => surfaceTypes({ id: "demo", components: [root] }, [probe])).toThrow(
      "One path is used as Record<string, string> in one place and Record<string, string (a yyyy-mm-dd date)> in another.",
    );
  });

  it("aLeafAndAnArrayOrMapOnOnePathIsAnError", () => {
    const probe = component("Probe")
      .prop("t", optional(bindable(text)))
      .prop("a", optional(bindable(array(date))))
      .prop("m", optional(bindable(map(text))))
      .describe("Same paths.")
      .build();
    const two = (first: Record<string, unknown>, second: Record<string, unknown>) =>
      surfaceTypes(
        {
          id: "demo",
          components: [
            { id: "root", component: "Probe", ...first, children: ["next"] },
            { id: "next", component: "Probe", ...second },
          ],
        },
        [{ ...probe, props: { ...probe.props, children: { kind: "children", optional: true } } }],
      );
    expect(() => two({ t: at("/q") }, { a: at("/q") })).toThrow("conflictingTypes: /q is used as");
    expect(() => two({ t: at("/q") }, { m: at("/q") })).toThrow("conflictingTypes: /q is used as");
    expect(() => two({ a: at("/q") }, { m: at("/q") })).toThrow("conflictingTypes: /q is used as");
    expect(() => two({ m: at("/q") }, { a: at("/q") })).toThrow("conflictingTypes: /q is used as");
  });

  it("aComponentNoOneReachesIsStillTyped", () => {
    const orphan = { id: "lost", component: "Stat", label: "L", value: at("/lost") };
    expect(types(column("root", []), orphan)).toContain("  lost: number;\n");
    expect(types(orphan)).toContain("  lost: number;\n");
  });

  it("aCycleOfChildrenTerminates", () => {
    const a = column("a", ["b"]);
    const b = column("b", ["a"]);
    expect(() => types(a, b)).not.toThrow();
  });

  it("aRowActionOfAnArrayCarriesItsItemsFieldsAndAFieldTheItemsLackStaysAsTheyAre", () => {
    const T = param("T");
    const strip = component("Strip")
      .generic(T)
      .prop("rows", bindable(array(T)))
      .prop("fields", literal(array(record({ field: fieldOf(T) }))))
      .prop("actions", literal(array(record({ event: text, context: map(text) }))))
      .prop("note", literal(record({ to: text, params: map(text) })))
      .describe("An array of records with plain-text actions and a note.")
      .build();
    const out = surfaceTypes(
      {
        id: "demo",
        components: [
          {
            id: "root",
            component: "Strip",
            rows: at("/items"),
            fields: [{ field: "name" }],
            actions: [{ event: "pick", context: { chosen: "name" } }],
            note: { to: "/x/$k", params: { k: "nowhere" } },
          },
        ],
      },
      [strip],
    );
    expect(out).toContain("  items: {\n    name: string;\n  }[];\n");
    expect(out).toContain("  pick: {\n    chosen: string;\n  };\n");
  });

  it("aTablesActionThatIsNoEventSendsNothing", () => {
    const out = types(column("root", ["t"]), {
      ...table("t", [{ header: "Name", field: "name" }]),
      actions: ["remove"],
    });
    expect(out).toContain("export type DemoSurfaceEvents = Record<string, never>;");
  });

  it("aRowActionContextNamingNoFieldIsText", () => {
    const out = types(column("root", ["t"]), {
      ...table("t", [{ header: "Name", field: "name" }]),
      actions: [{ label: "Remove", event: "removeLine", context: { id: 5 } }],
    });
    expect(out).toContain("  removeLine: {\n    id: string;\n  };\n");
  });

  it("aLinkWithNoParamsSendsNoFields", () => {
    const out = rowsOf([{ header: "Name", field: "name", link: { to: "/x" } }]);
    expect(out).toContain("      name: string | null;\n");
  });

  it("aListOfScalarsHasNoFieldsToNarrow", () => {
    const names = component("Names")
      .prop("rows", bindable(array(text)))
      .describe("A list of text.")
      .build();
    const out = surfaceTypes({ id: "demo", components: [{ id: "root", component: "Names", rows: at("/names") }] }, [
      names,
    ]);
    expect(out).toContain("  names: string[];\n");
  });

  it("aRecordLinkParamNamingAFieldNothingTypesIsAnErrorNamingThePath", () => {
    const T = param("T");
    const linked = component("Linked")
      .generic(T)
      .prop("record", bindable(T))
      .prop("link", literal(record({ to: text, params: map(fieldOf(T)) })))
      .describe("A record with a link.")
      .build();
    expect(() =>
      surfaceTypes(
        {
          id: "demo",
          components: [
            {
              id: "root",
              component: "Linked",
              record: at("/estimate"),
              link: { to: "/x/$k", params: { k: "missing" } },
            },
          ],
        },
        [linked],
      ),
    ).toThrow("demo: /estimate/missing has no type: nothing on the surface shows or edits it; bind it to a path");
  });

  it("aRequiredPropTheCatalogDoesNotDeclareIsStillMissing", () => {
    const catalog = toA2ui(DRAWN, { catalogId: "test", version: "0" }).document as unknown as CatalogDocument;
    const heading = catalog.components.Heading as unknown as {
      required: string[];
      properties: Record<string, unknown>;
    };
    const undeclared = {
      ...catalog,
      components: {
        ...catalog.components,
        Heading: { ...heading, required: [...heading.required, "ghost"] },
      },
    } as unknown as CatalogDocument;
    expect(() => typesOf(surface({ id: "h", component: "Heading", text: "Hi" }), undeclared)).toThrow(
      "h has no ghost, which a Heading always needs.",
    );
  });

  it("aPathThatIsNotTextIsNoBindingWhenAMissingPropNamesWhereToBindIt", () => {
    const { id, component, ...rest } = without(calendar(), "from");
    const odd = { id, component, odd: { "@path": 5 }, ...rest };
    expect(() => types(column("root", ["c"]), odd)).toThrow(
      'c has no from, which a Calendar always needs; bind it, e.g. "from": {"@path": "/itemsArgs/from"}.',
    );
  });

  it("aVersionBesideNothingButItselfIsNoRecordsVersion", () => {
    const input = { id: "i", component: "InputField", label: "At", value: at("/job/at") };
    const go: SurfaceComponent = {
      id: "go",
      component: "Button",
      label: "Go",
      action: { event: { name: "save", context: { version: at("/job/schedule/version") } } },
    };
    expect(() => types(column("root", ["i", "go"]), input, go)).toThrow(
      "demo: /job/schedule/version has no type: nothing on the surface shows or edits it (bound by go); bind it to a path a component uses.",
    );
  });

  it("aFieldOfATemplatesRecordThatIsOnlyEditedIsStillRequired", () => {
    const root = {
      id: "root",
      component: "PageHeader",
      title: "People",
      actions: { componentId: "row", path: "/people" },
    };
    const row = { id: "row", component: "TextField", label: "Name", value: at("name") };
    const out = typesOf(surface(root, row), rouxCatalog.document as unknown as CatalogDocument);
    expect(out).toContain("  people: {\n    name: string;\n  }[];\n");
  });

  describe("an untyped path is refused naming the component that binds it", () => {
    const sendsNowhere = (id: string): SurfaceComponent => ({
      id,
      component: "Button",
      label: "Go",
      action: { event: { name: "save", context: { x: at("/nowhere") } } },
    });
    const refusal = (by: string) =>
      `demo: /nowhere has no type: nothing on the surface shows or edits it (bound by ${by}); bind it to a path a component uses.`;

    it("the first of them", () => {
      expect(() => types(column("root", ["a", "b"]), sendsNowhere("a"), sendsNowhere("b"))).toThrow(refusal("a"));
    });

    it("even when it is the surface's first component", () => {
      expect(() => types(sendsNowhere("only"))).toThrow(refusal("only"));
    });

    it("as an untypedPath problem, with its component and path", () => {
      let problems: SurfaceRefusal["problems"] = [];
      try {
        types(sendsNowhere("only"));
      } catch (error) {
        problems = (error as SurfaceRefusal).problems;
      }
      expect(problems).toEqual([expect.objectContaining({ code: "untypedPath", component: "only", path: "/nowhere" })]);
    });
  });

  it("anEventNamedNoTextSendsNothing", () => {
    const name = { id: "name", component: "InputField", label: "N", value: at("/draft/name") };
    const sends = (id: string, event: unknown): SurfaceComponent => ({
      id,
      component: "Button",
      label: "Go",
      action: { event },
    });
    const out = types(
      column("root", ["name", "a", "b", "c"]),
      name,
      sends("a", { name: "5", context: { x: at("/draft/name") } }),
      sends("b", { name: 5, context: { v: at("/draft/version") } }),
      sends("c", { name: "save", context: { v: at("/draft/version") } }),
    );
    expect(out).toContain('  "5": {\n    x: string;\n  };\n');
    expect(out).toContain("  save: {\n    v: number;\n  };\n");
  });

  it("anEventWrittenWhereNoActionIsIsNoEvent", () => {
    const name = { id: "name", component: "InputField", label: "N", value: at("/draft/name") };
    const save: SurfaceComponent = {
      id: "go",
      component: "Button",
      label: "Go",
      action: { event: { name: "save", context: { v: at("/draft/version") } } },
    };
    const ghost = {
      id: "g",
      component: "Text",
      text: { event: { name: "ghost", context: { v: at("/draft/version") } } },
    };
    const out = types(column("root", ["name", "go", "g"]), name, save, ghost);
    expect(out).toContain("  save: {\n    v: number;\n  };\n");
    expect(out).not.toContain("ghost");
  });

  it("aRowActionOfAnArrayCarriesItsItemsFieldsAsTheyAreTyped", () => {
    const T = param("T");
    const strip = component("Strip")
      .generic(T)
      .prop("rows", bindable(array(T)))
      .prop("total", literal(fieldOf(T, number)))
      .prop("actions", literal(array(record({ event: text, context: map(text) }))))
      .describe("An array of records with a number and an action.")
      .build();
    const out = surfaceTypes(
      {
        id: "demo",
        components: [
          {
            id: "root",
            component: "Strip",
            rows: at("/items"),
            total: "total",
            actions: [{ event: "pick", context: { chosen: "total" } }],
          },
        ],
      },
      [strip],
    );
    expect(out).toContain("  pick: {\n    chosen: number;\n  };\n");
  });

  it("aTablesActionsMayHoldWhatIsNoAction", () => {
    const out = types(column("root", ["t"]), {
      ...table("t", [{ header: "Name", field: "name" }]),
      actions: [null, "remove", { label: "Remove" }, { event: 5 }],
    });
    expect(out).toContain("      name: string | null;\n");
    expect(out).toContain("export type DemoSurfaceEvents = Record<string, never>;");
  });

  it("aLinkParamOfAListOfScalarsHasNoFieldToNarrow", () => {
    const names = component("Names")
      .prop("rows", bindable(array(text)))
      .prop("note", literal(record({ to: text, params: map(text) })))
      .describe("A list of text with a link.")
      .build();
    const out = surfaceTypes(
      {
        id: "demo",
        components: [
          { id: "root", component: "Names", rows: at("/names"), note: { to: "/x/$k", params: { k: "name" } } },
        ],
      },
      [names],
    );
    expect(out).toContain("  names: string[];\n");
  });

  it("aRowActionContextValueThatIsNoTextNamesNoFieldToNarrow", () => {
    const out = types(column("root", ["t"]), {
      ...table("t", [{ header: "Truth", field: "true" }]),
      actions: [{ label: "Remove", event: "removeLine", context: { id: true } }],
    });
    expect(out).toContain("      true: string | null;\n");
  });

  it("aLinkOfACalendarNarrowsTheFieldsItsParamsName", () => {
    const badge = { badge: { field: "status" } };
    const linked = calendar({ ...badge, link: { to: "/items/$itemId", params: { itemId: "status" } } });
    expect(types(column("root", ["c"]), linked)).toContain("      status: string;\n");
    const unlinked = calendar({ ...badge, link: { params: { itemId: "status" } } });
    expect(types(column("root", ["c"]), unlinked)).toContain("      status: string | null;\n");
  });

  it("aContextWithNoEventSendsNothing", () => {
    const T = param("T");
    const probe = component("Probe")
      .generic(T)
      .prop("rows", bindable(array(T)))
      .prop("columns", literal(array(record({ field: fieldOf(T) }))))
      .prop("meta", literal(record({ context: map(text) })))
      .describe("An array of records and a note that looks like an event.")
      .build();
    const out = surfaceTypes(
      {
        id: "demo",
        components: [
          {
            id: "root",
            component: "Probe",
            rows: at("/items"),
            columns: [{ field: "name" }],
            meta: { context: { k: "name" } },
          },
        ],
      },
      [probe],
    );
    expect(out).toContain("  items: {\n    name: string | null;\n  }[];\n");
  });

  it("aTypeWithNullFirstIsNarrowedToItsOtherType", () => {
    const catalog = toA2ui(DRAWN, { catalogId: "test", version: "0" }).document as unknown as CatalogDocument;
    type Annotated = {
      metadata: { extensions: { com_jwcarman_valueSchema: { binds: { rows: { fields: unknown[] } } } } };
    };
    const components = catalog.components as unknown as Record<string, Annotated>;
    const { metadata } = components.DataTable;
    const { binds } = metadata.extensions.com_jwcarman_valueSchema;
    const nullFirst = { name: "/columns/*/field", type: { type: ["null", "string"] } };
    const edited = {
      ...catalog,
      components: {
        ...components,
        DataTable: {
          ...components.DataTable,
          metadata: {
            extensions: {
              com_jwcarman_valueSchema: {
                binds: { ...binds, rows: { ...binds.rows, fields: [nullFirst, ...binds.rows.fields.slice(1)] } },
              },
            },
          },
        },
      },
    } as unknown as CatalogDocument;
    const linked = table("t", [{ header: "Name", field: "name", link: { to: "/x/$k", params: { k: "name" } } }]);
    expect(typesOf(surface(column("root", ["t"]), linked), edited)).toContain("      name: string;\n");
  });

  it("aSurfaceReportsEveryProblemAtOnceEachWithItsCodeAndPlace", () => {
    const empty = { id: "t", component: "DataTable", rows: at("/rows"), emptyText: [{ if: true, then: "None" }] };
    const nameless = { id: "s", component: "Stat", value: at("/n") };
    let refusal: SurfaceRefusal | undefined;
    try {
      surfaceTypesOf(
        { id: "demo", data: { rows: { local: true } }, components: [column("root", ["t", "s"]), empty, nameless] },
        toA2ui(DRAWN, { catalogId: "test", version: "0" }).document as unknown as CatalogDocument,
        CONTRACTS,
      );
    } catch (error) {
      refusal = error as SurfaceRefusal;
    }
    expect(refusal).toBeInstanceOf(SurfaceRefusal);
    expect(refusal?.problems.map(({ code, component, prop, path }) => ({ code, component, prop, path }))).toEqual(
      expect.arrayContaining([
        { code: "unnamedPath", component: "s", prop: "value", path: "/n" },
        { code: "missingProp", component: "s", prop: "label", path: undefined },
        { code: "noOtherwise", component: "t", prop: "emptyText", path: undefined },
      ]),
    );
  });

  it("aProblemSurfaceSchemaFindsOnAComponentNamesTheComponent", () => {
    let refusal: SurfaceRefusal | undefined;
    try {
      types(column("root", ["s"]), { id: "s", component: "Stat", label: "N", value: at("/n"), bogus: "x" });
    } catch (error) {
      refusal = error as SurfaceRefusal;
    }
    expect(refusal?.problems.map(({ code, component }) => ({ code, component }))).toEqual([
      { code: "undeclaredProp", component: "s" },
    ]);
  });

  it("everyProblemSurfaceSchemaFindsIsNamedOnItsOwnLine", () => {
    const clash = (id: string, component: string, path: string) => ({ id, component, label: id, value: at(path) });
    expect(() =>
      types(
        column("root", ["a", "b", "c", "d"]),
        clash("a", "InputField", "/p"),
        clash("b", "Stat", "/p"),
        clash("c", "InputField", "/q"),
        clash("d", "Stat", "/q"),
      ),
    ).toThrow(/^demo is not a surface roux can type:\nconflictingTypes: \/p [^\n]*\nconflictingTypes: \/q [^\n]*$/);
  });

  it("aComponentWithoutAnIdIsRefusedInSurfaceSchemasWords", () => {
    expect(() => types({ component: "Heading", text: "Hi" } as unknown as SurfaceComponent)).toThrow(
      'invalidComponent: components[0] isn\'t a component: it needs a string "id" and a string "component".',
    );
  });

  it("aRequiredPropOfASchemaWithNoPropertiesIsMissingAndNotBindable", () => {
    const catalog = toA2ui(DRAWN, { catalogId: "test", version: "0" }).document as unknown as CatalogDocument;
    const bare = {
      ...catalog,
      components: { ...catalog.components, Heading: { type: "object", required: ["text"] } },
    } as unknown as CatalogDocument;
    expect(() => typesOf(surface({ id: "h", component: "Heading" }), bare)).toThrow(
      "h has no text, which a Heading always needs.",
    );
  });

  it("theSameRowActionInTwoPlacesWithOneContextIsOneEvent", () => {
    const remove = {
      label: "Remove",
      event: "removeLine",
      context: { id: "id" },
    };
    const out = types(
      column("root", ["t", "u"]),
      { ...table("t", [{ header: "Name", field: "name" }]), actions: [remove] },
      { ...table("u", [{ header: "Name", field: "name" }], "/others"), actions: [remove] },
    );
    expect(out).toContain("  removeLine: {\n    id: string;\n  };\n");
  });
});

describe("the output is stable", () => {
  const input = (id: string, path: string): SurfaceComponent => ({
    id,
    component: "InputField",
    label: id,
    value: at(path),
  });

  it("theOutputIsStable", () => {
    const parts = [input("a", "/first/x"), input("b", "/second/y")];
    const forward = types(column("root", ["a", "b"]), ...parts);
    expect(types(column("root", ["a", "b"]), ...parts)).toBe(forward);
    expect(forward.indexOf("first")).toBeLessThan(forward.indexOf("second"));

    const reordered = types(column("root", ["b", "a"]), ...parts);
    expect(reordered.indexOf("second")).toBeLessThan(reordered.indexOf("first"));
    // Where a component sits in the file changes nothing: fields follow first use in the tree.
    expect(types(...[...parts].reverse(), column("root", ["a", "b"]))).toBe(forward);
  });

  it("fieldsFollowTheirColumnsOrder", () => {
    const out = rowsOf([
      { header: "B", field: "b" },
      { header: "A", field: "a" },
    ]);
    expect(out.indexOf("b: string")).toBeLessThan(out.indexOf("a: string"));
  });
});

describe("a rule list", () => {
  const ROUX = rouxCatalog.document as unknown as CatalogDocument;
  const searched = { "@call": "required", args: { value: at("/rowsArgs/search") } };
  const search: SurfaceComponent = {
    id: "search",
    component: "TextField",
    label: "Search",
    value: at("/rowsArgs/search"),
  };
  const listed = (emptyText: unknown) =>
    typesOf(
      surface(column("root", ["search", "t"]), search, {
        ...table("t", [{ header: "Name", field: "name" }]),
        emptyText,
      }),
      ROUX,
    );

  it("aRuleWithAnotherKeyIsRefused", () => {
    expect(() => listed([{ when: searched, then: "x" }, { then: "y" }])).toThrow(
      't\'s emptyText rule 1 has "when": a rule is {"if", "then"}, and the last is {"then"} alone.',
    );
  });

  it("anEarlyOtherwiseIsRefused", () => {
    expect(() => listed([{ then: "x" }, { if: searched, then: "y" }])).toThrow(
      't\'s emptyText rule 1 has no "if", so the rules after it never apply: only the last rule is {"then"} alone.',
    );
  });

  it("aTextRuleListNeedsAnOtherwise", () => {
    expect(() => listed([{ if: searched, then: "x" }])).toThrow(
      't\'s emptyText needs a last rule with only a "then": the text shown when no "if" matches.',
    );
  });

  it("aThenThatIsNotTextIsRefused", () => {
    const notText = "t's emptyText rule 1's then is not text: write text, a path to text, or a formatString call.";
    expect(() => listed([{ then: 5 }])).toThrow(notText);
    expect(() => listed([{ then: searched }])).toThrow(notText);
  });

  it("anIfThatIsNotAYesOrNoIsRefused", () => {
    expect(() => listed([{ if: "/rowsArgs/search", then: "x" }, { then: "y" }])).toThrow(
      't\'s emptyText rule 1\'s if is not a yes-or-no: write true, false, {"@path": "/..."} or a call such as {"@call": "required", ...}.',
    );
  });

  it("anIfThatIsAnObjectButNotAPathOrCallIsRefused", () => {
    const said = "t's emptyText rule 1's if is not a yes-or-no";
    expect(() => listed([{ if: {}, then: "x" }, { then: "y" }])).toThrow(said);
    expect(() => listed([{ if: null, then: "x" }, { then: "y" }])).toThrow(said);
  });

  it("aLiteralYesOrNoIfIsAllowed", () => {
    expect(() => listed([{ if: false, then: "x" }, { then: "y" }])).not.toThrow();
  });

  it("namesEachRuleProblemWithItsCode", () => {
    expect(codesOf(() => listed([]))).toEqual(["noRules"]);
    expect(codesOf(() => listed(["No match", { then: "y" }]))).toEqual(["notARule"]);
    expect(codesOf(() => listed([{ when: searched, then: "x" }, { then: "y" }]))).toEqual(["ruleKey"]);
    expect(codesOf(() => listed([{ if: "/rowsArgs/search", then: "x" }, { then: "y" }]))).toEqual(["ruleIf"]);
    expect(codesOf(() => listed([{ then: "x" }, { if: searched, then: "y" }]))).toEqual([
      "earlyOtherwise",
      "noOtherwise",
    ]);
    expect(codesOf(() => listed([{ then: 5 }]))).toEqual(["ruleThen"]);
  });

  it("anEmptyRuleListIsRefused", () => {
    expect(() => listed([])).toThrow(
      't\'s emptyText has no rules: write the value, or rules ending in {"then"} alone.',
    );
  });

  it("aNonTextRuleListNeedsNoOtherwise", () => {
    const Goal = component("Goal")
      .prop("goal", literal(conditional(number)))
      .describe("g")
      .build();
    const goal = { id: "g", component: "Goal", goal: [{ if: at("/x/met"), then: 3 }] };
    expect(() => surfaceTypes(surface(column("root", ["g"]), goal), [...DRAWN, Goal])).not.toThrow();
  });

  it("aThenThatIsNullOrACallOfNoNameIsNotText", () => {
    const notText = "t's emptyText rule 1's then is not text";
    expect(() => listed([{ then: null }])).toThrow(notText);
    expect(() => listed([{ then: { "@call": ["formatString"], args: { value: "x" } } }])).toThrow(notText);
  });

  it("onlyAPathAnIfBindsGetsTheRequiredHint", () => {
    const unknown: SurfaceComponent = { id: "u", component: "Nope" };
    const rules = [{ if: searched, then: "x" }, { then: "y" }];
    let said = "";
    try {
      typesOf(
        surface(column("root", ["t", "u"]), unknown, {
          ...table("t", [{ header: "Name", field: "name" }]),
          emptyText: rules,
        }),
        ROUX,
      );
    } catch (error) {
      said = String(error);
    }
    expect(said).toContain("unknownComponent");
    expect(said).not.toContain('An "if" is true or false');
  });

  it("aRuleThatIsNotAnObjectIsRefused", () => {
    expect(() => listed(["No match", { then: "y" }])).toThrow(
      't\'s emptyText rule 1 is not a rule: a rule is {"if", "then"}, and the last is {"then"} alone.',
    );
  });

  it("aCallIsTextOnlyWhereTheCatalogSaysItReturnsText", () => {
    const noFunctions = { ...ROUX, functions: undefined } as unknown as CatalogDocument;
    const call = [{ then: { "@call": "formatString", args: { value: "x" } } }];
    expect(() =>
      typesOf(
        surface(column("root", ["t"]), { ...table("t", [{ header: "Name", field: "name" }]), emptyText: call }),
        noFunctions,
      ),
    ).toThrow("t's emptyText rule 1's then is not text");
  });

  it("aToneRuleListNeedsNoOtherwise", () => {
    const stat = {
      id: "s",
      component: "Stat",
      label: "Overdue",
      value: at("/c/count"),
      tone: [{ if: at("/c/any"), then: "error" }],
    };
    expect(typesOf(surface(column("root", ["s"]), stat), ROUX)).toContain("any: boolean;");
  });

  it("aTextPathAsAnIfNamesRequired", () => {
    expect(() => listed([{ if: at("/rowsArgs/search"), then: "x" }, { then: "y" }])).toThrow(
      'An "if" is true or false, and text never is: for "has text", write {"@call": "required", "args": {"value": {"@path": "/rowsArgs/search"}}}.',
    );
  });

  it("aGoodRuleListTypesItsPaths", () => {
    const out = listed([
      { if: searched, then: { "@call": "formatString", args: { value: "No match for ${/rowsArgs/search}" } } },
      { if: at("/flags/stale"), then: at("/msg") },
      { then: "Nothing yet" },
    ]);
    expect(out).toContain("search: string;");
    expect(out).toContain("stale: boolean;");
    expect(out).toContain("msg: string;");
  });
});

describe("a page's pagination", () => {
  const ROUX = rouxCatalog.document as unknown as CatalogDocument;
  const total = at("/rows/pagination/totalElementCount");
  const withTable = (shown: SurfaceComponent) =>
    typesOf(surface(column("root", ["n", "t"]), shown, table("t", [{ header: "Name", field: "name" }])), ROUX);

  it("aPagesTotalBindsToAStat", () => {
    const out = withTable({ id: "n", component: "Stat", label: "Customers", value: total, format: "integer" });
    expect(out).toContain("pagination: Pagination;");
  });

  it("aPagesTotalBindsIntoText", () => {
    const text = { "@call": "formatString", args: { value: "${/rows/pagination/totalElementCount} customers" } };
    expect(withTable({ id: "n", component: "Text", text })).toContain("pagination: Pagination;");
  });
});

describe("a surface's data from its contract", () => {
  const fixture = JSON.parse(
    readFileSync(new URL("testdata/items.surface.json", import.meta.url), "utf8"),
  ) as SurfaceJson;
  /** Roux The Day's items surface with one component changed (or added under root). */
  const itemsWith = (changed: SurfaceComponent): SurfaceJson => {
    const has = fixture.components.some((c) => c.id === changed.id);
    const components = has
      ? fixture.components.map((c) => (c.id === changed.id ? changed : c))
      : fixture.components.map((c) =>
          c.id === "root" ? { ...c, children: [...(c.children as string[]), changed.id] } : c,
        );
    return { ...fixture, components: has ? components : [...components, changed] };
  };
  const problemsOf = (s: SurfaceJson): SurfaceRefusal["problems"] => {
    try {
      surfaceTypes(s, DRAWN);
    } catch (error) {
      if (error instanceof SurfaceRefusal) return error.problems;
      throw error;
    }
    return [];
  };
  const table = fixture.components.find((c) => c.id === "table") as SurfaceComponent;

  it("refuses a field the query's rows lack, naming the fields they have", () => {
    const columns = [...(table.columns as unknown[]), { header: "Nick", field: "nickname" }];
    expect(problemsOf(itemsWith({ ...table, columns }))).toEqual([
      {
        code: "missingField",
        component: "table",
        path: "/items/data/*/nickname",
        message:
          'items\'s data "items" holds the items query\'s answer, which has no "nickname" at /items/data/*: ' +
          "it has assigneeNames, at, day, id, status, title.",
      },
    ]);
  });

  it("refuses a prop bound to a field of another type, naming both", () => {
    const s: SurfaceJson = {
      id: "item",
      data: { item: { query: "item" } },
      components: [{ id: "t", component: "Heading", text: at("/item/done") }],
    };
    expect(problemsOf(s)).toEqual([
      {
        code: "wrongType",
        component: "t",
        prop: "text",
        path: "/item/done",
        message:
          "item's data \"item\" holds the item query's answer, which holds a yes-or-no at /item/done, but the " +
          "surface reads text there: bind a field of that type, or show it with a component that takes a yes-or-no.",
      },
    ]);
  });

  it("types a query's key from the contract: every field, bound or not", () => {
    const s: SurfaceJson = {
      id: "item",
      data: { item: { query: "item" } },
      components: [{ id: "t", component: "Heading", text: at("/item/title") }],
    };
    const out = surfaceTypes(s, DRAWN);
    expect(out).toContain("    title: string;\n");
    expect(out).toContain("    notes: string;\n");
    expect(out).toContain("    cost: Money | null;\n");
  });

  it("checks an args key's names against the query's args and a page's", () => {
    const sort = { id: "sort", component: "InputField", label: "Size", value: at("/itemsArgs/pageSize") };
    expect(problemsOf(itemsWith(sort))).toEqual([]);
    const nope = { id: "nope", component: "InputField", label: "Nope", value: at("/itemsArgs/nope") };
    expect(problemsOf(itemsWith(nope))).toEqual([
      {
        code: "missingField",
        component: "nope",
        prop: "value",
        path: "/itemsArgs/nope",
        message:
          'items\'s data "itemsArgs" holds the items query\'s args, which has no "nope" at /itemsArgs: it has ' +
          "assignee, from, status, to, when, and a page's pageIndex, pageSize, search, sortBy, sortDirection.",
      },
    ]);
  });

  it("checks a form's names against its command's input", () => {
    const nope = { id: "nope", component: "InputField", label: "Nope", value: at("/draft/nope") };
    expect(problemsOf(itemsWith(nope))).toEqual([
      {
        code: "missingField",
        component: "nope",
        prop: "value",
        path: "/draft/nope",
        message:
          'items\'s data "draft" holds the addItem command\'s input, which has no "nope" at /draft: it has ' +
          "assigneeIds, at, cost, day, done, estimate, finishedAt, title.",
      },
    ]);
  });

  it("checks a draft's names against the lookup's record", () => {
    const s: SurfaceJson = {
      id: "item",
      data: { item: { query: "item" }, edit: { draft: "item" } },
      components: [
        { id: "root", component: "Column", children: ["t", "x"] },
        { id: "t", component: "InputField", label: "Title", value: at("/edit/title") },
        { id: "x", component: "InputField", label: "X", value: at("/edit/nope") },
      ],
    };
    expect(problemsOf(s).map((problem) => problem.message)).toEqual([
      'item\'s data "edit" holds the item lookup\'s record, which has no "nope" at /edit: it has assigneeIds, ' +
        "assigneeNames, at, canDelete, canEdit, cost, createdBy, day, done, estimate, finishedAt, id, notes, people, " +
        "title, version.",
    ]);
  });

  /** A surface of one Heading reading `path`, with `data`. */
  const heading = (data: Record<string, unknown>, path: string): SurfaceJson =>
    ({ id: "one", data, components: [{ id: "t", component: "Heading", text: at(path) }] }) as SurfaceJson;
  const codes = (s: SurfaceJson) => problemsOf(s).map((problem) => problem.code);

  it("names money and a page's pagination when the surface reads them as text", () => {
    expect(problemsOf(heading({ item: { query: "item" } }, "/item/cost"))[0].message).toContain(
      "which holds money at /item/cost, but the surface reads text there",
    );
    expect(problemsOf(heading({ items: { query: "items" } }, "/items/pagination"))[0].message).toContain(
      "which holds a page's pagination at /items/pagination",
    );
  });

  it("lets text read a date", () => {
    expect(problemsOf(heading({ item: { query: "item" } }, "/item/day"))).toEqual([]);
  });

  it("checks a lookup's args by its own args alone", () => {
    expect(codes(heading({ item: { query: "item" }, itemArgs: { argsOf: "item" } }, "/itemArgs/id"))).toEqual([]);
    const [problem] = problemsOf(heading({ item: { query: "item" }, itemArgs: { argsOf: "item" } }, "/itemArgs/x"));
    expect(problem.message).toContain('has no "x" at /itemArgs: it has id.');
  });

  it("leaves to the data check what names no contract: only its problem is said", () => {
    expect(codes(heading({}, "/item/title"))).toEqual(["unnamedPath"]);
    expect(codes(heading({ item: { lookup: "item" } }, "/item/title"))).toEqual(["dataKind"]);
    expect(codes(heading({ rows: { query: "nope" }, args: { argsOf: "rows" } }, "/args/x"))).toEqual(["unknownQuery"]);
    expect(codes(heading({ state: { local: true }, args: { argsOf: "state" } }, "/args/x"))).toEqual([
      "argsOfNotQuery",
    ]);
    expect(codes(heading({ items: { query: "items" }, edit: { draft: "items" } }, "/edit/x"))).toEqual([
      "draftOfNotRecord",
    ]);
    expect(codes(heading({ state: { local: true }, edit: { draft: "state" } }, "/edit/x"))).toEqual([
      "draftOfNotQuery",
    ]);
    expect(problemsOf(heading({ edit: { draft: "nothere" } }, "/edit/x"))[0].message).toContain(
      'copies "nothere", which is not a {"query": ...} key of data: name the key of the lookup the draft edits.',
    );
    const noData = { id: "one", components: [{ id: "t", component: "Heading", text: at("/a") }] };
    expect(() =>
      surfaceTypesOf(
        noData as unknown as SurfaceJson,
        toA2ui(DRAWN, { catalogId: "test", version: "0" }).document as unknown as CatalogDocument,
        CONTRACTS,
      ),
    ).toThrow('one has no "data"');
  });

  it("lets a field of any value hold whatever the surface reads under it", () => {
    const log: ContractSchemas = {
      version: 1,
      queries: { log: { kind: "lookup", args: {}, answer: { type: "object", properties: { details: {} } } } },
      commands: {},
    };
    const s = heading({ log: { query: "log" } }, "/log/details/who");
    expect(() =>
      surfaceTypesOf(s, toA2ui(DRAWN, { catalogId: "test", version: "0" }).document as unknown as CatalogDocument, log),
    ).not.toThrow();
  });

  it("writes each key's source beside the data and events", () => {
    const out = surfaceTypes(fixture, DRAWN);
    expect(out).toContain(
      "export type ItemsSurface = {\n  data: ItemsSurfaceData;\n  events: ItemsSurfaceEvents;\n  sources: {\n" +
        '    counts: { query: "counts" };\n    itemsArgs: { argsOf: "items" };\n    items: { query: "items" };\n' +
        '    draft: { sends: "addItem" };\n  };\n};\n',
    );
  });

  it("types a route param as text, read only by a query's args, and writes its source", () => {
    const out = surfaceTypes(
      heading({ itemId: { param: "itemId" }, item: { query: "item", args: { id: "/itemId" } } }, "/item/title"),
      DRAWN,
    );
    expect(out).toContain("  itemId: string;\n");
    expect(out).toContain('    item: { query: "item" };\n    itemId: { param: "itemId" };\n');
  });

  it("types a route param an event's context alone reads as text", () => {
    const s: SurfaceJson = {
      id: "one",
      data: { itemId: { param: "itemId" } },
      components: [
        { id: "t", component: "Heading", text: "Item" },
        {
          id: "go",
          component: "Button",
          label: "Remove",
          action: { event: { name: "remove", context: { id: at("/itemId") } } },
        },
      ],
    };
    const out = surfaceTypes(s, DRAWN);
    expect(out).toContain("  itemId: string;\n");
    expect(out).toContain("remove: {\n    id: string;\n  };");
  });

  it("says a query takes no args when its contract takes none", () => {
    const s = heading({ counts: { query: "counts", args: { x: "/counts" } } }, "/counts/open");
    expect(problemsOf(s).map(({ message }) => message)).toContainEqual(
      expect.stringContaining('passes the arg "x", which the counts query does not take: it takes none.'),
    );
  });

  it("names every arg a query takes when it refuses one", () => {
    const s = heading({ items: { query: "items", args: { x: "/items" } } }, "/items/data");
    expect(problemsOf(s).map(({ message }) => message)).toContainEqual(
      expect.stringContaining("it takes assignee, from, status, to, when."),
    );
  });

  it("refuses an arg the query's contract does not take, naming those it does", () => {
    const s = heading(
      { itemId: { param: "itemId" }, item: { query: "item", args: { item: "/itemId" } } },
      "/item/title",
    );
    expect(problemsOf(s)).toEqual([
      {
        code: "unknownArg",
        message:
          'one\'s data "item" passes the arg "item", which the item query does not take: it takes id. Rename the ' +
          "arg, or add it to the query's args in its contract (then go tool roux generate).",
      },
    ]);
  });
});

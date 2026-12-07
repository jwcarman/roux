import { describe, expect, it } from "vitest";
import { boundPaths, checkData, type ContractSchemas } from "./surfaceData";
import type { SurfaceComponent, SurfaceJson } from "./surfaceTypes";
import keptSurface from "./testdata/kept.surface.json";

const at = (path: string) => ({ "@path": path });
const page = { type: "object", properties: { data: { type: "array" }, pagination: { type: "object" } } };
const CONTRACTS: ContractSchemas = {
  version: 1,
  queries: {
    customers: { kind: "query", args: { type: "object", properties: { search: { type: "string" } } }, answer: page },
    customer: { kind: "lookup", args: { type: "object", properties: {} }, answer: { type: "object" } },
  },
  commands: { addCustomer: { input: { type: "object", properties: { name: { type: "string" } } } } },
};
const count: SurfaceComponent = { id: "count", component: "Text", text: at("/customersNote") };
const table: SurfaceComponent = { id: "table", component: "DataTable", rows: at("/customers") };
const surface = (data: unknown, ...components: SurfaceComponent[]): SurfaceJson =>
  ({ id: "customers", data, components }) as SurfaceJson;
const messages = (s: SurfaceJson) => checkData(s, CONTRACTS).map((problem) => problem.message);

describe("a surface's data", () => {
  it("takes a page-kept key from a surface's JSON file, where TypeScript reads its true as a boolean", () => {
    const kept: SurfaceJson = keptSurface;
    expect(kept.data.duplicate).toEqual({ local: true });
  });

  it("is required", () => {
    expect(checkData({ id: "customers", components: [table] } as unknown as SurfaceJson, CONTRACTS)).toEqual([
      {
        code: "noData",
        message:
          'customers has no "data": name what fills each top-level path its components bind, e.g. ' +
          '"data": {"customers": {"query": "customers"}}.',
      },
    ]);
  });

  it("names every path a component binds, and each unnamed one is refused with its component, prop and path", () => {
    const problems = checkData(surface({ customers: { query: "customers" } }, table, count), CONTRACTS);
    expect(problems).toEqual([
      {
        code: "unnamedPath",
        component: "count",
        prop: "text",
        path: "/customersNote",
        message:
          'customers\'s count binds /customersNote, which data does not name: add it to "data" ' +
          '({"query": ...}, {"argsOf": ...} or {"sends": ...}), or bind a path it names.',
      },
    ]);
  });

  it("reports every unnamed path at once, but each top-level key once", () => {
    const other: SurfaceComponent = { id: "other", component: "Text", text: at("/customersNote/more") };
    const lost: SurfaceComponent = { id: "lost", component: "Text", text: at("/lost") };
    expect(checkData(surface({}, count, other, lost), CONTRACTS).map((problem) => problem.path)).toEqual([
      "/customersNote",
      "/lost",
    ]);
  });

  it("reads paths in a formatString's text, an event's context and a rule's if", () => {
    const note: SurfaceComponent = {
      id: "note",
      component: "Text",
      text: { "@call": "formatString", args: { value: "${/total/count} customers" } },
    };
    const go: SurfaceComponent = {
      id: "go",
      component: "Button",
      action: { event: { name: "save", context: { name: at("/draft/name") } } },
    };
    const empty: SurfaceComponent = {
      id: "empty",
      component: "DataTable",
      emptyText: [{ if: at("/flags/searching"), then: "None match" }, { then: "None" }],
    };
    expect(boundPaths([note, go, empty])).toEqual([
      { component: "note", prop: "text", path: "/total/count" },
      { component: "go", prop: "action", path: "/draft/name" },
      { component: "empty", prop: "emptyText", path: "/flags/searching" },
    ]);
  });

  it("reads a template's list, but not the relative paths its child reads from each record", () => {
    const list: SurfaceComponent = {
      id: "list",
      component: "Column",
      children: { componentId: "row", path: "/people" },
    };
    const row: SurfaceComponent = { id: "row", component: "Text", text: at("name") };
    const other: SurfaceComponent = { id: "other", component: "Column", children: { componentId: "row", path: 5 } };
    const odd: SurfaceComponent = { id: "odd", component: "Column", children: { componentId: 5, path: "/odd" } };
    expect(boundPaths([list, row, other, odd])).toEqual([{ component: "list", prop: "children", path: "/people" }]);
  });

  it("reads no path in text outside a formatString, nor in a call that is not one", () => {
    const plain: SurfaceComponent = { id: "plain", component: "Text", text: "${/total} customers" };
    const other: SurfaceComponent = {
      id: "other",
      component: "Text",
      text: { "@call": "upper", args: { value: "${/total}" } },
    };
    expect(boundPaths([plain, other])).toEqual([]);
  });

  it("refuses binding the root, which names no key", () => {
    const root: SurfaceComponent = { id: "root", component: "Text", text: at("/") };
    expect(checkData(surface({}, root), CONTRACTS).map((problem) => problem.path)).toEqual(["/"]);
  });

  it("refuses a source that is not one of the six, naming them", () => {
    expect(messages(surface({ customers: { lookup: "customer" } }, table))).toEqual([
      'customers\'s data "customers" is not a source: write one of {"query": "<name>"}, {"argsOf": "<key>"}, ' +
        '{"sends": "<command>"}, {"draft": "<key>"}, {"local": true} or {"url": "<name>"}.',
    ]);
    expect(messages(surface({ customers: { query: "customers", local: true } }, table))).toHaveLength(1);
    expect(messages(surface({ customers: { local: "yes" } }, table))).toHaveLength(1);
    expect(messages(surface({ customers: "customers" }, table))).toHaveLength(1);
    expect(messages(surface({ customers: null }, table))).toHaveLength(1);
    for (const kind of ["query", "argsOf", "sends", "draft", "url"]) {
      for (const value of ["", 5, true]) {
        expect(checkData(surface({ customers: { [kind]: value } }, table), CONTRACTS)).toEqual([
          expect.objectContaining({ code: "dataKind" }),
        ]);
      }
    }
  });

  it("refuses a query or a command no contract declares", () => {
    expect(messages(surface({ customers: { query: "clients" } }, table))).toEqual([
      'customers\'s data "customers" reads the query "clients", which no contract declares: ' +
        "name one a feature's contract file declares (customer, customers), then run go tool roux generate.",
    ]);
    expect(
      checkData(surface({ customers: { query: "customers" }, draft: { sends: "addClient" } }, table), CONTRACTS).map(
        (problem) => problem.code,
      ),
    ).toEqual(["unknownCommand"]);
    expect(messages(surface({ customers: { query: "customers" }, draft: { sends: "addClient" } }, table))).toEqual([
      'customers\'s data "draft" is sent by the command "addClient", which no contract declares: ' +
        "name one a feature's contract file declares (addCustomer), then run go tool roux generate.",
    ]);
  });

  it("refuses argsOf and draft naming a key that is not a query, and a draft of a page", () => {
    expect(messages(surface({ customers: { query: "customers" }, customersArgs: { argsOf: "rows" } }, table))).toEqual([
      'customers\'s data "customersArgs" is the args of "rows", which is not a {"query": ...} key of data: ' +
        "name the key of the query these args are for.",
    ]);
    expect(messages(surface({ customers: { query: "customers" }, draft: { draft: "customers" } }, table))).toEqual([
      'customers\'s data "draft" copies "customers", which is not a lookup\'s record: ' +
        'a draft copies a {"query": ...} key whose query is a lookup.',
    ]);
    expect(messages(surface({ customer: { query: "customer" }, draft: { draft: "customer" } }))).toEqual([]);
    expect(messages(surface({ customer: { local: true }, draft: { draft: "customer" } }))).toHaveLength(1);
  });

  it("allows a key nothing binds, and every kind of source", () => {
    expect(
      messages(
        surface(
          {
            customers: { query: "customers" },
            customersArgs: { argsOf: "customers" },
            draft: { sends: "addCustomer" },
            tab: { local: true },
            week: { url: "week" },
          },
          table,
        ),
      ),
    ).toEqual([]);
  });
});

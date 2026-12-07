import type { CatalogDocument } from "@jwcarman/a2ui-surface-schema";
import { describe, expect, it } from "vitest";
import { rouxCatalog } from "./primitives";
import { DRAWN } from "./testdata/drawnComponents";
import { toA2ui } from "./translate";
import type { DataSource } from "./surfaceData";
import { mergeRequirements, requiresOf, typesOf, type Requirement } from "./surfaceRequires";
import type { SurfaceComponent, SurfaceJson } from "./surfaceTypes";

const CATALOG = rouxCatalog.document as unknown as CatalogDocument;
const at = (path: string) => ({ "@path": path });
const surfaceOf = (data: Record<string, DataSource>, ...components: SurfaceComponent[]): SurfaceJson => ({
  id: "customers",
  data,
  components: [{ id: "root", component: "Column", children: components.map(({ id }) => id) }, ...components],
});
const field = (id: string, path: string): SurfaceComponent => ({
  id,
  component: "TextField",
  label: id,
  value: at(path),
});
/** A customers table bound to `/customers`, its paging under `/customersArgs`. */
const table = (props: Record<string, unknown>): SurfaceComponent => ({
  id: "table",
  component: "DataTable",
  rows: at("/customers"),
  pageIndex: at("/customersArgs/pageIndex"),
  sortBy: at("/customersArgs/sortBy"),
  sortDirection: at("/customersArgs/sortDirection"),
  ...props,
});
const send = (id: string, name: string, context: Record<string, unknown>): SurfaceComponent => ({
  id,
  component: "Button",
  label: id,
  action: { event: { name, context } },
});

describe("what a surface requires of the contracts", () => {
  it("a list page requires its query's rows (its pagination is roux's), its args, and its add form's command", () => {
    const total: SurfaceComponent = {
      id: "total",
      component: "Text",
      text: { "@call": "formatString", args: { value: "${/customers/pagination/totalElementCount} customers" } },
    };
    const surface = surfaceOf(
      { customers: { query: "customers" }, customersArgs: { argsOf: "customers" }, draft: { sends: "addCustomer" } },
      field("search", "/customersArgs/search"),
      field("status", "/customersArgs/status"),
      field("size", "/customersArgs/pageSize"),
      table({
        columns: [
          { header: "Name", field: "name" },
          { header: "Email", field: "email" },
        ],
      }),
      total,
      field("draftName", "/draft/name"),
      field("draftPhone", "/draft/phone"),
      field("draftNote", "/draft/note"),
      send("add", "addCustomer", { name: at("/draft/name"), phone: at("/draft/phone") }),
    );
    expect(requiresOf(surface, CATALOG)).toEqual({
      problems: [],
      requires: [
        {
          kind: "query",
          name: "customers",
          files: [],
          fields: [
            { path: "data/*/email", types: ["text"] },
            { path: "data/*/name", types: ["text"] },
          ],
        },
        {
          kind: "args",
          name: "customers",
          files: [],
          fields: [
            { path: "search", types: ["text"] },
            { path: "status", types: ["text"] },
          ],
        },
        {
          kind: "command",
          name: "addCustomer",
          files: [],
          fields: [
            { path: "name", types: ["text"] },
            { path: "note", types: ["text"] },
            { path: "phone", types: ["text"] },
          ],
        },
      ],
    });
  });

  it("a record page requires a lookup with its draft's fields, and the command its save event names", () => {
    const surface = surfaceOf(
      { customer: { query: "customer" }, edit: { draft: "customer" } },
      { id: "title", component: "Text", text: at("/customer/name") },
      field("editPhone", "/edit/phone"),
      send("save", "editCustomer", { phone: at("/edit/phone"), version: at("/customer/version") }),
    );
    expect(requiresOf(surface, CATALOG).requires).toEqual([
      {
        kind: "lookup",
        name: "customer",
        files: [],
        fields: [
          { path: "name", types: ["text"] },
          { path: "phone", types: ["text"] },
          { path: "version", types: ["number"] },
        ],
      },
      {
        kind: "command",
        name: "editCustomer",
        files: [],
        fields: [
          { path: "phone", types: ["text"] },
          { path: "version", types: ["number"] },
        ],
      },
    ]);
  });

  it("an event whose context reads a form's key sends that form's command, whatever the event is called", () => {
    const surface = surfaceOf(
      { onMyWayDraft: { sends: "onMyWay" } },
      { id: "minutes", component: "NumberInput", label: "Minutes", value: at("/onMyWayDraft/minutes") },
      send("go", "sayOnMyWay", { minutes: at("/onMyWayDraft/minutes") }),
    );
    expect(requiresOf(surface, CATALOG).requires).toEqual([
      { kind: "command", name: "onMyWay", files: [], fields: [{ path: "minutes", types: ["number"] }] },
    ]);
  });

  it("a row action's context reads the row's field, as the rows hold it", () => {
    const surface = surfaceOf(
      { customers: { query: "customers" }, customersArgs: { argsOf: "customers" } },
      table({
        columns: [{ header: "Visits", field: "visits", format: "number" }],
        actions: [{ label: "Archive", event: "archiveCustomer", context: { visits: "visits", customerId: "id" } }],
      }),
    );
    expect(requiresOf(surface, CATALOG).requires.find(({ kind }) => kind === "command")).toEqual({
      kind: "command",
      name: "archiveCustomer",
      files: [],
      fields: [
        { path: "customerId", types: ["text"] },
        { path: "visits", types: ["number"] },
      ],
    });
  });

  it("marks a field optional when the surface shows it only when it is there", () => {
    const surface = surfaceOf(
      { choices: { query: "propertyChoices" }, draft: { sends: "createEstimate" } },
      {
        id: "pick",
        component: "Select",
        label: "Property",
        value: at("/draft/propertyId"),
        options: at("/choices/properties"),
      },
      send("create", "createEstimate", { propertyId: at("/draft/propertyId") }),
    );
    expect(requiresOf(surface, CATALOG).requires[0]).toEqual({
      kind: "lookup",
      name: "propertyChoices",
      files: [],
      fields: [
        { path: "properties/*/description", types: ["text"], optional: true },
        { path: "properties/*/inactive", types: ["boolean"], optional: true },
        { path: "properties/*/label", types: ["text"] },
        { path: "properties/*/value", types: ["text"] },
      ],
    });
  });

  it("a template's children read the fields of the list's items", () => {
    const surface: SurfaceJson = {
      id: "customers",
      data: { customers: { query: "customers" } },
      components: [
        { id: "root", component: "Column", children: { componentId: "name", path: "/customers/data" } },
        { id: "name", component: "Text", text: at("name") },
      ],
    };
    const drawn = toA2ui(DRAWN, { catalogId: "test", version: "0" }).document as unknown as CatalogDocument;
    expect(requiresOf(surface, drawn).requires).toEqual([
      { kind: "query", name: "customers", files: [], fields: [{ path: "data/*/name", types: ["text"] }] },
    ]);
  });

  it("a total alone makes its key a page, and requires nothing of it but roux's pagination", () => {
    const total: SurfaceComponent = {
      id: "total",
      component: "Stat",
      label: "Customers",
      value: at("/customers/pagination/totalElementCount"),
    };
    expect(requiresOf(surfaceOf({ customers: { query: "customers" } }, total), CATALOG).requires).toEqual([
      { kind: "query", name: "customers", files: [], fields: [] },
    ]);
  });

  it("a table's sortable columns require each of their sorts of the query", () => {
    const surface = surfaceOf(
      { customers: { query: "customers" }, customersArgs: { argsOf: "customers" } },
      table({
        columns: [
          { header: "Status", field: "status", sort: "STATUS" },
          { header: "Name", field: "name", sort: "NAME" },
          { header: "Again", field: "name", sort: "NAME" },
          { header: "Phone", field: "phone" },
        ],
      }),
      { id: "cards", component: "CardList", rows: at("/customers"), title: "name", lines: [] },
    );
    expect(requiresOf(surface, CATALOG).requires[0]).toEqual({
      kind: "query",
      name: "customers",
      files: [],
      fields: [
        { path: "data/*/name", types: ["text"] },
        { path: "data/*/phone", types: ["text"] },
        { path: "data/*/status", types: ["text"] },
      ],
      sorts: ["NAME", "STATUS"],
    });
  });

  it("a search box requires the query to search: search is one of its args", () => {
    const surface = surfaceOf(
      { customers: { query: "customers" }, customersArgs: { argsOf: "customers" } },
      field("search", "/customersArgs/search"),
      table({ columns: [{ header: "Name", field: "name" }] }),
    );
    expect(requiresOf(surface, CATALOG).requires.find(({ kind }) => kind === "args")).toEqual({
      kind: "args",
      name: "customers",
      files: [],
      fields: [{ path: "search", types: ["text"] }],
    });
  });

  it("a table's paging alone requires no args: they are roux's", () => {
    const surface = surfaceOf(
      { customers: { query: "customers" }, customersArgs: { argsOf: "customers" } },
      table({ columns: [{ key: "name", header: "Name" }] }),
    );
    expect(requiresOf(surface, CATALOG).requires.map(({ kind }) => kind)).toEqual(["query"]);
  });

  it("page state, and a key no component reads, require nothing", () => {
    const surface = surfaceOf(
      { tab: { url: "tab" }, note: { local: true }, unread: { query: "unread" } },
      field("t", "/tab"),
      field("n", "/note"),
    );
    expect(requiresOf(surface, CATALOG)).toEqual({ problems: [], requires: [] });
  });

  it("a query read as a page and copied by a draft is read two ways", () => {
    const surface = surfaceOf(
      { customers: { query: "customers" }, customersArgs: { argsOf: "customers" }, edit: { draft: "customers" } },
      table({ columns: [{ header: "Name", field: "name" }] }),
      field("editName", "/edit/name"),
    );
    expect(requiresOf(surface, CATALOG)).toEqual({
      problems: [
        {
          code: "readTwoWays",
          message:
            'customers reads the customers query as a page (under "customers") and as one record (the draft "edit" ' +
            "copies it): read it one way, or name another query.",
        },
      ],
      requires: [],
    });
  });

  it("a surface with its own problem requires nothing, and a query no contract declares is not its problem", () => {
    const surface = surfaceOf(
      { customers: { query: "nobodyDeclaresThis" }, edit: { draft: "customers" }, form: { sends: "norThis" } },
      { id: "title", component: "Text", text: at("/customers/name"), bogus: 1 },
      field("f", "/form/name"),
    );
    const { problems, requires } = requiresOf(surface, CATALOG);
    expect(problems.map(({ code }) => code)).toEqual(["undeclaredProp"]);
    expect(requires).toEqual([]);
  });

  it("a draft of a key that is not a query is the surface's problem, and requires nothing", () => {
    const copying = (data: Record<string, DataSource>) =>
      requiresOf(surfaceOf(data, field("name", "/edit/name")), CATALOG);
    expect(copying({ filters: { local: true }, edit: { draft: "filters" } })).toMatchObject({
      problems: [{ code: "draftOfNotQuery" }],
      requires: [],
    });
    expect(copying({ edit: { draft: "nothere" } })).toMatchObject({ problems: [{ code: "draftOfNotQuery" }] });
  });

  it("refuses a surface id that is not letters and digits", () => {
    expect(requiresOf({ ...surfaceOf({}), id: "no-dashes" }, CATALOG).problems.map(({ code }) => code)).toEqual([
      "surfaceId",
    ]);
  });

  it("names money and dates as such, and a context's literal value as what it holds", () => {
    const surface = surfaceOf(
      { draft: { sends: "recordPayment" } },
      { id: "amount", component: "MoneyInput", label: "Amount", value: at("/draft/amount") },
      { id: "paidOn", component: "DateTimeInput", label: "Paid", value: at("/draft/paidOn") },
      send("pay", "recordPayment", { amount: at("/draft/amount"), paidOn: at("/draft/paidOn"), method: "cash" }),
    );
    expect(requiresOf(surface, CATALOG).requires).toEqual([
      {
        kind: "command",
        name: "recordPayment",
        files: [],
        fields: [
          { path: "amount", types: ["money"] },
          { path: "method", types: ["text"] },
          { path: "paidOn", types: ["date"] },
        ],
      },
    ]);
  });

  it("lists every arg of a query read as one record, the page's names included", () => {
    const surface = surfaceOf(
      { report: { query: "report" }, reportArgs: { argsOf: "report" } },
      { id: "title", component: "Text", text: at("/report/title") },
      field("size", "/reportArgs/pageSize"),
    );
    expect(requiresOf(surface, CATALOG).requires.find(({ kind }) => kind === "args")).toEqual({
      kind: "args",
      name: "report",
      files: [],
      fields: [{ path: "pageSize", types: ["text"] }],
    });
  });

  it("a query's declared args are its args' requirement, a route param's as text", () => {
    const surface = surfaceOf(
      {
        customerId: { param: "customerId" },
        customer: { query: "customer", args: { id: "/customerId" } },
        matches: {
          query: "matches",
          args: { phone: "/draft/phone", zip: "/draft/zip/code", area: "/draft/phone/area" },
        },
        draft: { local: true },
      },
      { id: "title", component: "Text", text: at("/customer/name") },
      { id: "match", component: "Text", text: at("/matches/name") },
      field("phone", "/draft/phone"),
    );
    const { requires } = requiresOf(surface, CATALOG);
    expect(requires.filter(({ kind }) => kind === "args")).toEqual([
      { kind: "args", name: "customer", files: [], fields: [{ path: "id", types: ["text"] }] },
      {
        kind: "args",
        name: "matches",
        files: [],
        fields: [
          { path: "area", types: [] },
          { path: "phone", types: ["text"] },
          { path: "zip", types: [] },
        ],
      },
    ]);
    expect(requires.find(({ name }) => name === "customer")).not.toHaveProperty("untakenParams");
    expect(requires.find(({ kind, name }) => kind === "lookup" && name === "matches")).toMatchObject({
      untakenParams: ["customerId"],
    });
  });

  it("names the route params a query on a page with them takes nothing from", () => {
    const surface = surfaceOf(
      {
        clientId: { param: "clientId" },
        client: { query: "client", args: { id: "/clientId" } },
        customers: { query: "customers" },
        customersArgs: { argsOf: "customers" },
      },
      { id: "title", component: "Text", text: at("/client/name") },
      table({ columns: [{ header: "Name", field: "name" }] }),
    );
    expect(requiresOf(surface, CATALOG).requires.find(({ kind }) => kind === "query")).toMatchObject({
      name: "customers",
      untakenParams: ["clientId"],
    });
  });
});

describe("requirements merged", () => {
  const required = (kind: Requirement["kind"], name: string, file: string, fields: Requirement["fields"]) => ({
    kind,
    name,
    files: [file],
    fields,
  });

  it("joins one name's files and fields, a field optional only where every reading is, in kind then name order", () => {
    expect(
      mergeRequirements([
        required("command", "addCustomer", "b", []),
        required("query", "jobs", "b", [{ path: "a", types: ["text"], optional: true }]),
        required("lookup", "customer", "a", []),
        required("query", "customers", "b", [
          { path: "city", types: ["text"] },
          { path: "email", types: ["text"], optional: true },
          { path: "phone", types: ["text"], optional: true },
        ]),
        required("query", "customers", "a", [
          { path: "city", types: ["text"], optional: true },
          { path: "email", types: ["text"] },
          { path: "phone", types: ["number"], optional: true },
        ]),
      ]),
    ).toEqual(
      [
        required("query", "customers", "a", [
          { path: "city", types: ["text"] },
          { path: "email", types: ["text"] },
          { path: "phone", types: ["text", "number"], optional: true },
        ]),
        required("query", "jobs", "b", [{ path: "a", types: ["text"], optional: true }]),
        required("lookup", "customer", "a", []),
        required("command", "addCustomer", "b", []),
      ].map((requirement, index) => (index === 0 ? { ...requirement, files: ["a", "b"] } : requirement)),
    );
  });

  it("joins one query's sorts from every surface, each once, in order", () => {
    expect(
      mergeRequirements([
        { ...required("query", "jobs", "b", []), sorts: ["TITLE", "DUE"] },
        required("query", "jobs", "c", []),
        { ...required("query", "jobs", "a", []), sorts: ["DUE", "CREW"] },
      ]),
    ).toEqual([{ kind: "query", name: "jobs", files: ["a", "b", "c"], fields: [], sorts: ["CREW", "DUE", "TITLE"] }]);
    expect(mergeRequirements([required("query", "jobs", "a", [])])[0]).not.toHaveProperty("sorts");
  });

  it("joins the params a query takes nothing from on every surface, each once, in order", () => {
    expect(
      mergeRequirements([
        { ...required("query", "dogs", "b", []), untakenParams: ["ownerId"] },
        required("query", "dogs", "c", []),
        { ...required("query", "dogs", "a", []), untakenParams: ["clientId", "ownerId"] },
      ])[0].untakenParams,
    ).toEqual(["clientId", "ownerId"]);
    expect(mergeRequirements([required("query", "dogs", "a", [])])[0]).not.toHaveProperty("untakenParams");
  });

  it("reads money a table shows as money, not as its fields", () => {
    const surface = surfaceOf(
      { customers: { query: "customers" }, customersArgs: { argsOf: "customers" } },
      table({ columns: [{ header: "Owed", field: "owed", format: "money" }] }),
    );
    expect(requiresOf(surface, CATALOG).requires[0].fields).toEqual([{ path: "data/*/owed", types: ["money"] }]);
  });

  it("names each kind a value holds", () => {
    expect(
      [
        { type: "string" },
        { type: "integer" },
        { type: "number" },
        { type: "boolean" },
        { type: "array" },
        { type: "object" },
        { type: ["string", "null"] },
        { title: "IsoDate", type: "string" },
        { type: "object", properties: { currency: {}, minorUnits: {} } },
        { anyOf: [{ type: "null" }, { type: "integer" }] },
        { allOf: [{ type: "string" }, { type: "string" }] },
        { const: true },
        { enum: ["open", "done"] },
        {},
      ].map(typesOf),
    ).toEqual([
      ["text"],
      ["number"],
      ["number"],
      ["boolean"],
      ["list"],
      ["object"],
      ["text"],
      ["date"],
      ["money"],
      ["number"],
      ["text"],
      ["boolean"],
      ["text"],
      [],
    ]);
  });
});

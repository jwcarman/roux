import { describe, expect, it } from "vitest";
import { runSurfaceTypes, type SurfaceTypesIo } from "./surfaceTypesCli";

const JSON_FILE = "src/items/items.surface.json";
const GEN_FILE = "src/items/items.surface.gen.ts";
const CONTRACTS_FILE = "src/contract.gen.json";
const NO_CONTRACTS = JSON.stringify({ version: 1, queries: {}, commands: {} });
const SURFACE = JSON.stringify({
  id: "items",
  data: { n: { local: true } },
  components: [
    { id: "root", component: "Column", children: ["n"] },
    { id: "n", component: "Stat", label: "N", value: { "@path": "/n" } },
  ],
});

/** The bin's files: an app's contracts (none, unless `files` names them) and `files`. */
function setup(given: Record<string, string | undefined>) {
  const files: Record<string, string | undefined> = { [CONTRACTS_FILE]: NO_CONTRACTS, ...given };
  const written: Record<string, string> = {};
  const out: string[] = [];
  const err: string[] = [];
  const io: SurfaceTypesIo = {
    read: (path) => files[path],
    list: (dir) => Object.keys(files).filter((path) => path.startsWith(`${dir}/`)),
    write: (path, text) => {
      written[path] = text;
    },
    log: (line) => out.push(line),
    error: (line) => err.push(line),
  };
  return { io, written, out, err };
}

function generated(): string {
  const run = setup({ [JSON_FILE]: SURFACE });
  runSurfaceTypes([JSON_FILE], run.io);
  return run.written[GEN_FILE];
}

describe("roux-surface-types", () => {
  it("reportsATemplateWhoseChildIsMissing", () => {
    const template = {
      id: "items",
      data: { people: { local: true } },
      components: [{ id: "root", component: "Column", children: { componentId: "row", path: "/people" } }],
    };
    const run = setup({ [JSON_FILE]: JSON.stringify(template) });
    expect(runSurfaceTypes([JSON_FILE], run.io)).toBe(1);
    expect(run.err).toEqual([
      `${JSON_FILE}: items is not a surface roux can type:\nmissingChild: root lists the child "row", which the surface doesn't define.`,
    ]);
    expect(run.written).toEqual({});
  });

  it("refusesAPropTheCatalogRefusesAsThePageWould", () => {
    const surface = {
      id: "items",
      data: { q: { local: true } },
      components: [
        { id: "root", component: "Column", children: ["search"] },
        { id: "search", component: "TextField", label: "Search", type: "search", value: { "@path": "/q" } },
      ],
    };
    const run = setup({ [JSON_FILE]: JSON.stringify(surface) });
    expect(runSurfaceTypes([JSON_FILE], run.io)).toBe(1);
    expect(run.err).toEqual([
      `${JSON_FILE}: items is not a surface roux can type:\n` +
        `search (TextField) is not what the catalog allows: type: Invalid enum value. ` +
        `Expected 'text' | 'email' | 'password' | 'multiline' | 'tel' | 'url', received 'search'`,
    ]);
    expect(run.written).toEqual({});
  });

  it("takesAPasswordAndAUrlField", () => {
    const field = (id: string, type: string) => ({
      id,
      component: "TextField",
      label: id,
      type,
      value: { "@path": `/${id}` },
    });
    const surface = {
      id: "items",
      data: { q: { local: true }, site: { local: true } },
      components: [
        { id: "root", component: "Column", children: ["q", "site"] },
        field("q", "password"),
        field("site", "url"),
      ],
    };
    const run = setup({ [JSON_FILE]: JSON.stringify(surface) });
    expect(runSurfaceTypes([JSON_FILE], run.io)).toBe(0);
    expect(run.err).toEqual([]);
  });

  it("namesEachRefusedPropByItsPath", () => {
    const table = {
      id: "list",
      component: "DataTable",
      rows: { "@path": "/rows" },
      pageIndex: { "@path": "/args/pageIndex" },
      sortBy: { "@path": "/args/sortBy" },
      sortDirection: { "@path": "/args/sortDirection" },
      emptyText: 5,
      columns: [{ header: "Count", field: "count", format: "tally" }],
    };
    const run = setup({
      [JSON_FILE]: JSON.stringify({
        id: "items",
        data: { rows: { local: true }, args: { local: true } },
        components: [table],
      }),
    });
    expect(runSurfaceTypes([JSON_FILE], run.io)).toBe(1);
    expect(run.err[0]).toContain(
      "list (DataTable) is not what the catalog allows: columns.0.format: Invalid enum value.",
    );
    expect(run.err[0]).toContain(
      '\nlist (DataTable) is not what the catalog allows: emptyText: the value itself, or a list of {"if", "then"} rules whose last is {"then"} alone',
    );
  });

  it("writesTheGeneratedFileBesideTheSurface", () => {
    const run = setup({ [JSON_FILE]: SURFACE });
    expect(runSurfaceTypes([JSON_FILE], run.io)).toBe(0);
    expect(run.written[GEN_FILE]).toContain("export interface ItemsSurfaceData {\n  n: string | number;\n}");
    expect(run.out).toEqual([`wrote ${GEN_FILE}`]);
    expect(run.err).toEqual([]);
  });

  it("checkPassesOnAFreshFile", () => {
    const run = setup({ [JSON_FILE]: SURFACE, [GEN_FILE]: generated() });
    expect(runSurfaceTypes(["--check", JSON_FILE], run.io)).toBe(0);
    expect(run.written).toEqual({});
    expect(run.err).toEqual([]);
  });

  it("checkFailsOnAStaleFile", () => {
    for (const gen of [{ [GEN_FILE]: "// old\n" }, {}]) {
      const run = setup({ [JSON_FILE]: SURFACE, ...gen });
      expect(runSurfaceTypes(["--check", JSON_FILE], run.io)).toBe(1);
      expect(run.err).toEqual([`${GEN_FILE} is stale; run roux-surface-types ${JSON_FILE}`]);
      expect(run.written).toEqual({});
    }
  });

  it("checkNamesEveryStaleFile", () => {
    const other = "src/x/x.surface.json";
    const run = setup({ [JSON_FILE]: SURFACE, [other]: SURFACE.replace("items", "x") });
    expect(runSurfaceTypes([JSON_FILE, "--check", other], run.io)).toBe(1);
    expect(run.err).toEqual([
      `${GEN_FILE} is stale; run roux-surface-types ${JSON_FILE}`,
      "src/x/x.surface.gen.ts is stale; run roux-surface-types src/x/x.surface.json",
    ]);
  });

  it("aSurfaceThatCannotBeTypedFailsNamingTheFile", () => {
    const bad = JSON.stringify({ id: "items", data: {}, components: [{ id: "g", component: "Grid" }] });
    const run = setup({ [JSON_FILE]: bad });
    expect(runSurfaceTypes([JSON_FILE], run.io)).toBe(1);
    expect(run.err).toEqual([
      `${JSON_FILE}: items is not a surface roux can type:\nunknownComponent: g is a "Grid", which the catalog doesn't define.`,
    ]);
    expect(run.written).toEqual({});
  });

  it("aFileThatIsNotJsonFailsNamingTheFile", () => {
    const run = setup({ [JSON_FILE]: "{" });
    expect(runSurfaceTypes([JSON_FILE], run.io)).toBe(1);
    expect(run.err[0]).toMatch(/^src\/items\/items\.surface\.json: /);
  });

  it("anAppWithoutItsContractsFileSaysToGenerateIt", () => {
    const run = setup({ [JSON_FILE]: SURFACE, [CONTRACTS_FILE]: undefined });
    expect(runSurfaceTypes([JSON_FILE], run.io)).toBe(1);
    expect(run.err).toEqual([
      "src/contract.gen.json is missing: run go tool roux generate (make generate), which writes it from the contracts.",
    ]);
  });

  it("aMissingFileFailsNamingIt", () => {
    const run = setup({});
    expect(runSurfaceTypes([JSON_FILE], run.io)).toBe(1);
    expect(run.err).toEqual([`${JSON_FILE}: file not found.`]);
  });

  it("aFileNotNamedSurfaceJsonFails", () => {
    const run = setup({ "a.json": SURFACE });
    expect(runSurfaceTypes(["a.json"], run.io)).toBe(1);
    expect(run.err).toEqual(["a.json: not a surface file; name it <id>.surface.json."]);
  });

  it("withNoFilesTypesEverySurfaceUnderSrcAtAnyDepth", () => {
    const deep = "src/jobs/today/board.surface.json";
    const run = setup({ [JSON_FILE]: SURFACE, [deep]: SURFACE.replace('"items"', '"board"'), "src/main.tsx": "" });
    expect(runSurfaceTypes([], run.io)).toBe(0);
    expect(Object.keys(run.written).sort()).toEqual([GEN_FILE, "src/jobs/today/board.surface.gen.ts"]);
  });

  it("withNoFilesChecksEverySurfaceUnderSrc", () => {
    const run = setup({ [JSON_FILE]: SURFACE });
    expect(runSurfaceTypes(["--check"], run.io)).toBe(1);
    expect(run.err).toEqual([`${GEN_FILE} is stale; run roux-surface-types ${JSON_FILE}`]);
  });

  it("withNoFilesGoesThroughTheSurfacesInNameOrder", () => {
    const run = setup({ "src/zones.surface.json": SURFACE, "src/alerts.surface.json": SURFACE });
    expect(runSurfaceTypes(["--check"], run.io)).toBe(1);
    expect(run.err).toEqual([
      "src/alerts.surface.gen.ts is stale; run roux-surface-types src/alerts.surface.json",
      "src/zones.surface.gen.ts is stale; run roux-surface-types src/zones.surface.json",
    ]);
  });

  it("anAppWithNoSurfacesYetSaysSoAndPasses", () => {
    for (const args of [[], ["--check"]]) {
      const run = setup({ "src/main.tsx": "" });
      expect(runSurfaceTypes(args, run.io)).toBe(0);
      expect(run.out).toEqual(["no surfaces under src/ yet: nothing to type"]);
      expect(run.err).toEqual([]);
    }
  });

  it("aPatternTheShellLeftUnexpandedSaysToDropIt", () => {
    const run = setup({});
    expect(runSurfaceTypes(["--check", "src/**/*.surface.json"], run.io)).toBe(1);
    expect(run.err).toEqual([
      "src/**/*.surface.json: matched no file. Drop the pattern: with no files, roux-surface-types finds every " +
        "surface under src/ itself (roux-surface-types --check).",
    ]);
  });

  describe("--json", () => {
    const OTHER = "src/x/x.surface.json";
    const LOST = JSON.stringify({
      id: "x",
      data: {},
      components: [{ id: "note", component: "Text", text: { "@path": "/note" } }],
    });
    const report = (out: string[]) => JSON.parse(out.join("\n")) as unknown;

    it("reportsEveryProblemOfEverySurfaceAsData", () => {
      const run = setup({ [JSON_FILE]: SURFACE, [OTHER]: LOST });
      expect(runSurfaceTypes(["--json"], run.io)).toBe(1);
      expect(report(run.out)).toEqual({
        version: 1,
        findings: [
          {
            file: OTHER,
            code: "unnamedPath",
            component: "note",
            prop: "text",
            path: "/note",
            message:
              'x\'s note binds /note, which data does not name: add it to "data" ' +
              '({"query": ...}, {"argsOf": ...} or {"sends": ...}), or bind a path it names.',
          },
        ],
      });
      expect(run.err).toEqual([]);
      expect(run.written).toEqual({});
    });

    it("aSurfaceWithoutItsGeneratedFileIsNotAFinding", () => {
      const run = setup({ [JSON_FILE]: SURFACE });
      expect(runSurfaceTypes(["--json"], run.io)).toBe(0);
      expect(report(run.out)).toEqual({ version: 1, findings: [] });
      expect(run.written).toEqual({});
    });

    it("aPropTheCatalogRefusesIsAFindingNamingItsComponentAndProp", () => {
      const surface = {
        id: "items",
        data: { q: { local: true } },
        components: [
          { id: "search", component: "TextField", label: "Search", type: "search", value: { "@path": "/q" } },
        ],
      };
      const run = setup({ [JSON_FILE]: JSON.stringify(surface) });
      expect(runSurfaceTypes(["--json", "--check"], run.io)).toBe(1);
      expect(report(run.out)).toMatchObject({
        findings: [{ file: JSON_FILE, code: "propNotAllowed", component: "search", prop: "type" }],
      });
    });

    it("aPropTheCatalogRefusesComesWithEveryOtherProblem", () => {
      const surface = {
        id: "items",
        data: {},
        components: [
          { id: "search", component: "TextField", label: "Search", type: "search", value: { "@path": "/q" } },
        ],
      };
      const run = setup({ [JSON_FILE]: JSON.stringify(surface) });
      expect(runSurfaceTypes(["--json"], run.io)).toBe(1);
      expect((report(run.out) as { findings: { code: string }[] }).findings.map((finding) => finding.code)).toEqual([
        "propNotAllowed",
        "unnamedPath",
      ]);
    });

    it("aFileThatIsNotJsonIsAFinding", () => {
      const run = setup({ [JSON_FILE]: "{" });
      expect(runSurfaceTypes(["--json"], run.io)).toBe(1);
      expect(report(run.out)).toMatchObject({ findings: [{ file: JSON_FILE, code: "notJson" }] });
    });

    it("anotherFailureIsAFindingNamingTheFile", () => {
      const run = setup({ "a.json": SURFACE });
      expect(runSurfaceTypes(["--json", "a.json"], run.io)).toBe(1);
      expect(report(run.out)).toEqual({
        version: 1,
        findings: [{ file: "a.json", code: "notASurface", message: "not a surface file; name it <id>.surface.json." }],
      });
    });

    it("anAppWithoutItsContractsFileIsOneFinding", () => {
      const run = setup({ [JSON_FILE]: SURFACE, [CONTRACTS_FILE]: undefined });
      expect(runSurfaceTypes(["--json"], run.io)).toBe(1);
      expect(report(run.out)).toEqual({
        version: 1,
        findings: [
          {
            file: CONTRACTS_FILE,
            code: "noContracts",
            message:
              "src/contract.gen.json is missing: run go tool roux generate (make generate), which writes it from the contracts.",
          },
        ],
      });
      expect(run.err).toEqual([]);
    });

    it("anAppWithNoSurfacesYetHasNoFindingsAndNeedsNoContracts", () => {
      const run = setup({ "src/main.tsx": "", [CONTRACTS_FILE]: undefined });
      expect(runSurfaceTypes(["--json"], run.io)).toBe(0);
      expect(report(run.out)).toEqual({ version: 1, findings: [] });
    });
  });

  describe("route params", () => {
    const CLIENT = "src/clients/client.surface.json";
    const ROUTE = "src/routes/_signedIn/clients/$clientId.tsx";
    const at = (path: string) => ({ "@path": path });
    const client = (data: Record<string, unknown>) =>
      JSON.stringify({
        id: "client",
        data: { client: { query: "client", args: { id: "/clientId" } }, ...data },
        components: [{ id: "root", component: "Text", text: at("/client/name") }],
      });
    const route = (path: string) =>
      `import { createFileRoute } from "@tanstack/react-router";\n` +
      `import clientSurface from "../../../clients/client.surface.json";\n` +
      `export const Route = createFileRoute("${path}")({});\n`;
    const CONTRACTS = JSON.stringify({
      version: 1,
      queries: {
        client: {
          kind: "lookup",
          args: { type: "object", properties: { id: { type: "string" } } },
          answer: { type: "object", properties: { name: { type: "string" } } },
        },
      },
      commands: {},
    });
    const findings = (out: string[]) => (JSON.parse(out.join("\n")) as { findings: unknown[] }).findings;

    it("refusesARouteParamTheSurfaceItRendersDoesNotDeclare", () => {
      const run = setup({
        [CONTRACTS_FILE]: CONTRACTS,
        [CLIENT]: client({ clientId: { local: true } }),
        [ROUTE]: route("/_signedIn/clients/$clientId"),
      });
      expect(runSurfaceTypes(["--json"], run.io)).toBe(1);
      expect(findings(run.out)).toEqual([
        {
          file: CLIENT,
          code: "paramNotDeclared",
          message:
            `the route /clients/$clientId (${ROUTE}) has $clientId, which client.surface.json doesn't declare: add ` +
            '"clientId": {"param": "clientId"} to its data, and pass /clientId to the queries and commands that ' +
            "belong to it.",
        },
      ]);
    });

    it("refusesADeclaredParamTheRouteThatRendersItLacks", () => {
      const run = setup({
        [CONTRACTS_FILE]: CONTRACTS,
        [CLIENT]: client({ clientId: { param: "clientId" } }),
        [ROUTE]: route("/_signedIn/clients"),
      });
      expect(runSurfaceTypes(["--requires"], run.io)).toBe(1);
      expect(findings(run.out)).toEqual([
        {
          file: CLIENT,
          code: "paramNotInRoute",
          message:
            `client.surface.json declares the param clientId, but the route /clients (${ROUTE}) that renders it has ` +
            "no $clientId: render it on a route with $clientId, or drop the param.",
        },
      ]);
    });

    it("passesASurfaceWhoseRouteGivesItsParams", () => {
      const run = setup({
        [CONTRACTS_FILE]: CONTRACTS,
        [CLIENT]: client({ clientId: { param: "clientId" } }),
        [ROUTE]: route("/_signedIn/clients/$clientId"),
        "src/routes/_signedIn/clients/-$clientId.test.tsx": route("/_signedIn/clients"),
      });
      expect(runSurfaceTypes(["--json"], run.io)).toBe(0);
    });

    it("checksTheRoutesOfASurfaceWithNoData", () => {
      const run = setup({
        [CLIENT]: JSON.stringify({ id: "client", components: [{ id: "root", component: "Text", text: "Hi" }] }),
        [ROUTE]: route("/_signedIn/clients/$clientId"),
      });
      expect(runSurfaceTypes(["--requires"], run.io)).toBe(1);
      expect(findings(run.out)).toEqual([
        expect.objectContaining({ code: "noData" }),
        expect.objectContaining({ code: "paramNotDeclared" }),
      ]);
    });

    it("listsEachSurfacesParamsAndTheRoutesThatRenderIt", () => {
      const run = setup({ [CLIENT]: client({ clientId: { param: "clientId" } }) });
      expect(runSurfaceTypes(["--requires"], run.io)).toBe(0);
      expect((JSON.parse(run.out.join("\n")) as { surfaces: unknown }).surfaces).toEqual([
        { file: CLIENT, params: ["clientId"], routes: [] },
      ]);
      const routed = setup({
        [CLIENT]: client({ clientId: { param: "clientId" } }),
        [ROUTE]: route("/_signedIn/clients/$clientId"),
      });
      runSurfaceTypes(["--requires"], routed.io);
      expect((JSON.parse(routed.out.join("\n")) as { surfaces: unknown }).surfaces).toEqual([
        { file: CLIENT, params: ["clientId"], routes: ["/clients/$clientId"] },
      ]);
    });
  });

  describe("--requires", () => {
    const CUSTOMER = "src/customers/customer.surface.json";
    const CONTACT = "src/customers/contact.surface.json";
    const LIST = "src/customers/customers.surface.json";
    const at = (path: string) => ({ "@path": path });
    const showing = (id: string, path: string, query = "customers") =>
      JSON.stringify({
        id,
        data: { [query]: { query } },
        components: [{ id: "root", component: "Text", text: at(path) }],
      });
    const LISTED = JSON.stringify({
      id: "customers",
      data: { customers: { query: "customers" }, customersArgs: { argsOf: "customers" } },
      components: [
        { id: "root", component: "Column", children: ["status", "table"] },
        { id: "status", component: "TextField", label: "Status", value: at("/customersArgs/status") },
        {
          id: "table",
          component: "DataTable",
          rows: at("/customers"),
          pageIndex: at("/customersArgs/pageIndex"),
          sortBy: at("/customersArgs/sortBy"),
          sortDirection: at("/customersArgs/sortDirection"),
          columns: [{ header: "Name", field: "name" }],
        },
      ],
    });
    const report = (out: string[]) => JSON.parse(out.join("\n")) as unknown;

    it("mergesEverySurfacesRequirementsNamingEachFile", () => {
      const run = setup({
        [CUSTOMER]: showing("customer", "/customers/name"),
        [CONTACT]: showing("contact", "/customers/phone"),
      });
      expect(runSurfaceTypes(["--requires"], run.io)).toBe(0);
      expect(report(run.out)).toEqual({
        version: 1,
        findings: [],
        requires: [
          {
            kind: "lookup",
            name: "customers",
            files: [CONTACT, CUSTOMER],
            fields: [
              { path: "name", types: ["text"] },
              { path: "phone", types: ["text"] },
            ],
          },
        ],
      });
      expect(run.written).toEqual({});
    });

    it("aQueryReadAsAPageInOneFileAndARecordInAnotherIsAFindingInEach", () => {
      const run = setup({
        [LIST]: LISTED,
        [CUSTOMER]: showing("customer", "/customers/name"),
        [CONTACT]: showing("other", "/accounts/name", "accounts"),
      });
      expect(runSurfaceTypes(["--requires"], run.io)).toBe(1);
      const message =
        `${LIST} reads the customers query as a page and ${CUSTOMER} as one record: ` +
        "read it one way, or name another query.";
      expect(report(run.out)).toEqual({
        version: 1,
        findings: [
          { file: CUSTOMER, code: "readTwoWays", message },
          { file: LIST, code: "readTwoWays", message },
        ],
        requires: [
          { kind: "lookup", name: "accounts", files: [CONTACT], fields: [{ path: "name", types: ["text"] }] },
          { kind: "args", name: "customers", files: [LIST], fields: [{ path: "status", types: ["text"] }] },
        ],
      });
    });

    it("aPageOfOneQueryAndARecordOfAnotherAreBothRequired", () => {
      const record = JSON.stringify({
        id: "customer",
        data: { customer: { query: "customer" } },
        components: [{ id: "root", component: "Text", text: at("/customer/name") }],
      });
      const run = setup({ [LIST]: LISTED, [CUSTOMER]: record });
      expect(runSurfaceTypes(["--requires"], run.io)).toBe(0);
      expect(
        (report(run.out) as { requires: { kind: string; name: string }[] }).requires.map(
          ({ kind, name }) => `${kind} ${name}`,
        ),
      ).toEqual(["query customers", "lookup customer", "args customers"]);
    });

    it("aSurfacesProblemIsAFindingInItsFile", () => {
      const lost = JSON.stringify({
        id: "lost",
        data: {},
        components: [{ id: "root", component: "Text", text: at("/x") }],
      });
      const run = setup({ [CUSTOMER]: lost });
      expect(runSurfaceTypes(["--requires"], run.io)).toBe(1);
      expect(report(run.out)).toMatchObject({ findings: [{ file: CUSTOMER, code: "unnamedPath" }], requires: [] });
    });

    it("needsNoContracts", () => {
      const run = setup({ [CUSTOMER]: showing("customer", "/customers/name"), [CONTRACTS_FILE]: undefined });
      expect(runSurfaceTypes(["--requires"], run.io)).toBe(0);
      expect(report(run.out)).toMatchObject({ findings: [], requires: [{ kind: "lookup", files: [CUSTOMER] }] });
    });

    it("aSurfacesOwnProblemIsAFindingAndItRequiresNothing", () => {
      const run = setup({ [CUSTOMER]: showing("customer", "/customers/name"), [JSON_FILE]: "{" });
      expect(runSurfaceTypes(["--requires"], run.io)).toBe(1);
      expect(report(run.out)).toMatchObject({
        findings: [{ file: JSON_FILE, code: "notJson" }],
        requires: [{ kind: "lookup", name: "customers", files: [CUSTOMER] }],
      });
    });

    it("anAppWithNoSurfacesRequiresNothing", () => {
      const run = setup({});
      expect(runSurfaceTypes(["--requires"], run.io)).toBe(0);
      expect(report(run.out)).toEqual({ version: 1, findings: [], requires: [] });
    });
  });
});

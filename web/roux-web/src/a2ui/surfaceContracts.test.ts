import type { JsonSchema } from "@jwcarman/a2ui-surface-schema";
import { describe, expect, it } from "vitest";
import { checkContracts, contractedOf, sourcesOf, sourcesType, typeFromContracts } from "./surfaceContracts";
import type { ContractSchemas, DataSource } from "./surfaceData";
import type { SurfaceJson } from "./surfaceTypes";

const object = (properties: Record<string, JsonSchema>): JsonSchema => ({ type: "object", properties });
const CONTRACTS: ContractSchemas = {
  version: 1,
  queries: {
    job: {
      kind: "lookup",
      args: object({ id: { type: "string" } }),
      answer: object({
        title: { type: ["null", "string"] },
        visits: { type: "integer" },
        due: { title: "IsoDate", type: "string", format: "date" },
        crew: { type: "array" },
        tags: { type: "array", items: { type: "string" } },
        site: object({ street: { type: "string" } }),
        notes: { anyOf: [{ type: "null" }, { type: "integer" }] },
        detail: {},
      }),
    },
    jobs: {
      kind: "query",
      sorts: ["TITLE", "CREW"],
      search: false,
      args: object({ status: { type: "string" } }),
      answer: object({ data: { type: "array" } }),
    },
  },
  commands: { addJob: { input: object({ zebra: { type: "string" }, apple: { type: "string" } }) } },
};
const surfaceOf = (data: Record<string, DataSource>): SurfaceJson => ({ id: "jobs", data, components: [] });
/** The problems when the surface reads `read` at /job/<field>. */
const reading = (field: string, read: JsonSchema) =>
  checkContracts(surfaceOf({ job: { query: "job" } }), object({ job: object({ [field]: read }) }), CONTRACTS).map(
    (problem) => problem.message,
  );

describe("a surface's data against its contracts", () => {
  it("says what kind a field holds where the surface reads another", () => {
    expect(reading("title", { type: "number" })).toEqual([
      "jobs's data \"job\" holds the job query's answer, which holds text at /job/title, but the surface reads a " +
        "number there: bind a field of that type, or show it with a component that takes text.",
    ]);
    expect(reading("notes", { type: "string" })[0]).toContain("which holds a number at /job/notes");
    expect(reading("due", { type: "number" })[0]).toContain("which holds a date at /job/due");
    expect(reading("crew", { type: "string" })[0]).toContain("which holds a list at /job/crew");
    expect(reading("site", { type: "string" })[0]).toContain("which holds an object at /job/site");
    expect(reading("tags", { type: "array", items: { type: "number" } })[0]).toContain("at /job/tags/*");
  });

  it("lets a surface that reads either of two kinds read one of them, and names both when it reads neither", () => {
    expect(reading("visits", { type: ["string", "number"] })).toEqual([]);
    expect(reading("visits", { type: ["string", "boolean", "null"] })[0]).toContain(
      "but the surface reads text or a yes-or-no there",
    );
    expect(reading("visits", { title: "IsoDate", type: ["string", "null"] })[0]).toContain(
      "but the surface reads a date there",
    );
  });

  it("lets a field the surface reads but doesn't require be missing from the contract", () => {
    const read = (required: string[]) =>
      checkContracts(
        surfaceOf({ job: { query: "job" } }),
        object({ job: { type: "object", properties: { nickname: { type: "string" } }, required } }),
        CONTRACTS,
      ).map((problem) => problem.code);
    expect(read([])).toEqual([]);
    const optional = checkContracts(
      surfaceOf({ job: { query: "job" } }),
      object({ job: { type: "object", properties: { visits: { type: "boolean" } }, required: [] } }),
      CONTRACTS,
    );
    expect(optional.map((problem) => problem.code)).toEqual(["wrongType"]);
    expect(read(["nickname"])).toEqual(["missingField"]);
  });

  it("says what kind a field holds where the surface reads a field of it, as if it were an object", () => {
    expect(reading("title", object({ first: { type: "string" } }))).toEqual([
      "jobs's data \"job\" holds the job query's answer, which holds text at /job/title, but the surface reads an " +
        "object there: bind a field of that type, or show it with a component that takes text.",
    ]);
    expect(reading("crew", object({ name: { type: "string" } }))[0]).toContain("which holds a list at /job/crew");
    expect(reading("detail", object({ name: { type: "string" } }))).toEqual([]);
  });

  /** The problems of a jobs list drawn with these components, its data read as nothing else. */
  const listing = (contracts: ContractSchemas, ...components: SurfaceJson["components"]) =>
    checkContracts(
      { id: "jobs", data: { jobs: { query: "jobs" }, jobsArgs: { argsOf: "jobs" } }, components },
      object({}),
      contracts,
    );
  const table = (...sorts: string[]) => ({
    id: "table",
    component: "DataTable",
    rows: { "@path": "/jobs" },
    columns: [{ header: "Notes", field: "notes" }, ...sorts.map((sort) => ({ header: sort, field: "title", sort }))],
  });

  it("refuses a column's sort the table's query lacks, naming its sorts", () => {
    expect(listing(CONTRACTS, table("TITLE"))).toEqual([]);
    expect(listing(CONTRACTS, table("TITLE", "DUE"))).toEqual([
      {
        code: "unknownSort",
        component: "table",
        prop: "columns",
        message:
          'jobs\'s column "DUE" sorts by "DUE", which is not one of the jobs query\'s sorts (TITLE, CREW): add it to the ' +
          'query\'s "sorts" in its contract (then go tool roux generate), or sort by one of them.',
      },
    ]);
    const unsorted = {
      ...CONTRACTS,
      queries: { ...CONTRACTS.queries, jobs: { ...CONTRACTS.queries.jobs, sorts: undefined } },
    };
    expect(listing(unsorted, table("TITLE")).map(({ message }) => message)).toEqual([
      expect.stringContaining("which is not one of the jobs query's sorts (): add it to the query's \"sorts\""),
    ]);
    expect(listing(CONTRACTS, { id: "cards", component: "CardList", rows: { "@path": "/jobs" } })).toEqual([]);
    const lookup = { ...table("TITLE"), rows: { "@path": "/job" } };
    expect(
      checkContracts({ id: "jobs", data: { job: { query: "job" } }, components: [lookup] }, object({}), CONTRACTS),
    ).toEqual([]);
    expect(
      checkContracts(
        { id: "jobs", data: { nope: { local: true } }, components: [{ ...lookup, rows: { "@path": "/nope" } }] },
        object({}),
        CONTRACTS,
      ),
    ).toEqual([]);
  });

  it("refuses a search box on a query that doesn't search", () => {
    const search = { id: "find", component: "TextField", label: "Find", value: { "@path": "/jobsArgs/search" } };
    expect(listing(CONTRACTS, search)).toEqual([
      {
        code: "noSearch",
        component: "find",
        prop: "value",
        path: "/jobsArgs/search",
        message:
          'jobs binds /jobsArgs/search, but the jobs query doesn\'t search: add "search": true to it in its contract ' +
          "(then go tool roux generate), or drop the search.",
      },
    ]);
    const status = { id: "status", component: "TextField", label: "Status", value: { "@path": "/jobsArgs/status" } };
    expect(listing(CONTRACTS, status)).toEqual([]);
    const searching = {
      ...CONTRACTS,
      queries: { ...CONTRACTS.queries, jobs: { ...CONTRACTS.queries.jobs, search: true } },
    };
    expect(listing(searching, search)).toEqual([]);
  });

  it("names the component that binds the path, and its prop when it binds the path itself", () => {
    const surface: SurfaceJson = {
      id: "jobs",
      data: { job: { query: "job" } },
      components: [
        { id: "whole", component: "Card", value: { "@path": "/job" } },
        { id: "site", component: "Card", value: { "@path": "/job/site" } },
        { id: "title", component: "Text", text: { "@path": "/job/title" } },
      ],
    };
    const read = object({
      job: object({ title: { type: "number" }, site: object({ zip: { type: "string" } }), nickname: {} }),
    });
    expect(
      checkContracts(surface, read, CONTRACTS).map(({ code, component, prop, path }) => ({
        code,
        component,
        prop,
        path,
      })),
    ).toEqual([
      { code: "wrongType", component: "title", prop: "text", path: "/job/title" },
      { code: "missingField", component: "site", prop: undefined, path: "/job/site/zip" },
      { code: "missingField", component: "whole", prop: undefined, path: "/job/nickname" },
    ]);
  });

  it("lets text read a date, and a kind the schema doesn't say read anything", () => {
    expect(reading("due", { type: "string" })).toEqual([]);
    expect(reading("detail", { type: "string" })).toEqual([]);
    expect(reading("title", {})).toEqual([]);
    expect(reading("crew", { type: "array", items: { type: "string" } })).toEqual([]);
    expect(reading("tags", { type: "array" })).toEqual([]);
  });

  it("names the fields a command's input has, in order, where the surface reads one it lacks", () => {
    const problems = checkContracts(
      surfaceOf({ draft: { sends: "addJob" } }),
      object({ draft: object({ color: { type: "number" }, apple: { type: "number" } }) }),
      CONTRACTS,
    );
    expect(problems.map((problem) => problem.message)).toEqual([
      'jobs\'s data "draft" holds the addJob command\'s input, which has no "color" at /draft: it has apple, zebra.',
    ]);
  });

  it("holds nothing from the contracts for page state, an unknown name, or a key that reads no query", () => {
    const sources = sourcesOf(
      surfaceOf({
        tab: { local: true },
        week: { url: "week" },
        lost: { query: "lost" },
        args: { argsOf: "tab" },
        copy: { draft: "nothing" },
        job: { query: "job" },
        jobArgs: { argsOf: "job" },
      }),
    );
    for (const key of ["tab", "week", "lost", "args", "copy", "missing"]) {
      expect(contractedOf(key, sources, CONTRACTS)).toBeUndefined();
    }
    expect(contractedOf("jobArgs", sources, CONTRACTS)?.listed).toBe("id");
  });

  it("types a query's key from its answer, and leaves a draft's and a form's to the surface", () => {
    const surface = surfaceOf({ job: { query: "job" }, copy: { draft: "job" }, draft: { sends: "addJob" } });
    const read = object({ title: { type: "string" } });
    const data = object({ job: read, copy: read, draft: read });
    typeFromContracts(surface, data, CONTRACTS);
    const properties = data.properties as Record<string, JsonSchema>;
    expect(properties.job).toEqual(CONTRACTS.queries.job.answer);
    expect(properties.job).not.toBe(CONTRACTS.queries.job.answer);
    expect(properties.copy).toBe(read);
    expect(properties.draft).toBe(read);
  });

  it("writes each bound key's source in the data's order", () => {
    const surface = surfaceOf({ draft: { sends: "addJob" }, job: { query: "job" } });
    expect(sourcesType(surface, object({ job: {}, draft: {} }))).toBe(
      '  sources: {\n    job: { query: "job" };\n    draft: { sends: "addJob" };\n  };',
    );
    expect(sourcesType(surfaceOf({}), object({}))).toBe("  sources: Record<string, never>;");
  });
});

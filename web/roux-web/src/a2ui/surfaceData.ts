// A surface's `data`: what fills each top-level path its components bind, so the surface can be checked against the
// app's contracts before any binding, handler or build exists. The contracts arrive as contract.gen.json, which
// `go tool roux generate` writes: the JSON Schema of each query's args and answer and each command's input.
import type { JsonSchema } from "@jwcarman/a2ui-surface-schema";
import type { SurfaceProblem } from "./surfaceProblem";
import type { SurfaceComponent, SurfaceJson } from "./surfaceTypes";

/**
 * What fills one top-level path: a query's answer (a query or a lookup, as a binding's `query()` fills both), with
 * each of its own args read from a path (`"args": {"customerId": "/customerId"}`), the args of the query under
 * another key, a form a command sends, an edit copy of a lookup's record under another key, page state kept on the
 * page or in the URL, or the page's route param (`$customerId`), read only. `local` is a boolean because a surface's
 * JSON file, imported, reads its `true` as one; the check refuses anything but `true`.
 */
export type DataSource =
  | { query: string; args?: Record<string, string> }
  | { argsOf: string }
  | { sends: string }
  | { draft: string }
  | { local: boolean }
  | { url: string }
  | { param: string };

/** The app's contracts as contract.gen.json holds them. */
export type ContractSchemas = {
  version: 1;
  /** A query's `sorts` and `search` are its contract's; a lookup has neither. */
  queries: Record<
    string,
    { kind: "query" | "lookup"; args: JsonSchema; answer: JsonSchema; sorts?: string[]; search?: boolean }
  >;
  commands: Record<string, { input: JsonSchema }>;
};

/** A path a component binds, with the prop that binds it. */
export type BoundPath = { component: string; prop: string; path: string };

/** The args every paged query takes, which a table binds: roux's, never declared in a query's `args`. */
export const PAGE_ARGS = ["pageIndex", "pageSize", "search", "sortBy", "sortDirection"];

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** Paths a formatString's text reads: `${/customers/pagination/totalElementCount}`. */
const TEMPLATE_PATH = /\$\{(\/[^}]*)\}/g;

/**
 * Every path from the data's root the components bind, in order: `{"@path"}` values anywhere in a prop (an event's
 * context, a rule's `if`), a template's list (`{"componentId", "path"}`) and the paths in a formatString's text. A
 * relative path (a template's child reading `name`) reads the template's record, not the data: it is not one.
 */
export function boundPaths(components: readonly SurfaceComponent[]): BoundPath[] {
  const found: BoundPath[] = [];
  for (const { id, ...props } of components) {
    for (const [prop, value] of Object.entries(props)) {
      const add = (path: string) => {
        if (path.startsWith("/")) found.push({ component: id, prop, path });
      };
      // Text is read for paths only inside a formatString; a list's items are visited as its values.
      const visit = (inner: unknown, template: boolean): void => {
        if (typeof inner === "string") {
          if (template) for (const match of inner.matchAll(TEMPLATE_PATH)) add(match[1]);
        } else if (isObject(inner)) {
          if (typeof inner["@path"] === "string") add(inner["@path"]);
          else if (typeof inner.componentId === "string" && typeof inner.path === "string") add(inner.path);
          else for (const nested of Object.values(inner)) visit(nested, template || inner["@call"] === "formatString");
        }
      };
      visit(value, false);
    }
  }
  return found;
}

/** The first segment of a path: the top-level key it reads. */
export const topOf = (path: string): string => path.split("/").find(Boolean) ?? "";

const named = (value: unknown) => typeof value === "string" && value !== "";
const KINDS: Record<string, (value: unknown) => boolean> = {
  query: named,
  argsOf: named,
  sends: named,
  draft: named,
  local: (value) => value === true,
  url: named,
  param: named,
};

/** A query's args as a surface names them: each a path from the data's root. */
const isArgs = (args: unknown): boolean =>
  isObject(args) && Object.values(args).every((path) => typeof path === "string" && path.startsWith("/"));

/** A data entry as a source, or undefined when it is not exactly one of the seven (a query may name its args). */
export function sourceOf(value: unknown): DataSource | undefined {
  if (!isObject(value)) return undefined;
  const { args, ...rest } = value;
  const keys = Object.keys(rest);
  if (keys.length !== 1 || !(keys[0] in KINDS) || !KINDS[keys[0]](rest[keys[0]])) return undefined;
  if ("args" in value && (keys[0] !== "query" || !isArgs(args))) return undefined;
  return value as DataSource;
}

/** The args a source names for its query, by arg: none for a query that names none, or a source of another kind. */
export const argsOfSource = (source: DataSource | undefined): Record<string, string> =>
  source !== undefined && "query" in source ? { ...source.args } : {};

const declared = (names: Record<string, unknown>): string =>
  Object.keys(names)
    .sort((a, b) => a.localeCompare(b))
    .join(", ");

/**
 * Every problem with a surface's data: missing, a source not one of the six, a query or command no contract declares,
 * an `argsOf` or `draft` naming a key that is not what it needs, and each top-level path a component binds that data
 * does not name (once per key, at the first binding of it).
 */
export function checkData(surface: SurfaceJson, contracts: ContractSchemas): SurfaceProblem[] {
  const data: unknown = (surface as { data?: unknown }).data;
  if (!isObject(data)) {
    return [
      {
        code: "noData",
        message:
          `${surface.id} has no "data": name what fills each top-level path its components bind, e.g. ` +
          `"data": {"customers": {"query": "customers"}}.`,
      },
    ];
  }
  const sources = new Map<string, DataSource>();
  const problems: SurfaceProblem[] = [];
  for (const [key, value] of Object.entries(data)) {
    const source = sourceOf(value);
    if (source === undefined) {
      problems.push({
        code: "dataKind",
        message:
          `${surface.id}'s data "${key}" is not a source: write one of {"query": "<name>"} (with "args": ` +
          `{"<arg>": "/<path>"} for its own args), {"argsOf": "<key>"}, {"sends": "<command>"}, {"draft": "<key>"}, ` +
          `{"local": true}, {"url": "<name>"} or {"param": "<name>"}.`,
      });
    } else {
      sources.set(key, source);
      problems.push(...namedProblems(`${surface.id}'s data "${key}"`, source, contracts));
    }
  }
  for (const [key, source] of sources) {
    problems.push(...referenceProblems(`${surface.id}'s data "${key}"`, source, sources, contracts));
  }
  return [
    ...problems,
    ...unnamedPaths(surface, Object.keys(data)),
    ...unnamedArgs(surface, sources, Object.keys(data)),
    ...unusedParams(surface, sources),
    ...writtenParams(surface, sources),
  ];
}

/** Each component's prop that writes back to the path it binds: a field's value, a table's paging, a calendar's range. */
const WRITES = new Set([
  "TextField.value",
  "Select.value",
  "CheckboxGroup.value",
  "MultiSelect.value",
  "NumberInput.value",
  "Checkbox.value",
  "MoneyInput.value",
  "DateTimeInput.value",
  "FilterChips.value",
  "DataTable.pageIndex",
  "DataTable.sortBy",
  "DataTable.sortDirection",
  "Calendar.date",
  "Calendar.view",
  "Calendar.layout",
  "Calendar.from",
  "Calendar.to",
]);

/** Each prop that writes a route param: the route owns it, so a write would be undone on the next render. */
function writtenParams(surface: SurfaceJson, sources: ReadonlyMap<string, DataSource>): SurfaceProblem[] {
  return surface.components.flatMap((written) =>
    boundPaths([written]).flatMap(({ component, prop, path }): SurfaceProblem[] => {
      const source = sources.get(topOf(path));
      if (source === undefined || !("param" in source)) return [];
      if (!WRITES.has(`${written.component}.${prop}`)) return [];
      return [
        {
          code: "paramWritten",
          component,
          prop,
          path,
          message:
            `${surface.id}'s ${component} writes ${path}, the route's $${source.param}, which the page can't change: ` +
            `bind it to a {"local": true} key, or show ${path} with a component that only reads it.`,
        },
      ];
    }),
  );
}

/** Each query arg whose path names a key data does not name. */
function unnamedArgs(
  surface: SurfaceJson,
  sources: ReadonlyMap<string, DataSource>,
  keys: readonly string[],
): SurfaceProblem[] {
  const named = new Set(keys);
  return [...sources].flatMap(([key, source]) =>
    Object.entries(argsOfSource(source)).flatMap(([arg, path]): SurfaceProblem[] => {
      const top = topOf(path);
      if (named.has(top)) return [];
      return [
        {
          code: "argUnnamedPath",
          path,
          message:
            `${surface.id}'s data "${key}" passes ${path} as its arg "${arg}", which data does not name: add ` +
            `"${top}" to "data" (a route's value is {"param": "${top}"}), or pass a path it names.`,
        },
      ];
    }),
  );
}

/** Every top-level key something reads: a component, an event's context, or a query's args. */
export function readersOf(surface: SurfaceJson, sources: ReadonlyMap<string, DataSource>): Set<string> {
  const read = new Set(boundPaths(surface.components).map(({ path }) => topOf(path)));
  for (const source of sources.values()) {
    for (const path of Object.values(argsOfSource(source))) read.add(topOf(path));
  }
  return read;
}

/** The route params a surface declares, by name, in its data's order. */
export function paramsOf(sources: ReadonlyMap<string, DataSource | undefined>): string[] {
  return [...sources.values()].flatMap((source) => (source !== undefined && "param" in source ? [source.param] : []));
}

/** Each route param the surface declares that nothing reads. */
function unusedParams(surface: SurfaceJson, sources: ReadonlyMap<string, DataSource>): SurfaceProblem[] {
  const read = readersOf(surface, sources);
  return [...sources].flatMap(([key, source]): SurfaceProblem[] => {
    if (!("param" in source) || read.has(key)) return [];
    return [
      {
        code: "paramUnused",
        message:
          `${surface.id}'s data "${key}" is the route's $${source.param}, which nothing reads: pass /${key} in a ` +
          `query's args ({"query": "<name>", "args": {"${source.param}": "/${key}"}}) or a command's context ` +
          `({"@path": "/${key}"}).`,
      },
    ];
  });
}

/** A query or command the source names that no contract declares. */
function namedProblems(where: string, source: DataSource, contracts: ContractSchemas): SurfaceProblem[] {
  if ("query" in source && contracts.queries[source.query] === undefined) {
    return [
      {
        code: "unknownQuery",
        message:
          `${where} reads the query "${source.query}", which no contract declares: name one a feature's contract ` +
          `file declares (${declared(contracts.queries)}), then run go tool roux generate.`,
      },
    ];
  }
  if ("sends" in source && contracts.commands[source.sends] === undefined) {
    return [
      {
        code: "unknownCommand",
        message:
          `${where} is sent by the command "${source.sends}", which no contract declares: name one a feature's ` +
          `contract file declares (${declared(contracts.commands)}), then run go tool roux generate.`,
      },
    ];
  }
  return [];
}

/** An `argsOf` or `draft` naming a key of data that is not what it needs. */
function referenceProblems(
  where: string,
  source: DataSource,
  sources: ReadonlyMap<string, DataSource>,
  contracts: ContractSchemas,
): SurfaceProblem[] {
  if ("argsOf" in source && !isQueryKey(sources, source.argsOf)) {
    return [
      {
        code: "argsOfNotQuery",
        message:
          `${where} is the args of "${source.argsOf}", which is not a {"query": ...} key of data: ` +
          `name the key of the query these args are for.`,
      },
    ];
  }
  if ("draft" in source && !isQueryKey(sources, source.draft)) {
    return [
      {
        code: "draftOfNotQuery",
        message:
          `${where} copies "${source.draft}", which is not a {"query": ...} key of data: ` +
          `name the key of the lookup the draft edits.`,
      },
    ];
  }
  if ("draft" in source && !isLookupKey(sources, source.draft, contracts)) {
    return [
      {
        code: "draftOfNotRecord",
        message:
          `${where} copies "${source.draft}", which is not a lookup's record: ` +
          `a draft copies a {"query": ...} key whose query is a lookup.`,
      },
    ];
  }
  return [];
}

/** Each top-level path a component binds that data does not name, once per key, at the first binding of it. */
function unnamedPaths(surface: SurfaceJson, keys: readonly string[]): SurfaceProblem[] {
  const named = new Set(keys);
  const problems: SurfaceProblem[] = [];
  for (const bound of boundPaths(surface.components)) {
    const key = topOf(bound.path);
    if (named.has(key)) continue;
    named.add(key);
    problems.push({
      code: "unnamedPath",
      ...bound,
      path: `/${key}`,
      message:
        `${surface.id}'s ${bound.component} binds /${key}, which data does not name: add it to "data" ` +
        `({"query": ...}, {"argsOf": ...} or {"sends": ...}), or bind a path it names.`,
    });
  }
  return problems;
}

/** The query a key of data reads, or undefined when it is not a `query` key. */
export function queryOf(sources: ReadonlyMap<string, DataSource | undefined>, key: string): string | undefined {
  const source = sources.get(key);
  return source !== undefined && "query" in source ? source.query : undefined;
}

const isQueryKey = (sources: ReadonlyMap<string, DataSource>, key: string): boolean =>
  queryOf(sources, key) !== undefined;

function isLookupKey(sources: ReadonlyMap<string, DataSource>, key: string, contracts: ContractSchemas): boolean {
  const lookups = new Set<string | undefined>(
    Object.entries(contracts.queries)
      .filter(([, query]) => query.kind === "lookup")
      .map(([name]) => name),
  );
  return lookups.has(queryOf(sources, key));
}

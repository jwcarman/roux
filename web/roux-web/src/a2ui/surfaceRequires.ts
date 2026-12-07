// What a surface requires of the app's contracts, read off the surface alone: each query, lookup, query's args and
// command its data and events name, with every field it reads or sends and the kinds its props take. No contract is
// consulted, so a feature's surfaces can be checked, and their requirements listed, before its contract is written.
import type { CatalogDocument, JsonSchema } from "@jwcarman/a2ui-surface-schema";
import { PAGE_ARGS, sourcesOf } from "./surfaceContracts";
import { argsOfSource, topOf, type ContractSchemas, type DataSource } from "./surfaceData";
import type { SurfaceProblem } from "./surfaceProblem";
import {
  deriveOwn,
  eventsSent,
  pathOf,
  rowActionsOf,
  typeEvents,
  type Derived,
  type SurfaceJson,
} from "./surfaceTypes";

/** One field a requirement must supply: its path within it (`*` a list's items) and the kinds the surface reads. */
export type RequiredField = { path: string; types: string[]; optional?: true };

/** What the surfaces require of one query, lookup, query's args or command, and the files that require it. */
export type Requirement = {
  kind: "query" | "lookup" | "args" | "command";
  name: string;
  files: string[];
  fields: RequiredField[];
  /** A query's: each sort its tables' columns name, sorted; absent when none does. */
  sorts?: string[];
  /**
   * A query's or lookup's: each route param of a page that reads it which none of its args reads there, sorted; absent
   * when it takes every one. On a record's page it is usually a list that lists every record's rows.
   */
  untakenParams?: string[];
};

const NO_CONTRACTS: ContractSchemas = { version: 1, queries: {}, commands: {} };
/** The data block's problems that are about the contracts, not the surface: `roux check`'s, never `requires`'. */
const CONTRACT_CODES = new Set(["unknownQuery", "unknownCommand", "draftOfNotRecord", "unknownArg"]);
const KIND_ORDER: Record<Requirement["kind"], number> = { query: 0, lookup: 1, args: 2, command: 3 };
/** A date is text titled as one. */
const DATE = "IsoDate";
/** A JSON Schema type in a requirement's words; none for null. */
function tokensOf(type: unknown): string[] {
  switch (type) {
    case "string":
      return ["text"];
    case "integer":
    case "number":
      return ["number"];
    case "boolean":
      return ["boolean"];
    case "array":
      return ["list"];
    case "object":
      return ["object"];
    default:
      return [];
  }
}

/** roux's value type a schema is, read whole; it can arrive untitled, known by its fields (as schemaTypes knows it). */
function wholeOf(schema: JsonSchema): string | undefined {
  const fields = Object.keys({ ...(schema.properties as object | undefined) })
    .sort((a, b) => a.localeCompare(b))
    .join();
  if (schema.title === DATE) return "date";
  // Money is read whole, by its fields: its title doesn't survive a2ui-surface-schema merging two uses of it.
  return fields === "currency,minorUnits" ? "money" : undefined;
}

/** The kinds a value holds, as a requirement names them: a literal's own kind, each option's, none for any value. */
export function typesOf(schema: JsonSchema): string[] {
  const whole = wholeOf(schema);
  if (whole !== undefined) return [whole];
  const options = [
    ...((schema.anyOf as JsonSchema[] | undefined) ?? []),
    ...((schema.allOf as JsonSchema[] | undefined) ?? []),
  ];
  const literals = "const" in schema ? [schema.const] : ((schema.enum as unknown[] | undefined) ?? []);
  const types: unknown[] = [
    ...(Array.isArray(schema.type) ? (schema.type as unknown[]) : [schema.type]),
    ...literals.map((value) => typeof value),
  ];
  return [...new Set([...types.flatMap(tokensOf), ...options.flatMap(typesOf)])];
}

/** Every leaf under a schema, as fields: an object's fields by name, a list's items under `*`. */
function leavesOf(schema: JsonSchema, path: string[] = [], optional = false): RequiredField[] {
  const properties = schema.properties as Record<string, JsonSchema> | undefined;
  if (properties !== undefined && wholeOf(schema) === undefined) {
    // Only a catalog's closed value type (a Select's option) says what it can do without; roux requires the rest.
    const closed = schema.additionalProperties === false ? (schema.required as string[]) : undefined;
    return Object.entries(properties).flatMap(([name, field]) =>
      leavesOf(field, [...path, name], optional || closed?.includes(name) === false),
    );
  }
  if (schema.items !== undefined) return leavesOf(schema.items as JsonSchema, [...path, "*"], optional);
  return [{ path: path.join("/"), types: typesOf(schema), ...(optional ? { optional: true as const } : {}) }];
}

/** Fields of one requirement merged by path: their kinds joined, optional only where every reading is. */
export function mergeFields(fields: readonly RequiredField[]): RequiredField[] {
  const byPath = new Map<string, RequiredField>();
  for (const field of fields) {
    const earlier = byPath.get(field.path);
    const types = [...new Set([...(earlier?.types ?? []), ...field.types])];
    const optional = field.optional === true && (earlier === undefined || earlier.optional === true);
    byPath.set(field.path, { path: field.path, types, ...(optional ? { optional: true as const } : {}) });
  }
  return [...byPath.values()].sort((a, b) => a.path.localeCompare(b.path));
}

/** Requirements merged by kind and name, in kind order then by name; files joined and sorted. */
export function mergeRequirements(requirements: readonly Requirement[]): Requirement[] {
  const byName = new Map<string, Requirement>();
  for (const requirement of requirements) {
    const id = `${requirement.kind} ${requirement.name}`;
    const earlier = byName.get(id);
    const sorts = [...new Set([...(earlier?.sorts ?? []), ...(requirement.sorts ?? [])])].sort((a, b) =>
      a.localeCompare(b),
    );
    const untaken = [...new Set([...(earlier?.untakenParams ?? []), ...(requirement.untakenParams ?? [])])].sort(
      (a, b) => a.localeCompare(b),
    );
    byName.set(id, {
      kind: requirement.kind,
      name: requirement.name,
      files: [...new Set([...(earlier?.files ?? []), ...requirement.files])].sort((a, b) => a.localeCompare(b)),
      fields: mergeFields([...(earlier?.fields ?? []), ...requirement.fields]),
      ...(sorts.length > 0 ? { sorts } : {}),
      ...(untaken.length > 0 ? { untakenParams: untaken } : {}),
    });
  }
  return [...byName.values()].sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.name.localeCompare(b.name));
}

/**
 * A surface's problems on its own terms (none about the contracts), and, when it has none, what it requires of them.
 * `files` are left empty: the caller knows which file the surface is.
 */
export function requiresOf(
  surface: SurfaceJson,
  catalog: CatalogDocument,
  found: readonly SurfaceProblem[] = [],
): { problems: SurfaceProblem[]; requires: Requirement[] } {
  const own = deriveOwn(surface, catalog, NO_CONTRACTS, found);
  const problems = own.problems.filter(({ code }) => !CONTRACT_CODES.has(code));
  if (problems.length > 0) return { problems, requires: [] };
  // Only a surface a2ui-surface-schema refused has no derived data, and that is a problem.
  const { data, events, typed } = own.derived as Derived;
  const keys = data.properties as Record<string, JsonSchema>;
  const requires: Requirement[] = [];
  const reading: Reading = {
    surface,
    sources: sourcesOf(surface) as Map<string, DataSource>,
    isPage: (key) => {
      const read = { ...(keys[key]?.properties as object | undefined) };
      return "data" in read || "pagination" in read;
    },
    add: (kind, name, fields, sorts = [], untakenParams = []) =>
      requires.push({ kind, name, files: [], fields, sorts, untakenParams }),
    untaken: (key) => {
      const taken = new Set(Object.values(argsOfSource(reading.sources.get(key))).map(topOf));
      return [...reading.sources].flatMap(([param, source]) =>
        "param" in source && !taken.has(param) ? [source.param] : [],
      );
    },
    problems,
  };
  for (const [key, source] of reading.sources) {
    // A key no component reads requires nothing.
    if (keys[key] !== undefined) READ[Object.keys(source)[0]]?.(key, source, leavesOf(keys[key]), reading);
    const args = Object.entries(argsOfSource(source));
    if (args.length > 0) {
      const query = (source as { query: string }).query;
      reading.add(
        "args",
        query,
        args.map(([arg, path]) => ({ path: arg, types: argTypes(path, reading.sources, keys) })),
      );
    }
  }
  if (problems.length > 0) return { problems, requires: [] };
  typeEvents(surface, data, events, typed);
  for (const [event, { command, keys: sent }] of commandsSent(surface, reading.sources, data)) {
    const context = events[event].properties;
    reading.add(
      "command",
      command,
      sent.map((key) => ({ path: key, types: typesOf(context[key]) })),
    );
  }
  return { problems, requires: mergeRequirements(requires) };
}

/** What reading a surface's keys needs, and where their requirements and problems go. */
type Reading = {
  surface: SurfaceJson;
  sources: ReadonlyMap<string, DataSource>;
  /** Whether the key is read as a page (its data or pagination), not as one record. */
  isPage: (key: string) => boolean;
  add: (
    kind: Requirement["kind"],
    name: string,
    fields: RequiredField[],
    sorts?: string[],
    untakenParams?: string[],
  ) => void;
  /** The route params the query under `key` takes in none of its args. */
  untaken: (key: string) => string[];
  problems: SurfaceProblem[];
};

/** The kinds an arg read from `path` takes: a route param is text; else what the surface reads there, if anything. */
function argTypes(path: string, sources: ReadonlyMap<string, DataSource>, keys: Record<string, JsonSchema>): string[] {
  const parts = path.split("/").filter(Boolean);
  const source = sources.get(parts[0]);
  if (source !== undefined && "param" in source) return ["text"];
  const schema = parts
    .slice(1)
    .reduce<JsonSchema | undefined>(
      (at, part) => (at?.properties as Record<string, JsonSchema> | undefined)?.[part],
      keys[parts[0]],
    );
  return schema === undefined ? [] : typesOf(schema);
}
type ReadKey = (key: string, source: DataSource, read: RequiredField[], reading: Reading) => void;

/** The query a key of data reads, named by the key. */
const queryUnder = (key: string, reading: Reading): string => (reading.sources.get(key) as { query: string }).query;

/** What each kind of source requires, given the fields read under its key; page state requires nothing. */
const READ: Partial<Record<string, ReadKey>> = {
  query: (key, source, read, reading) => {
    const { query } = source as { query: string };
    if (!reading.isPage(key)) return reading.add("lookup", query, read, [], reading.untaken(key));
    // A page's pagination is roux's: every paged query has it.
    const rows = read.filter(({ path }) => topOf(path) !== "pagination");
    reading.add("query", query, rows, sortsOf(reading.surface, key), reading.untaken(key));
  },
  argsOf: (_key, source, read, reading) => {
    const { argsOf } = source as { argsOf: string };
    // A paged query's page args are roux's, but search only a query that searches takes; args with none of the
    // query's own require nothing.
    const own = reading.isPage(argsOf)
      ? read.filter(({ path }) => topOf(path) === "search" || !PAGE_ARGS.includes(topOf(path)))
      : read;
    if (own.length > 0) reading.add("args", queryUnder(argsOf, reading), own);
  },
  draft: (key, source, read, reading) => {
    const { draft } = source as { draft: string };
    const query = queryUnder(draft, reading);
    if (reading.isPage(draft)) {
      reading.problems.push({
        code: "readTwoWays",
        message:
          `${reading.surface.id} reads the ${query} query as a page (under "${draft}") and as one record (the draft ` +
          `"${key}" copies it): read it one way, or name another query.`,
      });
    }
    reading.add("lookup", query, read, [], reading.untaken(draft));
  },
  sends: (_key, source, read, reading) => reading.add("command", (source as { sends: string }).sends, read),
};

/** Each sort the columns of the tables whose rows bind `/key` name (a CardList or Calendar binding them has none). */
function sortsOf(surface: SurfaceJson, key: string): string[] {
  return surface.components
    .filter((component) => (component.rows as { "@path"?: unknown } | undefined)?.["@path"] === `/${key}`)
    .flatMap((component) => ((component.columns ?? []) as { sort?: string }[]).flatMap(({ sort }) => sort ?? []));
}

type Sent = { command: string; keys: string[] };

/**
 * Each event the surface sends, by event name, as the command it sends: the command of the form its context reads
 * (`{"sends": c}`), else the command the event is named for; with its context's keys.
 */
function commandsSent(
  surface: SurfaceJson,
  sources: ReadonlyMap<string, DataSource>,
  data: JsonSchema,
): Map<string, Sent> {
  const sent = new Map<string, Sent>();
  const formsByKey = new Map(
    [...sources].flatMap(([key, source]): [string, string][] => ("sends" in source ? [[key, source.sends]] : [])),
  );
  for (const { name, context } of eventsSent(surface.components)) {
    const forms = Object.values(context)
      .map(pathOf)
      .filter((path) => path !== undefined)
      .flatMap((path) => formsByKey.get(topOf(path)) ?? []);
    sent.set(name, { command: forms[0] ?? name, keys: Object.keys(context) });
  }
  for (const { action } of rowActionsOf(surface.components, data)) {
    sent.set(action.event, { command: action.event, keys: Object.keys(action.context) });
  }
  return sent;
}

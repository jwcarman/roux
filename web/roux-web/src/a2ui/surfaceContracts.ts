// A surface's data checked against the app's contracts, through its data block: every path bound under a key the
// contracts fill exists there, with a type the surface can read. A query's answer is checked field by field and types
// the key; args, a form and a draft are checked by name only (their values are the page's, typed by the surface).
import type { JsonSchema } from "@jwcarman/a2ui-surface-schema";
import {
  argsOfSource,
  boundPaths,
  PAGE_ARGS,
  queryOf,
  sourceOf,
  type BoundPath,
  type ContractSchemas,
  type DataSource,
} from "./surfaceData";
import type { SurfaceProblem } from "./surfaceProblem";
import type { SurfaceJson } from "./surfaceTypes";

/** The args every paged query takes beside its own: roux's page. */
export { PAGE_ARGS };

/** What a key of data holds from the contracts: its schema, what to call it, and whether its types are checked. */
type Contracted = { schema: JsonSchema; what: string; typed: boolean; listed?: string };

const namesOnly = (names: readonly string[]): JsonSchema => ({
  properties: Object.fromEntries(names.map((name) => [name, {}])),
});
const fieldsOf = (schema: JsonSchema): string[] =>
  Object.keys(schema.properties as Record<string, JsonSchema>).sort((a, b) => a.localeCompare(b));

/** The sources of a surface's data by key; undefined for an entry that is not a source (checkData refuses it). */
export function sourcesOf(surface: SurfaceJson): Map<string, DataSource | undefined> {
  return new Map(Object.entries(surface.data ?? {}).map(([key, value]) => [key, sourceOf(value)]));
}

type Sources = ReadonlyMap<string, DataSource | undefined>;
type NamedQuery = ContractSchemas["queries"][string] & { name: string };

/** What each kind of source holds from the contracts, given the name it holds; page state (local, url) holds none. */
const CONTRACTED: Partial<
  Record<string, (name: string, sources: Sources, contracts: ContractSchemas) => Contracted | undefined>
> = {
  query: (name, _sources, contracts) => {
    const query = contracts.queries[name];
    return query && { schema: query.answer, what: `the ${name} query's answer`, typed: true };
  },
  argsOf: (key, sources, contracts) => {
    const query = queryAt(key, sources, contracts);
    if (query === undefined) return undefined;
    const own = fieldsOf(query.args);
    const page = query.kind === "query" ? PAGE_ARGS : [];
    return {
      schema: namesOnly([...own, ...page]),
      what: `the ${query.name} query's args`,
      typed: false,
      listed: own.join(", ") + (page.length > 0 ? `, and a page's ${page.join(", ")}` : ""),
    };
  },
  sends: (name, _sources, contracts) => {
    const command = contracts.commands[name];
    return command && { schema: namesOnly(fieldsOf(command.input)), what: `the ${name} command's input`, typed: false };
  },
  draft: (key, sources, contracts) => {
    const query = queryAt(key, sources, contracts);
    if (query?.kind !== "lookup") return undefined;
    return { schema: namesOnly(fieldsOf(query.answer)), what: `the ${query.name} lookup's record`, typed: false };
  },
};

/** The contract of the query under another key of data, with its name; undefined when that key reads none. */
function queryAt(key: string, sources: Sources, contracts: ContractSchemas): NamedQuery | undefined {
  const named = new Map<string | undefined, NamedQuery>(
    Object.entries(contracts.queries).map(([name, query]) => [name, { ...query, name }]),
  );
  return named.get(queryOf(sources, key));
}

/** What the contracts say a key holds, or undefined for page state and for a source naming what no contract has. */
export function contractedOf(key: string, sources: Sources, contracts: ContractSchemas): Contracted | undefined {
  const source = sources.get(key);
  if (source === undefined) return undefined;
  const [kind, name] = Object.entries(source)[0] as [string, string];
  return CONTRACTED[kind]?.(name, sources, contracts);
}

/** A schema without null: a nullable type is its type, an anyOf with null its other option. */
function present(schema: JsonSchema): JsonSchema {
  if (Array.isArray(schema.type)) return { ...schema, type: (schema.type as string[]).find((type) => type !== "null") };
  const options = schema.anyOf as JsonSchema[] | undefined;
  return options?.find((option) => option.type !== "null") ?? schema;
}

/** A value's kind in words a person reads, or undefined when the schema doesn't say. */
function kindOf(schema: JsonSchema): string | undefined {
  const { title, type } = present(schema);
  if (title === "Money") return "money";
  if (title === "IsoDate") return "a date";
  if (title === "Pagination") return "a page's pagination";
  const words: Record<string, string | undefined> = {
    string: "text",
    integer: "a number",
    number: "a number",
    boolean: "a yes-or-no",
    array: "a list",
    object: "an object",
  };
  return words[type as string];
}

/** Each kind the surface reads at a path, in words (a prop may take text or a number; null is no kind). */
function kindsOf(schema: JsonSchema): string[] {
  const types: unknown[] = Array.isArray(schema.type) ? schema.type : [schema.type];
  return [...new Set(types.flatMap((type) => kindOf({ ...schema, type }) ?? []))];
}

/** True when the surface may read a value of the contract's kind where it reads its own: a date is text too. */
const readable = (surface: string, contract: string): boolean =>
  surface === contract || (surface === "text" && contract === "a date");

/** Every problem with the surface's paths under keys the contracts fill. */
export function checkContracts(surface: SurfaceJson, data: JsonSchema, contracts: ContractSchemas): SurfaceProblem[] {
  const problems: SurfaceProblem[] = [];
  const sources = sourcesOf(surface);
  const derived = data.properties as Record<string, JsonSchema>;
  for (const [key, schema] of Object.entries(derived)) {
    const contracted = contractedOf(key, sources, contracts);
    if (contracted === undefined) continue;
    const where = `${surface.id}'s data "${key}" holds ${contracted.what}`;
    compare(schema, contracted.schema, `/${key}`, { where, contracted, problems });
  }
  const bound = boundPaths(surface.components);
  return [
    ...problems.map((problem) => ({ ...problem, ...binderOf(problem.path as string, bound) })),
    ...sortProblems(surface, sources, contracts),
    ...searchProblems(surface, sources, contracts, bound),
    ...argProblems(surface, sources, contracts),
  ];
}

/** Each arg a query key passes that the query's contract does not take. */
function argProblems(surface: SurfaceJson, sources: Sources, contracts: ContractSchemas): SurfaceProblem[] {
  return [...sources].flatMap(([key, source]) => {
    const query = source !== undefined && "query" in source ? contracts.queries[source.query] : undefined;
    if (query === undefined) return [];
    // In the contract's order: go tool roux generate writes a schema's properties sorted by name.
    const takes = Object.keys({ ...(query.args.properties as object | undefined) });
    return Object.keys(argsOfSource(source))
      .filter((arg) => !takes.includes(arg))
      .map((arg): SurfaceProblem => ({
        code: "unknownArg",
        message:
          `${surface.id}'s data "${key}" passes the arg "${arg}", which the ${(source as { query: string }).query} ` +
          `query does not take: it takes ${takes.join(", ") || "none"}. Rename the arg, or add it to the query's ` +
          `args in its contract (then go tool roux generate).`,
      }));
  });
}

type Column = { header?: string; sort?: string };

/** Each table column sorting by what its query's contract doesn't sort by. */
function sortProblems(surface: SurfaceJson, sources: Sources, contracts: ContractSchemas): SurfaceProblem[] {
  const problems: SurfaceProblem[] = [];
  for (const component of surface.components) {
    const rows = (component.rows as { "@path"?: unknown } | undefined)?.["@path"];
    const query = typeof rows === "string" ? queryAt(rows.slice(1), sources, contracts) : undefined;
    if (query?.kind !== "query") continue;
    const sorts = query.sorts ?? [];
    for (const { header, sort } of (component.columns ?? []) as Column[]) {
      if (sort === undefined || sorts.includes(sort)) continue;
      problems.push({
        code: "unknownSort",
        component: component.id,
        prop: "columns",
        message:
          `${surface.id}'s column "${header}" sorts by "${sort}", which is not one of the ${query.name} query's sorts ` +
          `(${sorts.join(", ")}): add it to the query's "sorts" in its contract (then go tool roux generate), or sort ` +
          `by one of them.`,
      });
    }
  }
  return problems;
}

/** Each path binding a query's search when its contract doesn't search. */
function searchProblems(
  surface: SurfaceJson,
  sources: Sources,
  contracts: ContractSchemas,
  bound: readonly BoundPath[],
): SurfaceProblem[] {
  return bound.flatMap(({ component, prop, path }) => {
    const [, key, arg] = path.split("/");
    const source = sources.get(key);
    const query = source !== undefined && "argsOf" in source ? queryAt(source.argsOf, sources, contracts) : undefined;
    if (arg !== "search" || query?.kind !== "query" || query.search === true) return [];
    return [
      {
        code: "noSearch",
        component,
        prop,
        path,
        message:
          `${surface.id} binds ${path}, but the ${query.name} query doesn't search: add "search": true to it in its ` +
          `contract (then go tool roux generate), or drop the search.`,
      },
    ];
  });
}

/** The component that binds a path or the innermost path around it, and its prop when it binds the path itself. */
function binderOf(at: string, bound: readonly BoundPath[]): Pick<SurfaceProblem, "component" | "prop"> {
  const binder = bound
    .filter(({ path }) => at === path || at.startsWith(`${path}/`))
    .sort((a, b) => b.path.length - a.path.length)[0];
  if (binder === undefined) return {};
  return binder.path === at ? { component: binder.component, prop: binder.prop } : { component: binder.component };
}

type Comparing = { where: string; contracted: Contracted; problems: SurfaceProblem[] };

/** Compares what the surface reads (`read`) with what the contract holds (`held`) at `at`, adding each problem. */
function compare(read: JsonSchema, heldMaybeNull: JsonSchema, at: string, c: Comparing): void {
  const held = present(heldMaybeNull);
  const fields = read.properties as Record<string, JsonSchema> | undefined;
  const heldFields = held.properties as Record<string, JsonSchema> | undefined;
  if (fields !== undefined && heldFields !== undefined) {
    compareFields(read, fields, held, heldFields, at, c);
    return;
  }
  if (read.items !== undefined && held.items !== undefined) {
    compare(read.items as JsonSchema, held.items as JsonSchema, `${at}/*`, c);
    return;
  }
  const surfaceKinds = kindsOf(read);
  const contractKind = kindOf(held);
  if (surfaceKinds.length === 0 || contractKind === undefined) return;
  if (surfaceKinds.some((kind) => readable(kind, contractKind))) return;
  c.problems.push({
    code: "wrongType",
    path: at,
    message:
      `${c.where}, which holds ${contractKind} at ${at}, but the surface reads ${surfaceKinds.join(" or ")} there: ` +
      `bind a field of that type, or show it with a component that takes ${contractKind}.`,
  });
}

/** Compares each field the surface reads at `at` with the contract's field of that name. */
function compareFields(
  read: JsonSchema,
  fields: Record<string, JsonSchema>,
  held: JsonSchema,
  heldFields: Record<string, JsonSchema>,
  at: string,
  c: Comparing,
): void {
  // A field the surface reads but doesn't require (a Select option's description) may be missing.
  const required = read.required as string[] | undefined;
  for (const [name, field] of Object.entries(fields)) {
    if (heldFields[name] !== undefined) {
      compare(field, heldFields[name], `${at}/${name}`, c);
    } else if (required?.includes(name) !== false) {
      c.problems.push({
        code: "missingField",
        path: `${at}/${name}`,
        message: `${c.where}, which has no "${name}" at ${at}: it has ${c.contracted.listed ?? fieldsOf(held).join(", ")}.`,
      });
    }
  }
}

/** Each query key bound, typed by the contract's answer (a copy: the generator narrows it in place). */
export function typeFromContracts(surface: SurfaceJson, data: JsonSchema, contracts: ContractSchemas): void {
  const sources = sourcesOf(surface);
  const properties = data.properties as Record<string, JsonSchema>;
  for (const key of Object.keys(properties)) {
    const contracted = contractedOf(key, sources, contracts);
    if (contracted?.typed) properties[key] = structuredClone(contracted.schema);
  }
}

/** The generated `sources` member: each bound key's source, as its data names it, in the data's order. */
export function sourcesType(surface: SurfaceJson, data: JsonSchema): string {
  const sources = sourcesOf(surface);
  const lines = Object.keys(data.properties as Record<string, JsonSchema>).map((key) => {
    // checkData refused every bound key the data block does not name as a source, so each has one.
    const [kind, value] = Object.entries(sources.get(key) as DataSource)[0] as [string, unknown];
    return `    ${key}: { ${kind}: ${JSON.stringify(value)} };`;
  });
  return lines.length === 0 ? "  sources: Record<string, never>;" : ["  sources: {", ...lines, "  };"].join("\n");
}

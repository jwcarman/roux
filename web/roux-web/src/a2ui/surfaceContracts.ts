// A surface's data checked against the app's contracts, through its data block: every path bound under a key the
// contracts fill exists there, with a type the surface can read. A query's answer is checked field by field and types
// the key; args, a form and a draft are checked by name only (their values are the page's, typed by the surface).
import type { JsonSchema } from "@jwcarman/a2ui-surface-schema";
import { sourceOf, type ContractSchemas, type DataSource } from "./surfaceData";
import type { SurfaceProblem } from "./surfaceProblem";
import type { SurfaceJson } from "./surfaceTypes";

/** The args every paged query takes beside its own: roux's page. */
const PAGE_ARGS = ["pageIndex", "pageSize", "search", "sortBy", "sortDirection"];

/** What a key of data holds from the contracts: its schema, what to call it, and whether its types are checked. */
type Contracted = { schema: JsonSchema; what: string; typed: boolean; listed?: string };

const namesOnly = (names: readonly string[]): JsonSchema => ({
  type: "object",
  properties: Object.fromEntries(names.map((name) => [name, {}])),
});
const fieldsOf = (schema: JsonSchema): string[] =>
  Object.keys(schema.properties as Record<string, JsonSchema>).sort((a, b) => a.localeCompare(b));

/** The sources of a surface's data that are well formed, by key. */
export function sourcesOf(surface: SurfaceJson): Map<string, DataSource> {
  const sources = new Map<string, DataSource>();
  for (const [key, value] of Object.entries(surface.data ?? {})) {
    const source = sourceOf(value);
    if (source !== undefined) sources.set(key, source);
  }
  return sources;
}

/** What the contracts say a key holds, or undefined for page state and for a source naming what no contract has. */
export function contractedOf(
  key: string,
  sources: ReadonlyMap<string, DataSource>,
  contracts: ContractSchemas,
): Contracted | undefined {
  const source = sources.get(key);
  if (source === undefined) return undefined;
  const queryAt = (other: string) => {
    const named = sources.get(other);
    return named !== undefined && "query" in named
      ? { name: named.query, ...contracts.queries[named.query] }
      : undefined;
  };
  if ("query" in source) {
    const query = contracts.queries[source.query];
    return query && { schema: query.answer, what: `the ${source.query} query's answer`, typed: true };
  }
  if ("argsOf" in source) {
    const query = queryAt(source.argsOf);
    if (query?.args === undefined) return undefined;
    const own = fieldsOf(query.args);
    const page = query.kind === "query" ? PAGE_ARGS : [];
    return {
      schema: namesOnly([...own, ...page]),
      what: `the ${query.name} query's args`,
      typed: false,
      listed: own.join(", ") + (page.length > 0 ? `, and a page's ${page.join(", ")}` : ""),
    };
  }
  if ("sends" in source) {
    const command = contracts.commands[source.sends];
    return (
      command && {
        schema: namesOnly(fieldsOf(command.input)),
        what: `the ${source.sends} command's input`,
        typed: false,
      }
    );
  }
  if ("draft" in source) {
    const query = queryAt(source.draft);
    if (query?.kind !== "lookup") return undefined;
    return { schema: namesOnly(fieldsOf(query.answer)), what: `the ${query.name} lookup's record`, typed: false };
  }
  return undefined;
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
  return problems;
}

type Comparing = { where: string; contracted: Contracted; problems: SurfaceProblem[] };

/** Compares what the surface reads (`read`) with what the contract holds (`held`) at `at`, adding each problem. */
function compare(read: JsonSchema, heldMaybeNull: JsonSchema, at: string, c: Comparing): void {
  const held = present(heldMaybeNull);
  const fields = read.properties as Record<string, JsonSchema> | undefined;
  const heldFields = held.properties as Record<string, JsonSchema> | undefined;
  if (fields !== undefined) {
    // A field of any value (a JSON detail) holds whatever the surface reads.
    if (heldFields === undefined) return;
    for (const [name, field] of Object.entries(fields)) {
      if (heldFields[name] === undefined) {
        c.problems.push({
          code: "missingField",
          path: `${at}/${name}`,
          message: `${c.where}, which has no "${name}" at ${at}: it has ${c.contracted.listed ?? fieldsOf(held).join(", ")}.`,
        });
      } else {
        compare(field, heldFields[name], `${at}/${name}`, c);
      }
    }
    return;
  }
  if (read.items !== undefined && held.items !== undefined) {
    compare(read.items as JsonSchema, held.items as JsonSchema, `${at}/*`, c);
    return;
  }
  if (!c.contracted.typed) return;
  const surfaceKind = kindOf(read);
  const contractKind = kindOf(held);
  if (surfaceKind === undefined || contractKind === undefined || readable(surfaceKind, contractKind)) return;
  c.problems.push({
    code: "wrongType",
    path: at,
    message:
      `${c.where}, which holds ${contractKind} at ${at}, but the surface reads ${surfaceKind} there: ` +
      `bind a field of that type, or show it with a component that takes ${contractKind}.`,
  });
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
  const lines = Object.keys(data.properties as Record<string, JsonSchema>).flatMap((key) => {
    const source = sources.get(key);
    if (source === undefined) return [];
    const [kind, value] = Object.entries(source)[0] as [string, unknown];
    return [`    ${key}: { ${kind}: ${JSON.stringify(value)} };`];
  });
  return lines.length === 0 ? "  sources: Record<string, never>;" : ["  sources: {", ...lines, "  };"].join("\n");
}

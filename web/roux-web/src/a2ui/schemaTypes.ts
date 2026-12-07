// A surface's JSON Schema (what a2ui-surface-schema derives) written as TypeScript, for its `*.surface.gen.ts`. It
// reads the subset that library writes: objects, arrays, unions with null, enums, and roux's named types by title. A
// keyword that would change a type's shape and isn't read here throws, so a type is never written looser than its
// schema.
import type { JsonSchema } from "@jwcarman/a2ui-surface-schema";

/** roux's named types: a schema with one of these titles is written by its name (`@jwcarman/roux-web/surface`). */
const NAMED: ReadonlyMap<unknown, string> = new Map([
  ["Money", "Money"],
  ["Pagination", "Pagination"],
]);

/**
 * The names two uses of one path are told apart by: a date is written as a string, yet a path used as text in one
 * place and as a date in another is still two types.
 */
const TOLD_APART: ReadonlyMap<unknown, string> = new Map([...NAMED, ["IsoDate", "string (a yyyy-mm-dd date)"]]);

/** Keywords that change a type's shape and are not read: a schema with one is refused. */
const REFUSED = ["not", "if", "then", "else", "$ref", "patternProperties", "prefixItems", "dependentSchemas"];

const PRIMITIVE: Record<string, string> = {
  string: "string",
  number: "number",
  integer: "number",
  boolean: "boolean",
};

const KEY = /^[A-Za-z_$][\w$]*$/;

/** `schema` as a TypeScript type, nested lines indented one step past `indent`. */
export function typeOf(schema: JsonSchema, indent: string, named: ReadonlyMap<unknown, string> = NAMED): string {
  for (const keyword of REFUSED) {
    if (keyword in schema) throw new Error(`roux-surface-types can't write ${keyword} as TypeScript`);
  }
  // Two uses of one path, both required: one type if they agree, refused (naming both) if they don't.
  const all = schema.allOf as JsonSchema[] | undefined;
  if (all !== undefined) {
    const types = [...new Set(all.map((member) => typeOf(member, indent, TOLD_APART)))];
    if (types.length > 1) throw new Error(`One path is used as ${types[0]} in one place and ${types[1]} in another.`);
    return typeOf(all[0], indent, named);
  }
  const union = (schema.anyOf ?? schema.oneOf) as JsonSchema[] | undefined;
  if (union !== undefined) return unionOf(union.map((member) => typeOf(member, indent, named)));
  if (Array.isArray(schema.enum)) return unionOf(schema.enum.map((value) => JSON.stringify(value)));
  if ("const" in schema) return JSON.stringify(schema.const);
  const types = (Array.isArray(schema.type) ? schema.type : [schema.type]).filter((t) => t !== undefined) as string[];
  if (types.length === 0) return "unknown";
  const title = named.get(schema.title) ?? namedByShape(schema);
  return unionOf(types.map((type) => (type === "null" ? "null" : (title ?? shapeOf(type, schema, indent, named)))));
}

/**
 * roux's named types by their fields, for a schema that arrives untitled: an amount from a2ui-chakra, and a page's
 * pagination once a surface binds into it (a2ui-surface-schema keeps no title on a schema whose fields it merged).
 */
const NAMED_BY_FIELDS: ReadonlyMap<string, string> = new Map([
  ["currency,minorUnits", "Money"],
  ["hasNext,hasPrevious,pageIndex,pageSize,totalElementCount,totalPageCount", "Pagination"],
]);

/** The named type whose fields are exactly the schema's, or undefined. */
function namedByShape(schema: JsonSchema): string | undefined {
  const keys = Object.keys(schema.properties ?? {}).sort((a, b) => a.localeCompare(b));
  return NAMED_BY_FIELDS.get(keys.join());
}

function shapeOf(type: string, schema: JsonSchema, indent: string, named: ReadonlyMap<unknown, string>): string {
  if (type === "array") {
    const item = typeOf((schema.items ?? {}) as JsonSchema, indent, named);
    // Only a union at the top needs parentheses: an object's fields may hold unions of their own.
    return !item.startsWith("{") && item.includes(" | ") ? `(${item})[]` : `${item}[]`;
  }
  if (type === "object") return objectOf(schema, indent, named);
  return PRIMITIVE[type] ?? "unknown";
}

function objectOf(schema: JsonSchema, indent: string, named: ReadonlyMap<unknown, string>): string {
  const properties = (schema.properties ?? {}) as Record<string, JsonSchema>;
  const additional = schema.additionalProperties;
  const keys = Object.keys(properties);
  if (keys.length === 0) {
    return typeof additional === "object" && additional !== null
      ? `Record<string, ${typeOf(additional as JsonSchema, indent, named)}>`
      : "Record<string, never>";
  }
  const required = new Set((schema.required ?? []) as string[]);
  const inner = `${indent}  `;
  const lines = keys.map((key) => {
    const name = KEY.test(key) ? key : JSON.stringify(key);
    return `${inner}${name}${required.has(key) ? "" : "?"}: ${typeOf(properties[key], inner, named)};`;
  });
  return `{\n${lines.join("\n")}\n${indent}}`;
}

/** Members joined once each, in order. */
function unionOf(members: string[]): string {
  return [...new Set(members)].join(" | ");
}

/** `schema` declared as `name`: an interface for an object with fields, an empty Record for one without. */
export function declaration(name: string, schema: JsonSchema): string {
  const type = typeOf(schema, "");
  return type.startsWith("{") ? `export interface ${name} ${type}` : `export type ${name} = ${type};`;
}

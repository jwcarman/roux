// A surface's JSON Schema (what a2ui-surface-schema derives) written as TypeScript, for its `*.surface.gen.ts`. It
// reads the subset that library writes: objects, arrays, unions with null, enums, and roux's named types by title. A
// keyword that would change a type's shape and isn't read here throws, so a type is never written looser than its
// schema.
import type { JsonSchema } from "@jwcarman/a2ui-surface-schema";

/** roux's named types: a schema with one of these titles is written by its name (`@jwcarman/roux-web/surface`). */
const NAMED = new Set(["Money", "IsoDate", "Pagination"]);

/** Keywords that change a type's shape and are not read: a schema with one is refused. */
const REFUSED = ["not", "if", "then", "else", "$ref", "patternProperties", "prefixItems", "dependentSchemas"];

const PRIMITIVE: Record<string, string> = {
  string: "string",
  number: "number",
  integer: "number",
  boolean: "boolean",
  null: "null",
};

const KEY = /^[A-Za-z_$][\w$]*$/;

/** `schema` as a TypeScript type, nested lines indented one step past `indent`. */
export function typeOf(schema: JsonSchema, indent: string): string {
  for (const keyword of REFUSED) {
    if (keyword in schema) throw new Error(`roux-surface-types can't write ${keyword} as TypeScript`);
  }
  // Two uses of one path, both required: one type if they agree, refused (naming both) if they don't.
  const all = schema.allOf as JsonSchema[] | undefined;
  if (all !== undefined) {
    const [first, ...rest] = [...new Set(all.map((member) => typeOf(member, indent)))];
    if (rest.length > 0) throw new Error(`One path is used as ${first} in one place and ${rest[0]} in another.`);
    return first ?? "unknown";
  }
  const union = (schema.anyOf ?? schema.oneOf) as JsonSchema[] | undefined;
  if (union !== undefined) return unionOf(union.map((member) => typeOf(member, indent)));
  if (Array.isArray(schema.enum)) return unionOf(schema.enum.map((value) => JSON.stringify(value)));
  if ("const" in schema) return JSON.stringify(schema.const);
  const types = (Array.isArray(schema.type) ? schema.type : [schema.type]).filter((t) => t !== undefined) as string[];
  if (types.length === 0) return "unknown";
  const title = typeof schema.title === "string" && NAMED.has(schema.title) ? schema.title : moneyShaped(schema);
  return unionOf(types.map((type) => (type === "null" ? "null" : (title ?? shapeOf(type, schema, indent)))));
}

/** "Money" for an untitled amount (a2ui-chakra's): an object of just minorUnits and currency. */
function moneyShaped(schema: JsonSchema): string | undefined {
  const keys = Object.keys(schema.properties ?? {}).sort();
  return keys.join() === "currency,minorUnits" ? "Money" : undefined;
}

function shapeOf(type: string, schema: JsonSchema, indent: string): string {
  if (type === "array") {
    const item = typeOf((schema.items ?? {}) as JsonSchema, indent);
    // Only a union at the top needs parentheses: an object's fields may hold unions of their own.
    return !item.startsWith("{") && item.includes(" | ") ? `(${item})[]` : `${item}[]`;
  }
  if (type === "object") return objectOf(schema, indent);
  return PRIMITIVE[type] ?? "unknown";
}

function objectOf(schema: JsonSchema, indent: string): string {
  const properties = (schema.properties ?? {}) as Record<string, JsonSchema>;
  const additional = schema.additionalProperties;
  const keys = Object.keys(properties);
  if (keys.length === 0) {
    return typeof additional === "object" && additional !== null
      ? `Record<string, ${typeOf(additional as JsonSchema, indent)}>`
      : "Record<string, never>";
  }
  const required = new Set((schema.required ?? []) as string[]);
  const inner = `${indent}  `;
  const lines = keys.map((key) => {
    const name = KEY.test(key) ? key : JSON.stringify(key);
    return `${inner}${name}${required.has(key) ? "" : "?"}: ${typeOf(properties[key], inner)};`;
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

// Each component's `com_jwcarman_valueSchema` annotation, generated from its typed definition so it can never drift
// from it: what a path bound to each prop must hold, which a2ui-surface-schema reads to type a surface's data model. The
// readings are the ones roux's surface types have always made: a generic's records take the fields its literal props
// name, each cell typed by its record's `format` and null when empty.
import type { BindAnnotation, ComponentExtension, FieldRule, JsonSchema } from "@jwcarman/a2ui-surface-schema";
import type { ComponentDef } from "./builder";
import type { Scalar, TypeShape } from "./types";

/**
 * The value types roux's annotations name, beside surface-schema's defaults. Each `title` is the TypeScript name the
 * surface types write for it.
 */
export const ROUX_VALUE_TYPES: Record<string, JsonSchema> = {
  money: {
    title: "Money",
    type: "object",
    properties: { minorUnits: { type: "integer" }, currency: { type: "string" } },
    required: ["minorUnits", "currency"],
  },
  date: { title: "IsoDate", type: "string", format: "date" },
  page: {
    type: "object",
    properties: {
      data: { type: "array", items: { $record: true } },
      // Its fields, as the Pagination type in surface/values.ts has them, so a surface can bind into it (a page's
      // total in a Stat or a formatString); it is still written by name.
      pagination: {
        title: "Pagination",
        type: "object",
        properties: {
          pageIndex: { type: "integer" },
          pageSize: { type: "integer" },
          totalElementCount: { type: "integer" },
          totalPageCount: { type: "integer" },
          hasNext: { type: "boolean" },
          hasPrevious: { type: "boolean" },
        },
        required: ["pageIndex", "pageSize", "totalElementCount", "totalPageCount", "hasNext", "hasPrevious"],
      },
    },
    required: ["data", "pagination"],
  },
};

/** Each scalar as the value type it is: a phone is text, as an id is. */
const SCALAR_TYPE: Record<Scalar, string> = {
  text: "text",
  email: "text",
  url: "text",
  phone: "text",
  id: "text",
  time: "text",
  date: "date",
  number: "number",
  integer: "integer",
  boolean: "boolean",
  money: "money",
};

/** A cell's type by its record's format; any other format (badge, time, moment) shows text. */
const CELL_CASES = { date: "date", number: "number", money: "money", list: "textList", boolean: "boolean" };

/** The annotation for `def`, or undefined when it binds nothing. */
export function valueSchemaOf(def: ComponentDef): ComponentExtension | undefined {
  const binds: Record<string, BindAnnotation> = {};
  for (const [name, prop] of Object.entries(def.props)) {
    if (prop.kind === "bindable") binds[name] = bindOf(prop.type, def);
  }
  return Object.keys(binds).length === 0 ? undefined : { binds };
}

function bindOf(type: TypeShape, def: ComponentDef): BindAnnotation {
  switch (type.kind) {
    case "optional":
      return bindOf(type.of, def);
    case "nullable":
      return { type: SCALAR_TYPE[type.of.scalar], nullable: true };
    case "list":
      return records("page", type.of, def);
    case "array":
      return type.of.kind === "param" ? records("array", type.of, def) : { type: schemaOf(type) };
    case "param": {
      const fields = fieldsOf(type.name, def);
      if (fields.length > 0) return { container: "one", fields };
      // A parameter no field names takes its component's format: a Stat is money or a number.
      return { select: "/format", cases: { money: "money" }, default: "number" };
    }
    case "scalar":
      return { type: SCALAR_TYPE[type.scalar] };
    case "oneOf":
    case "fieldOf":
      return { type: "text" };
    default:
      return { type: schemaOf(type) };
  }
}

function records(container: string, of: TypeShape, def: ComponentDef): BindAnnotation {
  return { container, fields: of.kind === "param" ? fieldsOf(of.name, def) : [] };
}

/** A non-generic type as JSON Schema: a one-of and a field's name are text, as the surface types read them. */
function schemaOf(type: TypeShape): JsonSchema {
  switch (type.kind) {
    case "scalar":
      return type.scalar === "money" || type.scalar === "date"
        ? ROUX_VALUE_TYPES[type.scalar]
        : SCALAR_SCHEMA[SCALAR_TYPE[type.scalar]];
    case "nullable":
      return { anyOf: [schemaOf(type.of), { type: "null" }] };
    case "optional":
      return schemaOf(type.of);
    case "record":
      return {
        type: "object",
        properties: Object.fromEntries(Object.entries(type.fields).map(([k, f]) => [k, schemaOf(f)])),
        required: Object.keys(type.fields),
      };
    case "map":
      return { type: "object", additionalProperties: schemaOf(type.of) };
    case "array":
      return { type: "array", items: schemaOf(type.of) };
    case "options":
      return {
        type: "array",
        items: {
          type: "object",
          properties: { value: { type: "string" }, label: { type: "string" } },
          required: ["value", "label"],
        },
      };
    default:
      return { type: "string" };
  }
}

const SCALAR_SCHEMA: Record<string, JsonSchema> = {
  text: { type: "string" },
  number: { type: "number" },
  integer: { type: "integer" },
  boolean: { type: "boolean" },
};

/** How a field the walk meets is typed: by its record's format (pointers to try), as text, or not at all. */
type Cell = string[] | "text" | undefined;

/** The fields `param`'s records must have: each `fieldOf(param)` a literal prop names, at its pointer. */
function fieldsOf(param: string, def: ComponentDef): FieldRule[] {
  const fields: FieldRule[] = [];
  const componentFormat = def.props.format?.kind === "literal" ? ["/format"] : [];
  const walk = (type: TypeShape, at: string, cell: Cell): void => {
    switch (type.kind) {
      case "fieldOf":
        if (type.param === param) fields.push({ name: at, ...fieldType(type.holds, cell) });
        return;
      case "array":
      case "map":
        walk(type.of, `${at}/*`, undefined);
        return;
      case "optional":
        walk(type.of, at, cell);
        return;
      case "record": {
        // A record with no format of its own takes its component's (a BarChart's series take the chart's).
        const own = "format" in type.fields ? [`${at}/format`, ...componentFormat] : componentFormat;
        const recordCell: Cell = own.length > 0 ? own : "text";
        for (const [name, field] of Object.entries(type.fields)) walk(field, `${at}/${name}`, recordCell);
        return;
      }
      default:
    }
  };
  for (const [name, prop] of Object.entries(def.props)) {
    if (prop.kind === "literal") walk(prop.type, `/${name}`, undefined);
  }
  return fields;
}

/**
 * A field named for what it holds is that (a row action's `when`, a yes or no); text a record may lack (a detail) may
 * be null. A cell is typed by its record's format and null when empty. A field only named (a link's param, an
 * action's context) is typed by its other uses.
 */
function fieldType(holds: Scalar | undefined, cell: Cell): Omit<FieldRule, "name"> {
  if (holds !== undefined) return holds === "text" ? { type: "text", nullable: true } : { type: SCALAR_TYPE[holds] };
  if (cell === "text") return { type: "text", nullable: true };
  if (cell !== undefined) {
    return { select: cell.length === 1 ? cell[0] : cell, cases: CELL_CASES, default: "text", nullable: true };
  }
  return {};
}

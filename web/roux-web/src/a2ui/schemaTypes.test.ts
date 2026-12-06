import { describe, expect, it } from "vitest";
import { declaration, typeOf } from "./schemaTypes";

describe("typeOf", () => {
  it("writes JSON's scalars as TypeScript's", () => {
    expect(typeOf({ type: "string" }, "")).toBe("string");
    expect(typeOf({ type: "integer" }, "")).toBe("number");
    expect(typeOf({ type: "number", minimum: 0 }, "")).toBe("number");
    expect(typeOf({ type: "boolean" }, "")).toBe("boolean");
  });

  it("writes a nullable type as a union with null", () => {
    expect(typeOf({ type: ["string", "null"] }, "")).toBe("string | null");
    expect(typeOf({ anyOf: [{ type: "number" }, { type: "null" }] }, "")).toBe("number | null");
  });

  it("names roux's types by their title, null kept", () => {
    const money = { title: "Money", type: "object", properties: { minorUnits: { type: "integer" } } };
    expect(typeOf(money, "")).toBe("Money");
    expect(typeOf({ ...money, type: ["object", "null"] }, "")).toBe("Money | null");
    expect(typeOf({ title: "IsoDate", type: "string", format: "date" }, "")).toBe("IsoDate");
    expect(typeOf({ title: "Pagination", type: "object" }, "")).toBe("Pagination");
  });

  it("names a type by its title only when it is one of roux's", () => {
    expect(typeOf({ title: "Invoice", type: "string" }, "")).toBe("string");
    expect(typeOf({ type: "string" }, "")).toBe("string");
  });

  it("writes an object's fields in the schema's order, one missing from required optional", () => {
    const schema = {
      type: "object",
      properties: { b: { type: "number" }, a: { type: "string" }, "two words": { type: "boolean" } },
      required: ["b", "two words"],
    };
    expect(typeOf(schema, "")).toBe('{\n  b: number;\n  a?: string;\n  "two words": boolean;\n}');
  });

  it("writes what a schema leaves open as unknown, and an object requiring nothing as all optional", () => {
    expect(typeOf({ type: "array" }, "")).toBe("unknown[]");
    expect(typeOf({ type: "symbol" }, "")).toBe("unknown");
    expect(typeOf({ type: "object", properties: { a: { type: "string" } } }, "")).toBe("{\n  a?: string;\n}");
  });

  it("writes an array of objects indented under its key", () => {
    const schema = {
      type: "object",
      properties: {
        rows: {
          type: "array",
          items: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
        },
      },
      required: ["rows"],
    };
    expect(typeOf(schema, "")).toBe("{\n  rows: {\n    id: string;\n  }[];\n}");
  });

  it("parenthesises a union an array holds", () => {
    expect(typeOf({ type: "array", items: { type: ["string", "null"] } }, "")).toBe("(string | null)[]");
  });

  it("writes an enum or a const as literals", () => {
    expect(typeOf({ enum: ["ASC", "DESC"] }, "")).toBe('"ASC" | "DESC"');
    expect(typeOf({ const: 3 }, "")).toBe("3");
  });

  it("writes a map as a Record, an object with no fields as an empty Record, and anything as unknown", () => {
    expect(typeOf({ type: "object", additionalProperties: { type: "number" } }, "")).toBe("Record<string, number>");
    expect(typeOf({ type: "object", properties: {} }, "")).toBe("Record<string, never>");
    expect(typeOf({}, "")).toBe("unknown");
    expect(typeOf({ type: "object", additionalProperties: null }, "")).toBe("Record<string, never>");
  });

  it("refuses a keyword that changes a type's shape, naming it", () => {
    expect(() => typeOf({ not: { type: "string" } }, "")).toThrow("roux-surface-types can't write not as TypeScript");
    expect(() => typeOf({ if: {} }, "")).toThrow("can't write if");
  });

  it.each(["not", "if", "then", "else", "$ref", "patternProperties", "prefixItems", "dependentSchemas"])(
    "refuses %s",
    (keyword) => {
      expect(() => typeOf({ type: "string", [keyword]: {} }, "")).toThrow(
        `roux-surface-types can't write ${keyword} as TypeScript`,
      );
    },
  );
});

describe("declaration", () => {
  it("declares an object as an interface, an empty one as an empty Record", () => {
    const schema = { type: "object", properties: { a: { type: "string" } }, required: ["a"] };
    expect(declaration("Data", schema)).toBe("export interface Data {\n  a: string;\n}");
    expect(declaration("Events", { type: "object", properties: {} })).toBe(
      "export type Events = Record<string, never>;",
    );
  });
});

describe("an array of objects whose fields are unions", () => {
  it("needs no parentheses", () => {
    const row = { type: "object", properties: { a: { type: ["string", "null"] } }, required: ["a"] };
    expect(typeOf({ type: "array", items: row }, "")).toBe("{\n  a: string | null;\n}[]");
  });
});

describe("two uses of one path (allOf)", () => {
  it("are one type when they agree, and refused naming both when they don't", () => {
    expect(typeOf({ allOf: [{ type: "string" }, { type: "string" }] }, "")).toBe("string");
    expect(() => typeOf({ allOf: [{ type: "string" }, { type: "number" }] }, "")).toThrow(
      "One path is used as string in one place and number in another.",
    );
  });
});

describe("an amount without a title", () => {
  it("is Money when it holds just minorUnits and currency", () => {
    const amount = {
      type: "object",
      properties: { minorUnits: { type: "integer" }, currency: { type: "string", pattern: "^[A-Z]{3}$" } },
      required: ["minorUnits", "currency"],
    };
    expect(typeOf(amount, "")).toBe("Money");
    expect(typeOf({ ...amount, type: ["object", "null"] }, "")).toBe("Money | null");
    const more = { ...amount, properties: { ...amount.properties, note: { type: "string" } } };
    expect(typeOf(more, "")).not.toBe("Money");
  });
});

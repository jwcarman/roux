import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { SurfaceJson } from "../a2ui/surfaceTypes";
import { integer, money, text, time } from "../form/rules";
import { setOrganization, testOrganization } from "../organization";
import type { Wiring } from "./bind";
import { asText, FormRules, formRulesOf } from "./formRules";
import itemsSurface from "./testdata/items.surface.json";
import { commandSchemas, contract } from "./testdata/items.contract";

const wiringWith = (events: Wiring["events"]): Wiring => ({
  contract,
  ports: [],
  urls: [],
  params: [],
  drafts: [],
  initial: {},
  events,
});
const toAdd = { command: "addItem", build: (c: Record<string, unknown>) => c, onSuccess: [] };

beforeEach(() => setOrganization(testOrganization()));

describe("FormRules", () => {
  it("shows what a rule says, by the field's path: required, and a longest text", () => {
    const rules = new FormRules(
      new Map<string, z.core.$ZodType>([
        ["/draft/title", text().max(5)],
        ["/draft/notes", text().optional()],
        ["/draft/plain", z.string()],
      ]),
    );
    expect(rules.rulesFor("/draft/title")).toMatchObject({ required: true, maxLength: 5 });
    expect(rules.rulesFor("/draft/notes")).toMatchObject({ required: false, maxLength: undefined });
    // Not one of roux's rules: shown as required, as checkForms reads it.
    expect(rules.rulesFor("/draft/plain")).toMatchObject({ required: true });
    expect(rules.rulesFor("/draft/nothing")).toBeUndefined();
  });

  it("checks a value as a page's field holds it, so a surface says what a page form says", () => {
    const rules = new FormRules(
      new Map<string, z.core.$ZodType>([
        ["/t", text().max(3)],
        ["/n", integer()],
        ["/m", money().positive()],
        ["/at", time()],
      ]),
    );
    const check = (path: string, value: unknown) => rules.rulesFor(path)?.validate?.(value);
    expect(check("/t", " ")).toBe("Must not be blank");
    expect(check("/t", "abcd")).toBe("Must be between 1 and 3 characters");
    expect(check("/t", undefined)).toBe(check("/t", ""));
    expect(check("/t", "abc")).toBeUndefined();
    expect(check("/n", 2)).toBeUndefined();
    expect(check("/n", null)).toBe(check("/n", undefined));
    expect(check("/m", { minorUnits: 15000, currency: "USD" })).toBeUndefined();
    expect(check("/m", { minorUnits: 0, currency: "USD" })).toBe("Must be more than 0");
    expect(check("/at", "09:30:00")).toBeUndefined();
  });

  it("names each of a submit's paths whose value breaks its rule, and checks no other field", () => {
    const rules = new FormRules(
      new Map<string, z.core.$ZodType>([
        ["/draft/title", text().max(5)],
        ["/draft/notes", text().optional()],
        ["/other/title", text()],
      ]),
    );
    const values: Record<string, unknown> = { "/draft/title": "", "/draft/notes": "fine", "/other/title": "" };
    const read = (path: string) => values[path];
    expect(rules.brokenOf(["/draft/title", "/draft/notes", "/draft/unruled"], read)).toEqual({
      "/draft/title": "Must not be blank",
    });
    expect(rules.brokenOf([], read)).toEqual({});
  });

  it("tells its readers when the server's messages change, until they stop reading", () => {
    const rules = new FormRules();
    const told = vi.fn<() => void>();
    const stop = rules.subscribe(told);

    rules.setErrors({ "/draft/title": "Taken", "/draft/notes": "Too long" });
    expect(rules.errorsNow()).toEqual({ "/draft/title": "Taken", "/draft/notes": "Too long" });
    expect(told).toHaveBeenCalledTimes(1);

    rules.clearError("/draft/day");
    expect(told).toHaveBeenCalledTimes(1);
    rules.clearError("/draft/title");
    expect(rules.errorsNow()).toEqual({ "/draft/notes": "Too long" });
    expect(told).toHaveBeenCalledTimes(2);

    stop();
    rules.setErrors({ "/draft/title": "Taken" });
    expect(told).toHaveBeenCalledTimes(2);
  });
});

describe("asText", () => {
  it("holds a value as a page's field does, by the rule's kind", () => {
    expect(asText("money", { minorUnits: 15000, currency: "USD" })).toBe("150.00");
    expect(asText("money", null)).toBe("");
    expect(asText("number", 3)).toBe(3);
    expect(asText("number", null)).toBeUndefined();
    expect(asText("time", "14:30:00")).toBe("14:30");
    expect(asText("time", null)).toBe("");
    expect(asText("time", undefined)).toBe("");
    expect(asText("text", undefined)).toBe("");
    expect(asText("boolean", undefined)).toBe(false);
    expect(asText("list", undefined)).toEqual([]);
    expect(asText(undefined, { any: 1 })).toEqual({ any: 1 });
  });
});

describe("formRulesOf", () => {
  const surface = itemsSurface as SurfaceJson;

  it("gives each field of a bound submit its input's rule, by its path, and a filter's fields none", () => {
    const rules = formRulesOf(surface, wiringWith({ addItem: toAdd }));
    const title = rules.rulesFor("/draft/title");
    expect(title?.required).toBe(true);
    expect(title?.validate?.("")).toBe(z.safeParse(commandSchemas.addItem.shape.title, "").error?.issues[0].message);
    expect(rules.rulesFor("/draft/day")).toBeDefined();
    expect(rules.rulesFor("/itemsArgs/search")).toBeUndefined();
  });

  it("gives no rules to the fields of a submit left for later or bound to a page", () => {
    expect(formRulesOf(surface, wiringWith({})).rulesFor("/draft/title")).toBeUndefined();
    expect(formRulesOf(surface, wiringWith({ addItem: { navigate: "/" } })).rulesFor("/draft/title")).toBeUndefined();
  });
});

import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { SurfaceJson } from "../a2ui/surfaceTypes";
import itemsSurface from "../a2ui/testdata/items.surface.json";
import { text } from "../form/rules";
import type { Wiring } from "./bind";
import { FormRules, formRulesOf } from "./formRules";
import { commandSchemas, contract } from "./testdata/items.contract";

const wiringWith = (events: Wiring["events"]): Wiring => ({
  contract,
  ports: [],
  urls: [],
  drafts: [],
  initial: {},
  events,
});
const toAdd = { command: "addItem", build: (c: Record<string, unknown>) => c, onSuccess: [] };

describe("FormRules", () => {
  it("shows what a rule says: required, and a longest text", () => {
    const rules = new FormRules(
      new Map<string, z.core.$ZodType>([
        ["title", text().max(5)],
        ["notes", text().optional()],
        ["plain", z.string()],
      ]),
    );
    expect(rules.ruleOf("title")).toMatchObject({ required: true, maxLength: 5 });
    expect(rules.ruleOf("notes")).toMatchObject({ required: false, maxLength: undefined });
    // Not one of roux's rules: shown as required, as checkForms reads it.
    expect(rules.ruleOf("plain")).toMatchObject({ required: true });
    expect(rules.ruleOf("nothing")).toBeUndefined();
  });

  it("names the first problem with a value, and none for a field with no rule", () => {
    const rules = new FormRules(new Map([["title", text().max(3)]]));
    expect(rules.problemOf("title", " ")).toBe("Must not be blank");
    expect(rules.problemOf("title", "abcd")).toBe("Must be between 1 and 3 characters");
    expect(rules.problemOf("title", "abc")).toBeUndefined();
    expect(rules.problemOf("search", "")).toBeUndefined();
  });

  it("tells its readers when the server's messages change, until they stop reading", () => {
    const rules = new FormRules();
    const told = vi.fn<() => void>();
    const stop = rules.subscribe(told);

    rules.setErrors(new Map([["title", "Taken"]]));
    expect(rules.errorOf("title")).toBe("Taken");
    expect(told).toHaveBeenCalledTimes(1);

    rules.clearError("day");
    expect(told).toHaveBeenCalledTimes(1);
    rules.clearError("title");
    expect(rules.errorOf("title")).toBeUndefined();
    expect(told).toHaveBeenCalledTimes(2);

    stop();
    rules.setErrors(new Map([["title", "Taken"]]));
    expect(told).toHaveBeenCalledTimes(2);
  });
});

describe("formRulesOf", () => {
  const surface = itemsSurface as SurfaceJson;

  it("gives each field of a bound submit its input's rule, and a filter's fields none", () => {
    const rules = formRulesOf(surface, wiringWith({ addItem: toAdd }));
    expect(rules.ruleOf("draftTitle")?.rule).toBe(commandSchemas.addItem.shape.title);
    expect(rules.ruleOf("draftDay")?.rule).toBe(commandSchemas.addItem.shape.day);
    expect(rules.ruleOf("search")).toBeUndefined();
  });

  it("gives no rules to the fields of a submit left for later or bound to a page", () => {
    expect(formRulesOf(surface, wiringWith({})).ruleOf("draftTitle")).toBeUndefined();
    expect(formRulesOf(surface, wiringWith({ addItem: { navigate: "/" } })).ruleOf("draftTitle")).toBeUndefined();
  });
});

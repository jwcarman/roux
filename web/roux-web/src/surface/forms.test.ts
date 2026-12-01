import { describe, expect, it } from "vitest";
import type { SurfaceComponent, SurfaceJson } from "../a2ui/surfaceTypes";
import itemsSurface from "../a2ui/testdata/items.surface.json";
import { z } from "zod";
import { boolean, date, integer, list, id, moment, money, number, oneOf, text, time } from "../form/rules";
import { checkForms, fieldsOfSubmits, formsOf } from "./forms";
import type { Wiring } from "./bind";
import { commandSchemas, contract } from "./testdata/items.contract";

const title = { id: "title", component: "InputField", label: "Title", value: { "@path": "/draft/title" } };
const day = { id: "day", component: "InputField", label: "Day", type: "date", value: { "@path": "/draft/day" } };
const add = (context: Record<string, unknown>, more: Record<string, unknown> = {}) => ({
  id: "add",
  component: "Button",
  label: "Add",
  action: { event: { name: "addItem", context } },
  ...more,
});
const BOTH = { title: { "@path": "/draft/title" }, day: { "@path": "/draft/day" } };

function surface(...components: Record<string, unknown>[]): SurfaceJson {
  const ids = components.map((c) => c.id as string);
  return {
    id: "test",
    components: [
      { id: "root", component: "Column", children: ["form"] },
      { id: "form", component: "Form", children: ids },
      ...(components as SurfaceComponent[]),
    ],
  };
}

function wiring(
  build: (context: Record<string, unknown>, route: Readonly<Record<string, string>>) => unknown = (c) => c,
  bound = true,
): Wiring {
  return {
    contract,
    ports: [],
    urls: [],
    drafts: [],
    initial: {},
    events: bound ? { addItem: { command: "addItem", build, onSuccess: [] } } : { addItem: { navigate: "/" } },
  };
}

describe("formsOf", () => {
  it("finds each Form's submit and fields", () => {
    const forms = formsOf(itemsSurface);
    const addForm = forms.find((f) => f.formId === "addForm");
    expect(addForm?.submit).toEqual({
      buttonId: "add",
      event: "addItem",
      inputs: new Map([
        ["title", "/draft/title"],
        ["day", "/draft/day"],
      ]),
    });
    expect(addForm?.fields.map((f) => [f.componentId, f.kind, f.path])).toEqual([
      ["draftTitle", "InputField", "/draft/title"],
      ["draftDay", "InputField", "/draft/day"],
    ]);
  });

  it("finds a Form with no solid Button: a filter, with no submit", () => {
    const filter = formsOf(itemsSurface).find((f) => f.formId === "filterForm");
    expect(filter?.submit).toBeUndefined();
    expect(filter?.fields.map((f) => f.componentId)).toEqual(["search", "when", "status", "assignee"]);
  });

  it("looks inside a Row in the Form, and skips an outline Button and a literal context entry", () => {
    const forms = formsOf({
      id: "t",
      components: [
        { id: "form", component: "Form", children: ["row"] },
        { id: "row", component: "Row", children: ["title", "cancel", "add"] },
        title,
        {
          id: "cancel",
          component: "Button",
          label: "Cancel",
          variant: "outline",
          action: { event: { name: "cancel" } },
        },
        add({ title: { "@path": "/draft/title" }, day: "2026-11-30", notes: null }),
      ] as SurfaceComponent[],
    });
    expect(forms).toEqual([
      {
        formId: "form",
        submit: { buttonId: "add", event: "addItem", inputs: new Map([["title", "/draft/title"]]) },
        fields: [{ componentId: "title", kind: "InputField", path: "/draft/title" }],
      },
    ]);
  });

  it("reads a submit whose event carries nothing as sending no inputs", () => {
    const bare = { id: "add", component: "Button", label: "Add", action: { event: { name: "addItem" } } };
    expect(formsOf(surface(title, bare))[0].submit).toEqual({ buttonId: "add", event: "addItem", inputs: new Map() });
  });
});

describe("fieldsOfSubmits", () => {
  it("maps each submit's inputs to the fields that send them; a filter has no submit", () => {
    expect(fieldsOfSubmits(itemsSurface)).toEqual(
      new Map([
        [
          "addItem",
          new Map([
            ["title", "draftTitle"],
            ["day", "draftDay"],
          ]),
        ],
      ]),
    );
  });

  it("leaves out an input sent from a path no field holds", () => {
    const fromData = add({ title: { "@path": "/draft/title" }, day: { "@path": "/today" } });
    expect(fieldsOfSubmits(surface(title, fromData)).get("addItem")).toEqual(new Map([["title", "title"]]));
  });

  it("skips a child id the surface lacks, and a template's children", () => {
    const forms = formsOf({
      id: "t",
      components: [
        { id: "form", component: "Form", children: ["gone", "title", "list"] },
        title,
        { id: "list", component: "Column", children: { path: "/rows", componentId: "title" } },
      ] as SurfaceComponent[],
    });
    expect(forms[0].fields.map((f) => f.componentId)).toEqual(["title"]);
  });
});

describe("checkForms", () => {
  it("passes a Form whose submit sends every field to its command", () => {
    expect(() => checkForms(surface(title, day, add(BOTH)), wiring())).not.toThrow();
    expect(() => checkForms(itemsSurface, wiring())).not.toThrow();
  });

  it.each(["required", "@checks", "serverError"])("refuses a field's %s: rules come from the contract", (prop) => {
    expect(() => checkForms(surface({ ...title, [prop]: true }, day, add(BOTH)), wiring())).toThrow(
      `InputField "title": "${prop}" is gone: a field's rules come from its command's input in the contract`,
    );
  });

  it("refuses a SelectField's serverError too, in or out of a Form", () => {
    const select = { id: "pick", component: "SelectField", label: "Pick", serverError: { "@path": "/e" } };
    expect(() => checkForms({ id: "t", components: [select] as SurfaceComponent[] }, wiring())).toThrow(
      `SelectField "pick": "serverError" is gone: a field's rules come from its command's input in the contract`,
    );
  });

  // A surface field holds text: it fills an input whose rule reads text, and refuses one it never could.
  const takes = (rule: z.core.$ZodType): Wiring => ({
    ...wiring(),
    contract: {
      ...contract,
      commands: { addItem: { emits: ["ItemAdded"], input: z.object({ title: rule, day: date() }) } },
    },
  });

  it.each([
    ["text", text().max(9)],
    ["date", date()],
    ["time", time().optional()],
    ["choice", oneOf(["a", "b"])],
    ["id", id()],
  ])("passes a field sent as a %s input", (_, rule) => {
    expect(() => checkForms(surface(title, day, add(BOTH)), takes(rule))).not.toThrow();
  });

  it.each([
    ["a number", integer(), "NumberField"],
    ["a number", number().optional(), "NumberField"],
    ["a yes or no", boolean(), "CheckboxField"],
    ["an amount of money", money(), "MoneyField"],
    ["a moment", moment().optional(), "DateTimeField"],
  ])("refuses a text field sent as %s input, naming the field to draw", (kind, rule, draw) => {
    expect(() => checkForms(surface(title, day, add(BOTH)), takes(rule))).toThrow(
      `InputField "title": addItem's "title" is ${kind}, which a field's text can't fill; draw a ${draw} for it`,
    );
  });

  const estimate = { ...title, component: "NumberField" };
  const done = { ...title, component: "CheckboxField" };

  it.each([
    ["an integer", estimate, integer()],
    ["an optional number", estimate, number().optional()],
    ["a yes or no", done, boolean()],
  ])("passes a NumberField or CheckboxField sent as %s input", (_, field, rule) => {
    expect(() => checkForms(surface(field, day, add(BOTH)), takes(rule))).not.toThrow();
  });

  it.each([
    ["text", text().max(9)],
    ["a yes or no", boolean()],
  ])("refuses a NumberField sent as %s input", (kind, rule) => {
    expect(() => checkForms(surface(estimate, day, add(BOTH)), takes(rule))).toThrow(
      `NumberField "title": addItem's "title" is ${kind}, which a NumberField can't fill; it sends a number (integer or number in the contract)`,
    );
  });

  it.each([
    ["text", text().max(9)],
    ["a number", integer()],
  ])("refuses a CheckboxField sent as %s input", (kind, rule) => {
    expect(() => checkForms(surface(done, day, add(BOTH)), takes(rule))).toThrow(
      `CheckboxField "title": addItem's "title" is ${kind}, which a CheckboxField can't fill; it sends a yes or no (boolean in the contract)`,
    );
  });

  const price = { ...title, component: "MoneyField" };
  const when = { ...title, component: "DateTimeField" };

  it.each([
    ["an amount of money", price, money()],
    ["an optional amount", price, money().optional()],
    ["a moment", when, moment()],
    ["an optional moment", when, moment().optional()],
  ])("passes a MoneyField or DateTimeField sent as %s input", (_, field, rule) => {
    expect(() => checkForms(surface(field, day, add(BOTH)), takes(rule))).not.toThrow();
  });

  it.each([
    ["text", text().max(9)],
    ["a number", integer()],
  ])("refuses a MoneyField sent as %s input", (kind, rule) => {
    expect(() => checkForms(surface(price, day, add(BOTH)), takes(rule))).toThrow(
      `MoneyField "title": addItem's "title" is ${kind}, which a MoneyField can't fill; it sends an amount of money (money in the contract)`,
    );
  });

  it.each([
    ["text", text().max(9)],
    ["a date", date()],
  ])("refuses a DateTimeField sent as %s input", (kind, rule) => {
    expect(() => checkForms(surface(when, day, add(BOTH)), takes(rule))).toThrow(
      `DateTimeField "title": addItem's "title" is ${kind}, which a DateTimeField can't fill; it sends a moment (moment in the contract)`,
    );
  });

  const people = {
    id: "people",
    component: "MultiSelectField",
    label: "People",
    value: { "@path": "/draft/people" },
    options: [],
  };
  const SENDS_PEOPLE = { ...BOTH, people: { "@path": "/draft/people" } };
  const takesPeople = (rule: z.core.$ZodType): Wiring => ({
    ...wiring(),
    contract: {
      ...contract,
      commands: {
        addItem: { emits: ["ItemAdded"], input: z.object({ title: text().max(9), day: date(), people: rule }) },
      },
    },
  });

  it("passes a MultiSelectField sent as a list input", () => {
    expect(() => checkForms(surface(title, day, people, add(SENDS_PEOPLE)), takesPeople(list(id())))).not.toThrow();
  });

  it("refuses a text field sent as a list input, naming the field to draw", () => {
    const tags = { ...title, value: { "@path": "/draft/people" } };
    const sends = add({ title: { "@path": "/draft/people" }, day: { "@path": "/draft/day" } });
    expect(() => checkForms(surface(tags, day, sends), takes(list(id())))).toThrow(
      `InputField "title": addItem's "title" is a list, which a field's text can't fill; draw a MultiSelectField for it`,
    );
  });

  it.each([
    ["text", text().max(9)],
    ["a date", date()],
    ["a time", time()],
    ["a choice", oneOf(["a", "b"])],
  ])("refuses a MultiSelectField sent as %s input", (kind, rule) => {
    expect(() => checkForms(surface(title, day, people, add(SENDS_PEOPLE)), takesPeople(rule))).toThrow(
      `MultiSelectField "people": addItem's "people" is ${kind}, which a MultiSelectField can't fill; it sends a list (id[] in the contract)`,
    );
  });

  it("passes a number the submit sends from the data, not from a field", () => {
    const wired: Wiring = {
      ...wiring(),
      contract: {
        ...contract,
        commands: {
          addItem: { emits: ["ItemAdded"], input: z.object({ title: text().max(9), day: date(), guests: integer() }) },
        },
      },
    };
    const sendsGuests = add({ ...BOTH, guests: { "@path": "/page/guests" } });
    expect(() => checkForms(surface(title, day, sendsGuests), wired)).not.toThrow();
  });

  it("passes a field that edits what a local's first value leaves out: the field sets it", () => {
    const wired: Wiring = { ...wiring(), initial: { draft: {} } };
    expect(() => checkForms(surface(title, day, add(BOTH)), wired)).not.toThrow();
  });

  it("refuses a submit that sends a path deeper than a local's first value holds, naming what to add", () => {
    const wired: Wiring = {
      ...wiring(),
      initial: { draft: {}, page: {} },
      contract: {
        ...contract,
        commands: {
          addItem: { emits: ["ItemAdded"], input: z.object({ title: text().max(9), day: date(), guests: integer() }) },
        },
      },
    };
    const sendsGuests = add({ ...BOTH, guests: { "@path": "/page/stats/guests" } });
    expect(() => checkForms(surface(title, day, sendsGuests), wired)).toThrow(
      'Button "add" sends /page/stats/guests, which local(...) never sets and no field edits: add guests to its first ' +
        "value, or make the draft a copy of a record with draft(...)",
    );
  });

  it("trusts an input whose schema is not one of roux's rules", () => {
    expect(() => checkForms(surface(title, day, add(BOTH)), takes(z.string()))).not.toThrow();
  });

  it("refuses a submit not bound to a command", () => {
    expect(() => checkForms(surface(title, day, add(BOTH)), wiring(undefined, false))).toThrow(
      `Form "form": its submit "addItem" is not bound to a command; bind it with command(...)`,
    );
  });

  it("passes a Form whose submit is left for later with none()", () => {
    const unbound = { ...wiring(), events: {} };
    expect(() => checkForms(surface(title, day, add(BOTH)), unbound)).not.toThrow();
  });

  it("refuses a field its submit does not send", () => {
    expect(() => checkForms(surface(title, day, add({ title: { "@path": "/draft/title" } })), wiring())).toThrow(
      `InputField "day": no submit of its Form sends /draft/day; add it to the submit's context, or move the field out of the Form`,
    );
  });

  it("refuses two fields on one path", () => {
    const again = { ...day, id: "day2" };
    expect(() => checkForms(surface(title, day, again, add(BOTH)), wiring())).toThrow(
      `InputField "day" and InputField "day2" are both bound to /draft/day; a path is one field's`,
    );
  });

  it("refuses an input the command does not take", () => {
    const extra = { ...BOTH, colour: { "@path": "/draft/colour" } };
    expect(() => checkForms(surface(title, day, add(extra)), wiring())).toThrow(
      `Form "form": its submit sends "colour", which addItem does not take`,
    );
  });

  it("refuses a submit missing a required input", () => {
    expect(() => checkForms(surface(title, add({ title: { "@path": "/draft/title" } })), wiring())).toThrow(
      `Form "form": addItem needs "day"; add it to the submit's context`,
    );
  });

  it("refuses a field whose value is not bound to a path", () => {
    const literal = { ...title, value: "Milk" };
    expect(() => checkForms(surface(literal, day, add(BOTH)), wiring())).toThrow(
      `InputField "title": its value is not bound to a path; bind it with { "@path": "/..." }`,
    );
  });

  it("trusts a build that cannot run without values: what it adds is not known", () => {
    const reads = (c: Record<string, unknown>) => ({ ...c, day: (c.title as string).trim() });
    expect(() => checkForms(surface(title, add({ title: { "@path": "/draft/title" } })), wiring(reads))).not.toThrow();
  });

  it("reads an input whose schema is not one of roux's rules as required", () => {
    const strict = {
      ...wiring(),
      contract: {
        ...contract,
        commands: { addItem: { emits: [], input: z.object({ title: text(), day: date(), code: z.string() }) } },
      },
    };
    expect(() => checkForms(surface(title, day, add(BOTH)), strict)).toThrow(
      `Form "form": addItem needs "code"; add it to the submit's context`,
    );
  });

  it("checks a build that reads the route as any other: an input it leaves out is still needed", () => {
    const build = (c: Record<string, unknown>, route: Readonly<Record<string, string>>) => ({ ...c, note: route.day });
    expect(() => checkForms(surface(title, add({ title: { "@path": "/draft/title" } })), wiring(build))).toThrow(
      `Form "form": addItem needs "day"; add it to the submit's context`,
    );
  });

  it("lets the binding's build add an input", () => {
    const build = (c: Record<string, unknown>) => ({ ...c, day: "2026-11-30" });
    expect(() => checkForms(surface(title, add({ title: { "@path": "/draft/title" } })), wiring(build))).not.toThrow();
  });

  it("names the schema it read: the contract's", () => {
    expect(contract.commands.addItem.input).toBe(commandSchemas.addItem);
  });
});

import { describe, expect, it } from "vitest";
import type { SurfaceComponent, SurfaceJson } from "../a2ui/surfaceTypes";
import itemsSurface from "./testdata/items.surface.json";
import { z } from "zod";
import { boolean, date, integer, list, id, moment, money, number, oneOf, text, time } from "../form/rules";
import { checkForms, childIdsOf, fieldsOfSubmits, formsOf, under } from "./forms";
import type { Wiring } from "./bind";
import { commandSchemas, contract } from "./testdata/items.contract";

const title = { id: "title", component: "TextField", label: "Title", value: { "@path": "/draft/title" } };
const day = { id: "day", component: "DateTimeInput", label: "Day", type: "date", value: { "@path": "/draft/day" } };
const add = (context: Record<string, unknown>, more: Record<string, unknown> = {}) => ({
  id: "add",
  component: "Button",
  label: "Add",
  action: { event: { name: "addItem", context } },
  ...more,
});
const BOTH = { title: { "@path": "/draft/title" }, day: { "@path": "/draft/day" } };

/** A Form holding `components`: its fields in a Column, its first Button its submit, in its actions. */
function surface(...components: Record<string, unknown>[]): SurfaceJson {
  const buttons = components.filter((c) => c.component === "Button").map((c) => c.id as string);
  const fields = components.filter((c) => c.component !== "Button").map((c) => c.id as string);
  return {
    id: "test",
    data: {},
    components: [
      { id: "root", component: "Column", children: ["form"] },
      { id: "form", component: "Form", child: "fields", submit: buttons[0], actions: buttons },
      { id: "fields", component: "Column", children: fields },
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
      ["draftTitle", "TextField", "/draft/title"],
      ["draftDay", "DateTimeInput", "/draft/day"],
    ]);
  });

  it("leaves filters, fields outside any Form, out", () => {
    expect(formsOf(itemsSurface).map((f) => f.formId)).toEqual(["addForm"]);
  });

  it("looks inside the Form's child and actions, takes the Button its submit names, and skips a literal context entry", () => {
    const forms = formsOf({
      id: "t",
      components: [
        { id: "form", component: "Form", child: "row", submit: "add", actions: ["cancel", "add"] },
        { id: "row", component: "Row", children: ["title"] },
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
        submitId: "add",
        submit: { buttonId: "add", event: "addItem", inputs: new Map([["title", "/draft/title"]]) },
        fields: [{ componentId: "title", kind: "TextField", path: "/draft/title" }],
      },
    ]);
  });

  it("reads a submit whose event carries nothing as sending no inputs", () => {
    const bare = { id: "add", component: "Button", label: "Add", action: { event: { name: "addItem" } } };
    expect(formsOf(surface(title, bare))[0].submit).toEqual({ buttonId: "add", event: "addItem", inputs: new Map() });
  });
});

describe("fieldsOfSubmits", () => {
  it("maps each submit's inputs to the paths of the fields that send them", () => {
    expect(fieldsOfSubmits(itemsSurface)).toEqual(
      new Map([
        [
          "addItem",
          new Map([
            ["title", "/draft/title"],
            ["day", "/draft/day"],
          ]),
        ],
      ]),
    );
  });

  it("leaves out a Form with no submit", () => {
    const loose: SurfaceJson = {
      id: "t",
      data: {},
      components: [
        { id: "root", component: "Column", children: ["form"] },
        { id: "form", component: "Form", child: "title" },
        title,
      ],
    };
    expect(fieldsOfSubmits(loose).size).toBe(0);
  });

  it("leaves out an input sent from a path no field holds", () => {
    const fromData = add({ title: { "@path": "/draft/title" }, day: { "@path": "/today" } });
    expect(fieldsOfSubmits(surface(title, fromData)).get("addItem")).toEqual(new Map([["title", "/draft/title"]]));
  });

  it("holds a component's children, its one child and its actions, never a template's", () => {
    expect(childIdsOf({ id: "a", component: "Row", children: ["b", "c"], child: "d", actions: ["e"] })).toEqual([
      "b",
      "c",
      "d",
      "e",
    ]);
    expect(childIdsOf({ id: "a", component: "Column", children: { path: "/rows", componentId: "b" } })).toEqual([]);
    expect(childIdsOf({ id: "a", component: "Text" })).toEqual([]);
  });

  it("finds nothing under a component whose children the surface lacks", () => {
    const column = { id: "a", component: "Column", children: ["gone"] } as SurfaceComponent;
    expect(under(new Map([["a", column]]), column)).toEqual([]);
  });

  it("skips a child id the surface lacks, and a template's children", () => {
    const forms = formsOf({
      id: "t",
      components: [
        { id: "form", component: "Form", child: "fields", submit: "add" },
        { id: "fields", component: "Column", children: ["gone", "title", "list"] },
        title,
        { id: "list", component: "Column", children: { path: "/rows", componentId: "title" } },
      ] as SurfaceComponent[],
    });
    expect(forms[0].fields.map((f) => f.componentId)).toEqual(["title"]);
  });
  it("takes no submit when the Form's submit names a field, not a Button", () => {
    const forms = formsOf({
      id: "t",
      components: [{ id: "form", component: "Form", child: "title", submit: "title" }, title] as SurfaceComponent[],
    });
    expect(forms[0].submit).toBeUndefined();
  });
});

describe("checkForms", () => {
  it("refuses a Form whose submit names no Button inside it, naming the Form", () => {
    const form = (submit?: string): SurfaceJson => ({
      id: "t",
      data: {},
      components: [
        { id: "root", component: "Column", children: ["form", "outside"] },
        { id: "form", component: "Form", child: "title", ...(submit && { submit }) },
        title,
        add(BOTH, { id: "outside" }),
      ] as SurfaceComponent[],
    });
    const fix = 'set "submit" to the id of the Button that saves it, and put that Button in the Form\'s actions';
    expect(() => checkForms(form("outside"), wiring())).toThrow(
      `Form "form": its submit "outside" names no Button inside it; ${fix}`,
    );
    expect(() => checkForms(form(), wiring())).toThrow(
      `Form "form": its submit null names no Button inside it; ${fix}`,
    );
  });

  it("passes a Form whose submit sends every field to its command", () => {
    expect(() => checkForms(surface(title, day, add(BOTH)), wiring())).not.toThrow();
    expect(() => checkForms(itemsSurface, wiring())).not.toThrow();
  });

  it.each(["required", "serverError"])("refuses a field's %s: rules come from the contract", (prop) => {
    expect(() => checkForms(surface({ ...title, [prop]: true }, day, add(BOTH)), wiring())).toThrow(
      `TextField "title": "${prop}" is gone: a field's rules come from its command's input in the contract`,
    );
  });

  it("refuses a Select's serverError too, in or out of a Form", () => {
    const select = { id: "pick", component: "Select", label: "Pick", serverError: { "@path": "/e" } };
    expect(() => checkForms({ id: "t", components: [select] as SurfaceComponent[] }, wiring())).toThrow(
      `Select "pick": "serverError" is gone: a field's rules come from its command's input in the contract`,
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
    ["choice", oneOf(["a", "b"])],
    ["id", id()],
  ])("passes a field sent as a %s input", (_, rule) => {
    expect(() => checkForms(surface(title, day, add(BOTH)), takes(rule))).not.toThrow();
  });

  const pick = { ...title, component: "Select", options: [] };

  it.each([
    ["text", text().max(9)],
    ["choice", oneOf(["a", "b"])],
  ])("passes a Select sent as a %s input", (_, rule) => {
    expect(() => checkForms(surface(pick, day, add(BOTH)), takes(rule))).not.toThrow();
  });

  it("refuses a Select sent as a number input, naming the field to draw", () => {
    expect(() => checkForms(surface(pick, day, add(BOTH)), takes(integer()))).toThrow(
      `Select "title": addItem's "title" is a number, which a Select can't fill; draw a NumberInput for it`,
    );
  });

  it.each([
    ["date", "a date (date in the contract)"],
    ["time", "a time (time in the contract)"],
  ])("refuses a DateTimeInput of type %s sent as text, naming what it sends", (type, sends) => {
    const at = { ...title, component: "DateTimeInput", type };
    expect(() => checkForms(surface(at, day, add(BOTH)), takes(text()))).toThrow(
      `DateTimeInput "title": addItem's "title" is text, which a DateTimeInput can't fill; it sends ${sends}`,
    );
  });

  it.each([
    ["text", text(), "TextField"],
    ["a choice", oneOf(["a", "b"]), "Select"],
    ["a time", time(), 'DateTimeInput with "type": "time"'],
  ])("refuses a DateTimeInput of a type it lacks sent as %s, naming the field to draw", (kind, rule, draw) => {
    const at = { ...title, component: "DateTimeInput", type: "week" };
    expect(() => checkForms(surface(at, day, add(BOTH)), takes(rule))).toThrow(
      `DateTimeInput "title": addItem's "title" is ${kind}, which a DateTimeInput can't fill; draw a ${draw} for it`,
    );
  });

  it("passes a DateTimeInput with no type sent as a date: a date is its default", () => {
    const at = { ...title, component: "DateTimeInput" };
    expect(() => checkForms(surface(at, day, add(BOTH)), takes(date()))).not.toThrow();
  });

  it.each([
    ["date", date()],
    ["time", time().optional()],
  ])("passes a DateTimeInput of type %s sent as that input", (type, rule) => {
    const at = { ...title, component: "DateTimeInput", type };
    expect(() => checkForms(surface(at, day, add(BOTH)), takes(rule))).not.toThrow();
  });

  it.each([
    ["a number", integer(), "NumberInput"],
    ["a number", number().optional(), "NumberInput"],
    ["a yes or no", boolean(), "Checkbox"],
    ["an amount of money", money(), "MoneyInput"],
    ["a moment", moment().optional(), 'DateTimeInput with "type": "datetime"'],
    ["a date", date(), 'DateTimeInput with "type": "date"'],
  ])("refuses a text field sent as %s input, naming the field to draw", (kind, rule, draw) => {
    expect(() => checkForms(surface(title, day, add(BOTH)), takes(rule))).toThrow(
      `TextField "title": addItem's "title" is ${kind}, which a TextField can't fill; draw a ${draw} for it`,
    );
  });

  const estimate = { ...title, component: "NumberInput" };
  const done = { ...title, component: "Checkbox" };

  it.each([
    ["an integer", estimate, integer()],
    ["an optional number", estimate, number().optional()],
    ["a yes or no", done, boolean()],
  ])("passes a NumberInput or Checkbox sent as %s input", (_, field, rule) => {
    expect(() => checkForms(surface(field, day, add(BOTH)), takes(rule))).not.toThrow();
  });

  it.each([
    ["text", text().max(9)],
    ["a yes or no", boolean()],
  ])("refuses a NumberInput sent as %s input", (kind, rule) => {
    expect(() => checkForms(surface(estimate, day, add(BOTH)), takes(rule))).toThrow(
      `NumberInput "title": addItem's "title" is ${kind}, which a NumberInput can't fill; it sends a number (integer or number in the contract)`,
    );
  });

  it.each([
    ["text", text().max(9)],
    ["a number", integer()],
  ])("refuses a Checkbox sent as %s input", (kind, rule) => {
    expect(() => checkForms(surface(done, day, add(BOTH)), takes(rule))).toThrow(
      `Checkbox "title": addItem's "title" is ${kind}, which a Checkbox can't fill; it sends a yes or no (boolean in the contract)`,
    );
  });

  const price = { ...title, component: "MoneyInput" };
  const when = { ...title, component: "DateTimeInput", type: "datetime" };

  it.each([
    ["an amount of money", price, money()],
    ["an optional amount", price, money().optional()],
    ["a moment", when, moment()],
    ["an optional moment", when, moment().optional()],
  ])("passes a MoneyInput or DateTimeInput sent as %s input", (_, field, rule) => {
    expect(() => checkForms(surface(field, day, add(BOTH)), takes(rule))).not.toThrow();
  });

  it.each([
    ["text", text().max(9)],
    ["a number", integer()],
  ])("refuses a MoneyInput sent as %s input", (kind, rule) => {
    expect(() => checkForms(surface(price, day, add(BOTH)), takes(rule))).toThrow(
      `MoneyInput "title": addItem's "title" is ${kind}, which a MoneyInput can't fill; it sends an amount of money (money in the contract)`,
    );
  });

  it.each([
    ["text", text().max(9)],
    ["a date", date()],
  ])("refuses a datetime DateTimeInput sent as %s input", (kind, rule) => {
    expect(() => checkForms(surface(when, day, add(BOTH)), takes(rule))).toThrow(
      `DateTimeInput "title": addItem's "title" is ${kind}, which a DateTimeInput can't fill; it sends a moment (moment in the contract)`,
    );
  });

  const people = {
    id: "people",
    component: "CheckboxGroup",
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

  it("passes a CheckboxGroup sent as a list input", () => {
    expect(() => checkForms(surface(title, day, people, add(SENDS_PEOPLE)), takesPeople(list(id())))).not.toThrow();
  });

  it("passes a MultiSelect sent as a list input", () => {
    const picker = { ...people, component: "MultiSelect" };
    expect(() => checkForms(surface(title, day, picker, add(SENDS_PEOPLE)), takesPeople(list(id())))).not.toThrow();
  });

  it("refuses a MultiSelect sent as a choice input", () => {
    const picker = { ...people, component: "MultiSelect" };
    expect(() => checkForms(surface(title, day, picker, add(SENDS_PEOPLE)), takesPeople(oneOf(["a", "b"])))).toThrow(
      `MultiSelect "people": addItem's "people" is a choice, which a MultiSelect can't fill; it sends a list (id[] in the contract)`,
    );
  });

  it("refuses a text field sent as a list input, naming the field to draw", () => {
    const tags = { ...title, value: { "@path": "/draft/people" } };
    const sends = add({ title: { "@path": "/draft/people" }, day: { "@path": "/draft/day" } });
    expect(() => checkForms(surface(tags, day, sends), takes(list(id())))).toThrow(
      `TextField "title": addItem's "title" is a list, which a TextField can't fill; draw a CheckboxGroup for it`,
    );
  });

  it.each([
    ["text", text().max(9)],
    ["a date", date()],
    ["a time", time()],
    ["a choice", oneOf(["a", "b"])],
  ])("refuses a CheckboxGroup sent as %s input", (kind, rule) => {
    expect(() => checkForms(surface(title, day, people, add(SENDS_PEOPLE)), takesPeople(rule))).toThrow(
      `CheckboxGroup "people": addItem's "people" is ${kind}, which a CheckboxGroup can't fill; it sends a list (id[] in the contract)`,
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
      `DateTimeInput "day": no submit of its Form sends /draft/day; add it to the submit's context, or move the field out of the Form`,
    );
  });

  it("refuses two fields on one path", () => {
    const again = { ...day, id: "day2" };
    expect(() => checkForms(surface(title, day, again, add(BOTH)), wiring())).toThrow(
      `DateTimeInput "day" and DateTimeInput "day2" are both bound to /draft/day; a path is one field's`,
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
      `TextField "title": its value is not bound to a path; bind it with { "@path": "/..." }`,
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

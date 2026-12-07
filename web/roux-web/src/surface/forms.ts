// A surface's Forms, read from its JSON: each Form's submit (the Button its `submit` prop names, whose event's context
// names the command's inputs) and the fields inside it. A field takes its rule from the input its path is sent as;
// checkForms refuses, when the surface mounts, every Form whose fields and submit don't line up with its command's input.
import type { SurfaceComponent, SurfaceJson } from "../a2ui/surfaceTypes";
import { fieldRules, type FieldRule } from "../form/rules";
import type { CommandWiring, Wiring } from "./bind";

/** A Form's submit: its Button, its event, and each input the event sends from a path (input → path). */
export type FormSubmit = { buttonId: string; event: string; inputs: Map<string, string> };
/** A field inside a Form and the path its value is bound to (none for a literal value, which checkForms refuses). */
/** `type`: a DateTimeInput's, which says what it fills. */
export type FormField = { componentId: string; kind: string; path: string | undefined; type?: unknown };
/** A Form: its submit, if its `submit` names a Button inside it (checkForms refuses one that doesn't), and its fields. */
export type FormPlan = { formId: string; submitId: unknown; submit?: FormSubmit; fields: FormField[] };

type Kind = NonNullable<FieldRule["kind"]>;

/** The rule kinds each field component fills; a DateTimeInput's depends on its type. */
function kindsOf(field: FormField): Set<Kind> {
  switch (field.kind) {
    case "TextField":
    case "Select":
      return new Set(["text", "choice"]);
    case "CheckboxGroup":
    case "MultiSelect":
      return new Set(["list"]);
    case "NumberInput":
      return new Set(["number"]);
    case "Checkbox":
      return new Set(["boolean"]);
    case "MoneyInput":
      return new Set(["money"]);
    default: {
      const type = typeof field.type === "string" ? field.type : "date";
      return new Set([type === "datetime" ? "moment" : (type as Kind)]);
    }
  }
}
const FIELD_COMPONENTS = new Set([
  "TextField",
  "Select",
  "CheckboxGroup",
  "MultiSelect",
  "NumberInput",
  "Checkbox",
  "MoneyInput",
  "DateTimeInput",
]);
const isField = (component: string): boolean => FIELD_COMPONENTS.has(component);

/** What each field sends, as a refusal says it. */
const SENDS: Record<string, string> = {
  CheckboxGroup: "a list (id[] in the contract)",
  MultiSelect: "a list (id[] in the contract)",
  NumberInput: "a number (integer or number in the contract)",
  Checkbox: "a yes or no (boolean in the contract)",
  MoneyInput: "an amount of money (money in the contract)",
};
/** What a DateTimeInput sends, by the kind its type fills. */
const DATE_TIME_SENDS: Partial<Record<Kind, string>> = {
  date: "a date (date in the contract)",
  time: "a time (time in the contract)",
  moment: "a moment (moment in the contract)",
};
/** The field to draw for each kind: every kind has one. */
const DRAW: Record<Kind, string> = {
  text: "TextField",
  choice: "Select",
  list: "CheckboxGroup",
  number: "NumberInput",
  boolean: "Checkbox",
  money: "MoneyInput",
  date: 'DateTimeInput with "type": "date"',
  time: 'DateTimeInput with "type": "time"',
  moment: 'DateTimeInput with "type": "datetime"',
};
/** Props a field had before its rules came from the contract; a surface that still writes one is refused. */
const GONE = ["required", "serverError"];

/** Each kind, as a refusal names it. */
const KIND_NAMES: Record<string, string> = {
  text: "text",
  date: "a date",
  time: "a time",
  choice: "a choice",
  number: "a number",
  list: "a list",
  boolean: "a yes or no",
  moment: "a moment",
  money: "an amount of money",
};

const pathOf = (value: unknown): string | undefined =>
  typeof value === "object" && value !== null && "@path" in value ? String(value["@path"]) : undefined;

/** The ids a component holds: its children, its one child, its actions (a template's children are not listed). */
export function childIdsOf(component: SurfaceComponent): string[] {
  const ids = [component.children, component.child, component.actions].flat();
  return ids.filter((id): id is string => typeof id === "string");
}

/** Everything under `component`, in the order the surface lists it. */
export function under(byId: Map<string, SurfaceComponent>, component: SurfaceComponent): SurfaceComponent[] {
  const children = childIdsOf(component).flatMap((id) => byId.get(id) ?? []);
  return children.flatMap((child) => [child, ...under(byId, child)]);
}

function submitOf(button: SurfaceComponent): FormSubmit {
  const event = (button.action as { event: { name: string; context?: Record<string, unknown> } }).event;
  const inputs = new Map<string, string>();
  for (const [key, value] of Object.entries(event.context ?? {})) {
    const path = pathOf(value);
    if (path !== undefined) inputs.set(key, path);
  }
  return { buttonId: button.id, event: event.name, inputs };
}

/** Each Form of `surface`, with its submit (the Button its `submit` names, when it is inside it) and its fields. */
export function formsOf(surface: Pick<SurfaceJson, "id" | "components">): FormPlan[] {
  const byId = new Map(surface.components.map((c) => [c.id, c]));
  return surface.components
    .filter((c) => c.component === "Form")
    .map((form) => {
      const inside = under(byId, form);
      const button = inside.find((c) => c.component === "Button" && c.id === form.submit);
      const fields = inside
        .filter((c) => isField(c.component))
        .map((c) => ({ componentId: c.id, kind: c.component, path: pathOf(c.value), type: c.type }));
      return { formId: form.id, submitId: form.submit, ...(button && { submit: submitOf(button) }), fields };
    });
}

/** For each Form's submit event: each input it sends from a field, and that field's path (input → path). */
export function fieldsOfSubmits(surface: Pick<SurfaceJson, "id" | "components">): Map<string, Map<string, string>> {
  const bySubmit = new Map<string, Map<string, string>>();
  for (const form of formsOf(surface)) {
    if (form.submit === undefined) continue;
    const fields = new Map<string, string>();
    for (const [input, path] of form.submit.inputs) {
      if (form.fields.some((f) => f.path === path)) fields.set(input, path);
    }
    bySubmit.set(form.submit.event, fields);
  }
  return bySubmit;
}

/**
 * The keys `build` returns for an event carrying `keys`, each null; null when it cannot run on nulls (it reads a
 * value), and then what it adds is not known and is trusted.
 */
/** A route for a dry run of a build: no params, so each one it reads is missing, as each context value is. */
const NO_ROUTE: Readonly<Record<string, string>> = {};

function builtKeys(
  build: (context: Record<string, unknown>, route: Readonly<Record<string, string>>) => unknown,
  keys: Iterable<string>,
): string[] | null {
  try {
    return Object.keys(Object(build(Object.fromEntries([...keys].map((key) => [key, null])), NO_ROUTE)) as object);
  } catch {
    return null;
  }
}

/** Refuses, naming the fix, a surface whose Forms don't line up with their commands' input (see the file's header). */
export function checkForms(surface: Pick<SurfaceJson, "id" | "components">, wiring: Wiring): void {
  for (const c of surface.components) {
    const gone = isField(c.component) ? GONE.find((prop) => prop in c) : undefined;
    if (gone !== undefined) {
      throw new Error(
        `${c.component} "${c.id}": "${gone}" is gone: a field's rules come from its command's input in the contract`,
      );
    }
  }
  for (const form of formsOf(surface)) {
    checkFieldPaths(form);
    const { submit } = form;
    if (submit === undefined) {
      throw new Error(
        `Form "${form.formId}": its submit ${JSON.stringify(form.submitId ?? null)} names no Button inside it; set ` +
          '"submit" to the id of the Button that saves it, and put that Button in the Form\'s actions',
      );
    }
    const wired = wiring.events[submit.event];
    // Left for later with none(): nothing to check until it is bound.
    if (wired === undefined) continue;
    if (!("command" in wired)) {
      throw new Error(
        `Form "${form.formId}": its submit "${submit.event}" is not bound to a command; bind it with command(...)`,
      );
    }
    checkSubmit(form, submit, wired, wiring);
  }
}

/** Every field of the Form is bound to a path of its own. */
function checkFieldPaths(form: FormPlan): void {
  const seen = new Map<string, FormField>();
  for (const field of form.fields) {
    if (field.path === undefined) {
      throw new Error(
        `${field.kind} "${field.componentId}": its value is not bound to a path; bind it with { "@path": "/..." }`,
      );
    }
    const other = seen.get(field.path);
    if (other !== undefined) {
      throw new Error(
        `${other.kind} "${other.componentId}" and ${field.kind} "${field.componentId}" are both bound to ${field.path}; a path is one field's`,
      );
    }
    seen.set(field.path, field);
  }
}

/** The Form's submit sends every field, only what its command takes, in kinds the fields can fill, and all it needs. */
function checkSubmit(form: FormPlan, submit: FormSubmit, wired: CommandWiring, wiring: Wiring): void {
  const { shape } = wiring.contract.commands[wired.command].input;
  checkEveryFieldSent(form, submit);
  checkOnlyWhatIsTaken(form, submit, wired, shape);
  checkFieldsFill(form, submit, wired, shape);
  checkEverythingNeeded(form, submit, wired, shape);
  checkLocalsHold(form, submit, wiring);
}

/** The value at `path` (`/draft/version`) in the binding's first values, or undefined when they don't hold it. */
function firstValueAt(initial: Record<string, unknown>, path: string): unknown {
  return path
    .split("/")
    .slice(1)
    .reduce<unknown>((value, key) => (value as Record<string, unknown> | null | undefined)?.[key], initial);
}

/**
 * A submit that sends a path no field edits, under a path the surface keeps itself (local(...)), sends what that
 * path's first value holds: one it doesn't hold would go as nothing, a version a draft was meant to copy among them.
 */
function checkLocalsHold(form: FormPlan, submit: FormSubmit, wiring: Wiring): void {
  for (const path of submit.inputs.values()) {
    const top = path.split("/")[1];
    if (form.fields.some((field) => field.path === path) || !(top in wiring.initial)) continue;
    if (firstValueAt(wiring.initial, path) === undefined) {
      const key = path.slice(path.lastIndexOf("/") + 1);
      throw new Error(
        `Button "${submit.buttonId}" sends ${path}, which local(...) never sets and no field edits: add ${key} to ` +
          "its first value, or make the draft a copy of a record with draft(...)",
      );
    }
  }
}

type InputShape = Wiring["contract"]["commands"][string]["input"]["shape"];

function checkEveryFieldSent(form: FormPlan, submit: FormSubmit): void {
  const sent = new Set<string | undefined>(submit.inputs.values());
  for (const field of form.fields) {
    if (!sent.has(field.path)) {
      throw new Error(
        `${field.kind} "${field.componentId}": no submit of its Form sends ${field.path}; add it to the submit's context, or move the field out of the Form`,
      );
    }
  }
}

function checkOnlyWhatIsTaken(form: FormPlan, submit: FormSubmit, wired: CommandWiring, shape: InputShape): void {
  for (const key of submit.inputs.keys()) {
    if (!(key in shape)) {
      throw new Error(`Form "${form.formId}": its submit sends "${key}", which ${wired.command} does not take`);
    }
  }
}

function checkFieldsFill(form: FormPlan, submit: FormSubmit, wired: CommandWiring, shape: InputShape): void {
  for (const [key, path] of submit.inputs) {
    const field = form.fields.find((f) => f.path === path);
    const kind = fieldRules.get(shape[key])?.kind;
    if (field === undefined || kind === undefined || kindsOf(field).has(kind)) continue;
    const what = `${field.kind} "${field.componentId}": ${wired.command}'s "${key}" is ${KIND_NAMES[kind]}`;
    const sends = field.kind === "DateTimeInput" ? DATE_TIME_SENDS[[...kindsOf(field)][0]] : SENDS[field.kind];
    if (sends !== undefined) throw new Error(`${what}, which a ${field.kind} can't fill; it sends ${sends}`);
    throw new Error(`${what}, which a ${field.kind} can't fill; draw a ${DRAW[kind]} for it`);
  }
}

function checkEverythingNeeded(form: FormPlan, submit: FormSubmit, wired: CommandWiring, shape: InputShape): void {
  const built = builtKeys(wired.build, submit.inputs.keys());
  if (built === null) return;
  const given = new Set([...submit.inputs.keys(), ...built]);
  for (const [key, rule] of Object.entries(shape)) {
    if (!given.has(key) && (fieldRules.get(rule)?.required ?? true)) {
      throw new Error(`Form "${form.formId}": ${wired.command} needs "${key}"; add it to the submit's context`);
    }
  }
}

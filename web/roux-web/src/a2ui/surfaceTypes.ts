// A surface's TypeScript types, derived by a2ui-surface-schema from its A2UI JSON and the catalog's annotations: what
// an app's binding must supply (its data, by top-level path) and each event's context. roux adds what A2UI can't say:
// a record field only named (a link's param, a row action's context) is text, a record's `version` is the number it
// is everywhere in roux, and a row action (a DataTable's literal `actions`) is an event carrying its row's fields.
// Every other path nothing types is refused, naming it, so a surface is never typed `unknown` by accident.
import {
  surfaceSchema,
  SurfaceSchemaError,
  type CatalogDocument,
  type JsonSchema,
  type Problem,
} from "@jwcarman/a2ui-surface-schema";
import { checkContracts, sourcesOf, sourcesType, typeFromContracts } from "./surfaceContracts";
import { checkData, type ContractSchemas, type DataSource } from "./surfaceData";
import { SurfaceRefusal, type SurfaceProblem } from "./surfaceProblem";
import { declaration } from "./schemaTypes";

export { SurfaceRefusal, type SurfaceProblem } from "./surfaceProblem";

/** One component of a surface: its id, the catalog component it is, and that component's props. */
export type SurfaceComponent = { id: string; component: string; [prop: string]: unknown };

/** A surface's committed file (`<id>.surface.json`): its whole shape. `data` names what fills each top-level path. */
export type SurfaceJson = { id: string; data: Record<string, DataSource>; components: SurfaceComponent[] };

export type ObjectSchema = JsonSchema & { properties: Record<string, JsonSchema>; required?: string[] };

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
export const pathOf = (value: unknown): string | undefined =>
  isObject(value) && typeof value["@path"] === "string" ? value["@path"] : undefined;

/** The schema at `keys` under `root` (`*` an array's items), or undefined. */
function schemaAt(root: JsonSchema | undefined, keys: string[]): JsonSchema | undefined {
  let node: JsonSchema | undefined = root;
  for (const key of keys) {
    if (node === undefined) return undefined;
    node =
      key === "*" ? (node.items as JsonSchema | undefined) : (node.properties as ObjectSchema["properties"])?.[key];
  }
  return node;
}

/** Sets the schema at `keys`, where surface-schema placed the path untyped; `requireAll` then requires it. */
function setAt(root: JsonSchema, keys: string[], schema: JsonSchema): void {
  const parent = schemaAt(root, keys.slice(0, -1)) as ObjectSchema;
  parent.properties[keys.at(-1) as string] = schema;
}

/**
 * Every key of every event's context, sent: a2ui-surface-schema allows a key the data model might lack, but roux's
 * drafts and first values hold every path a context reads, and a Form checks its fields before it sends.
 */
function allSent(events: Record<string, ObjectSchema>): void {
  for (const event of Object.values(events)) event.required = Object.keys(event.properties);
}

/**
 * The type roux gives a path surface-schema leaves untyped: a record's version (beside fields the surface shows or
 * edits) is a number; any other record field only named is text. Anything else is undefined: nothing says what it
 * holds.
 */
function rouxTypeOf(path: string, data: JsonSchema): JsonSchema | undefined {
  const keys = path.split("/").filter(Boolean);
  // A route param is typed by the data block (text) before a component could type it.
  const typed = { ...schemaAt(data, keys) };
  if (typed.type !== undefined) return typed;
  if (keys.at(-1) === "version" && isRecord(schemaAt(data, keys.slice(0, -1)))) return { type: "number" };
  if (path.includes("/*/")) return { type: "string" };
  return undefined;
}

/** A record: an object holding at least one field besides its version. */
function isRecord(schema: JsonSchema | undefined): boolean {
  const fields = Object.keys({ ...(schema?.properties as object | undefined) });
  return fields.some((field) => field !== "version");
}

/**
 * Every path of the data required: an app's binding supplies them all, a query's result or a draft's first values,
 * so a surface never reads a key that may be missing. A catalog's closed value type (no other keys) keeps the keys it
 * requires: an option's description is optional.
 */
function requireAll(schema: JsonSchema): void {
  const properties = schema.properties as Record<string, JsonSchema> | undefined;
  if (properties !== undefined) {
    const closed = schema.additionalProperties === false && Array.isArray(schema.required);
    if (!closed) schema.required = Object.keys(properties);
    Object.values(properties).forEach(requireAll);
  }
  if (schema.items !== undefined) requireAll(schema.items as JsonSchema);
}

/** Each component's bound paths, by path, for naming what binds an untyped one. */
function bindersOf(components: SurfaceComponent[]): Map<string, string> {
  const binders = new Map<string, string>();
  const visit = (value: unknown, id: string): void => {
    const path = pathOf(value);
    if (path !== undefined && !binders.has(path)) binders.set(path, id);
    else if (isObject(value)) for (const inner of Object.values(value)) visit(inner, id);
  };
  for (const component of components) visit(component, component.id);
  return binders;
}

/** Every `{ event: { name, context } }` a component sends. */
export function eventsSent(components: SurfaceComponent[]): { name: string; context: Record<string, unknown> }[] {
  const sent: { name: string; context: Record<string, unknown> }[] = [];
  const visit = (value: unknown): void => {
    if (!isObject(value)) return;
    const event = value.event;
    if (isObject(event) && typeof event.name === "string") {
      sent.push({ name: event.name, context: isObject(event.context) ? event.context : {} });
    }
    for (const inner of Object.values(value)) visit(inner);
  };
  components.forEach(visit);
  return sent;
}

/** A row action: the event a row's button sends, with the row's fields it carries (key to field). */
type RowAction = { event: string; context: Record<string, string> };

/**
 * Each component's row actions (a literal `actions` array of `{event, context}`), with the schema of the records
 * its `rows` hold. A Card's `actions` are its children's ids, not row actions.
 */
export function rowActionsOf(
  components: SurfaceComponent[],
  data: JsonSchema,
): { action: RowAction; row: JsonSchema | undefined }[] {
  const found: { action: RowAction; row: JsonSchema | undefined }[] = [];
  for (const component of components) {
    const rows = pathOf(component.rows);
    if (!Array.isArray(component.actions) || rows === undefined) continue;
    const keys = rows.split("/").filter(Boolean);
    const bound = schemaAt(data, keys);
    // A page holds its records in data; an array holds them itself.
    const row = schemaAt(bound, ["data", "*"]) ?? schemaAt(bound, ["*"]);
    for (const action of component.actions as unknown[]) {
      if (isObject(action) && typeof action.event === "string") {
        found.push({ action: action as unknown as RowAction, row });
      }
    }
  }
  return found;
}

/** A schema without null: what a field is where it must be present. */
function present(schema: JsonSchema): JsonSchema {
  if (!Array.isArray(schema.type)) return schema;
  // A nullable type is one type and null.
  const type = (schema.type as string[]).find((name) => name !== "null");
  return { ...schema, type };
}

/**
 * The record fields a component sends or links with (a row action's context, a link's params) must be there to send:
 * each is its rows' type without null.
 */
function narrowSent(components: SurfaceComponent[], data: JsonSchema): void {
  for (const component of components) {
    const rows = pathOf(component.rows) ?? pathOf(component.record);
    if (rows === undefined) continue;
    const bound = schemaAt(data, rows.split("/").filter(Boolean));
    const row = schemaAt(bound, ["data", "*"]) ?? schemaAt(bound, ["*"]) ?? bound;
    const properties = row?.properties as ObjectSchema["properties"] | undefined;
    if (properties === undefined) continue;
    for (const field of sentFields(component)) {
      if (properties[field] !== undefined) properties[field] = present(properties[field]);
    }
  }
}

/** The fields a component's literal props send or link with: actions' contexts, links' params. */
function sentFields(component: SurfaceComponent): Set<string> {
  const fields = new Set<string>();
  const named = (map: unknown): void => {
    if (isObject(map)) {
      for (const field of Object.values(map)) if (typeof field === "string") fields.add(field);
    }
  };
  const visit = (value: unknown): void => {
    if (Array.isArray(value)) value.forEach(visit);
    else if (isObject(value)) {
      if (typeof value.event === "string") named(value.context);
      if (isObject(value.link)) named(value.link.params);
      if (typeof value.to === "string") named(value.params);
    }
  };
  Object.values(component).forEach(visit);
  return fields;
}

/** The problems a2ui-surface-schema found, each named, with roux's hint where it has one. */
function schemaProblems(surface: SurfaceJson, problems: readonly Problem[]): SurfaceProblem[] {
  const ifs = bareIfPaths(surface);
  return problems.map((problem) => ({
    code: problem.code,
    component: problem.component,
    path: problem.path,
    message: `${problem.code}: ${problem.message}${hintFor(problem, ifs)}`,
  }));
}

/**
 * The fix for a path an `if` binds that is also text: web_core reads text as never true, so "has text" is `required`.
 * Empty for any other problem.
 */
function hintFor(problem: Problem, ifs: ReadonlySet<string | undefined>): string {
  // Only a path's problem (one path used as two types) names a path; any other has none, and gets no hint.
  if (!ifs.has(problem.path)) return "";
  return (
    `\nAn "if" is true or false, and text never is: for "has text", write ` +
    `{"@call": "required", "args": {"value": {"@path": "${problem.path}"}}}.`
  );
}

/** Where a component's args would go in an example: beside the first path it binds (`/customers` → `customersArgs`). */
function argsOf(component: SurfaceComponent): string {
  const bound = Object.values(component)
    .map(pathOf)
    .find((path) => path !== undefined);
  return `${bound?.split("/").find(Boolean) ?? component.id}Args`;
}

/** Each prop a component lacks that its catalog schema requires, naming it. */
function checkRequired(surface: SurfaceJson, catalog: CatalogDocument): SurfaceProblem[] {
  const problems: SurfaceProblem[] = [];
  for (const component of surface.components) {
    const { required = [], properties } = (catalog.components[component.component] ?? {}) as Partial<ObjectSchema>;
    for (const name of required) {
      if (component[name] !== undefined) continue;
      // A bindable prop is one of A2UI's dynamic types (`common_types.json#/$defs/DynamicString`).
      const bindable = JSON.stringify(properties?.[name] ?? {}).includes("/$defs/Dynamic");
      problems.push({
        code: "missingProp",
        component: component.id,
        prop: name,
        message:
          `${component.id} has no ${name}, which a ${component.component} always needs` +
          (bindable ? `; bind it, e.g. "${name}": {"@path": "/${argsOf(component)}/${name}"}.` : "."),
      });
    }
  }
  return problems;
}

/** What a rule list's rule may hold: its condition and its value. */
const RULE_KEYS = new Set(["if", "then"]);

/**
 * A prop's rule-list shape, from its catalog schema: a conditional value (`tone`, `emptyText`) may be a list of
 * `{"if", "then"}` rules. Undefined for any other prop. `text` says the rules choose text (a `then` is a DynamicString),
 * which must end in an otherwise; a tone needs none, since no match leaves it plain.
 */
function ruleListOf(schema: JsonSchema | undefined): { text: boolean } | undefined {
  const options = (schema?.anyOf ?? []) as JsonSchema[];
  for (const option of options) {
    const rule = (option.items as JsonSchema | undefined)?.properties as Record<string, JsonSchema> | undefined;
    if (rule?.if !== undefined) {
      const ref = rule.then.$ref;
      return { text: typeof ref === "string" && ref.endsWith("/DynamicString") };
    }
  }
  return undefined;
}

/** True when a rule's `if` is one of A2UI's yes-or-no values: written, a path, or a call. */
function isCondition(condition: unknown): boolean {
  return (
    typeof condition === "boolean" ||
    pathOf(condition) !== undefined ||
    (isObject(condition) && typeof condition["@call"] === "string")
  );
}

/** True when a text rule's `then` is text: written, a path, or a call of a function that returns a string. */
function isText(then: unknown, catalog: CatalogDocument): boolean {
  if (typeof then === "string" || pathOf(then) !== undefined) return true;
  const functions = (catalog as { functions?: Record<string, { returnType?: string }> }).functions ?? {};
  return isObject(then) && typeof then["@call"] === "string" && functions[then["@call"]]?.returnType === "string";
}

/**
 * Each way a rule list is not `[{"if", "then"}, ..., {"then"}]`, naming the component, prop and rule (from 1): a rule
 * with another key, a rule without `if` before the last (the rules after it could never apply), and for text, a list
 * with no otherwise or a `then` that is not text. A2UI's validation would let some of these through to draw nothing.
 */
function checkRules(surface: SurfaceJson, catalog: CatalogDocument): SurfaceProblem[] {
  const problems: SurfaceProblem[] = [];
  for (const component of surface.components) {
    const { properties = {} } = (catalog.components[component.component] ?? {}) as Partial<ObjectSchema>;
    for (const [name, value] of Object.entries(component)) {
      const list = ruleListOf(properties[name]);
      if (list === undefined || !Array.isArray(value)) continue;
      const said = (code: string, message: string): void => {
        problems.push({ code, component: component.id, prop: name, message: `${component.id}'s ${name}${message}` });
      };
      checkRuleList(value, list.text, catalog, said);
    }
  }
  return problems;
}

/** One rule list's problems, each said with its code and the message after "<component>'s <prop>". */
function checkRuleList(
  rules: unknown[],
  text: boolean,
  catalog: CatalogDocument,
  said: (code: string, message: string) => void,
): void {
  if (rules.length === 0) {
    said("noRules", ` has no rules: write the value, or rules ending in {"then"} alone.`);
    return;
  }
  rules.forEach((rule: unknown, index) => {
    const which = ` rule ${index + 1}`;
    const problem = ruleProblem(rule, index === rules.length - 1, text, catalog);
    if (problem !== undefined) said(problem.code, which + problem.message);
  });
  const final: unknown = rules.at(-1);
  if (text && isObject(final) && final.if !== undefined) {
    said("noOtherwise", ` needs a last rule with only a "then": the text shown when no "if" matches.`);
  }
}

/** What is wrong with one rule, or undefined: its first problem, since the rest follow from it. */
function ruleProblem(
  rule: unknown,
  last: boolean,
  text: boolean,
  catalog: CatalogDocument,
): { code: string; message: string } | undefined {
  if (!isObject(rule)) {
    return { code: "notARule", message: ` is not a rule: a rule is {"if", "then"}, and the last is {"then"} alone.` };
  }
  const extra = Object.keys(rule).find((key) => !RULE_KEYS.has(key));
  if (extra !== undefined) {
    return { code: "ruleKey", message: ` has "${extra}": a rule is {"if", "then"}, and the last is {"then"} alone.` };
  }
  if (rule.if !== undefined && !isCondition(rule.if)) {
    return {
      code: "ruleIf",
      message: `'s if is not a yes-or-no: write true, false, {"@path": "/..."} or a call such as {"@call": "required", ...}.`,
    };
  }
  if (!last && rule.if === undefined) {
    return {
      code: "earlyOtherwise",
      message: ` has no "if", so the rules after it never apply: only the last rule is {"then"} alone.`,
    };
  }
  if (text && !isText(rule.then, catalog)) {
    return { code: "ruleThen", message: `'s then is not text: write text, a path to text, or a formatString call.` };
  }
  return undefined;
}

/** Every path a rule list's `if` binds directly: one that is text is never true, and wants `required`. */
function bareIfPaths(surface: SurfaceJson): Set<string | undefined> {
  const rules = surface.components.flatMap((component) => Object.values<unknown>(component).flat());
  return new Set(
    rules.map((rule) => (isObject(rule) ? pathOf(rule.if) : undefined)).filter((path) => path !== undefined),
  );
}

/**
 * The TypeScript an app's binding of the surface must satisfy: its data, by top-level path, and its events' contexts.
 * Refuses once with every problem, beginning with those the caller `found` (the catalog's prop checks).
 */
export function surfaceTypes(
  surface: SurfaceJson,
  catalog: CatalogDocument,
  contracts: ContractSchemas,
  found: readonly SurfaceProblem[] = [],
): string {
  const { problems, derived } = deriveOwn(surface, catalog, contracts, found);
  if (derived === undefined) throw new SurfaceRefusal(surface.id, problems);
  const { data, events, typed } = derived;
  problems.push(...checkContracts(surface, data, contracts));
  if (problems.length > 0) throw new SurfaceRefusal(surface.id, problems);
  typeFromContracts(surface, data, contracts);
  requireAll(data);
  narrowSent(surface.components, data);
  typeEvents(surface, data, events, typed);
  return generatedFile(surface, data, events);
}

/** A surface's data and events as it alone types them, and the paths roux typed (by path). */
export type Derived = {
  data: JsonSchema;
  events: Record<string, ObjectSchema>;
  typed: Map<string | undefined, JsonSchema>;
};

/**
 * Every problem with a surface on its own terms (its id, `found`, its data block against `contracts`, required props,
 * rule lists, what a2ui-surface-schema refuses, untyped paths), and its data and events as a2ui-surface-schema derives
 * them, untyped paths typed by roux. `derived` is undefined when a2ui-surface-schema refused the surface.
 */
export function deriveOwn(
  surface: SurfaceJson,
  catalog: CatalogDocument,
  contracts: ContractSchemas,
  found: readonly SurfaceProblem[],
): { problems: SurfaceProblem[]; derived?: Derived } {
  if (!/^[A-Za-z][A-Za-z0-9]*$/.test(surface.id)) {
    const message = `Surface id "${surface.id}" must be letters and digits, starting with a letter.`;
    return { problems: [{ code: "surfaceId", message }] };
  }
  const problems = [
    ...found,
    ...checkData(surface, contracts),
    ...checkRequired(surface, catalog),
    ...checkRules(surface, catalog),
  ];
  let derived: ReturnType<typeof surfaceSchema>;
  try {
    derived = surfaceSchema(catalog, surface.components);
  } catch (error) {
    if (!(error instanceof SurfaceSchemaError)) throw error;
    return { problems: [...problems, ...schemaProblems(surface, error.problems)] };
  }
  const data = derived.populate;
  typeParams(surface, data);
  const typed = typeUnresolved(surface, data, derived.unresolved, problems);
  return { problems, derived: { data, events: derived.events as Record<string, ObjectSchema>, typed } };
}

/**
 * Each route param the data block declares is text, in the data whether a component binds it or only a query's args
 * or a command's context read it: the binding fills every one with `param()`.
 */
function typeParams(surface: SurfaceJson, data: JsonSchema): void {
  // a2ui-surface-schema's data is always an object of properties, an empty one for a surface that binds nothing.
  const properties = data.properties as Record<string, JsonSchema>;
  for (const [key, source] of sourcesOf(surface)) {
    if (source !== undefined && "param" in source) properties[key] = { type: "string" };
  }
}

/** Each event's context sent, a context key read from a path roux typed taking that type, and each row action's. */
export function typeEvents(
  surface: SurfaceJson,
  data: JsonSchema,
  events: Record<string, ObjectSchema>,
  typed: Map<string | undefined, JsonSchema>,
): void {
  allSent(events);
  typeSentContexts(surface, events, typed);
  typeRowActions(surface, data, events);
}

/** Types each path the catalog left untyped from roux's value types, by path; refuses a path nothing types. */
function typeUnresolved(
  surface: SurfaceJson,
  data: JsonSchema,
  unresolved: Iterable<string>,
  problems: SurfaceProblem[],
): Map<string | undefined, JsonSchema> {
  const binders = bindersOf(surface.components);
  // By path; a value bound to no path is under undefined, which nothing sets.
  const typed = new Map<string | undefined, JsonSchema>();
  for (const path of unresolved) {
    const type = rouxTypeOf(path, data);
    if (type === undefined) {
      const by = binders.get(path);
      problems.push({
        code: "untypedPath",
        path,
        component: by,
        message:
          `${surface.id}: ${path} has no type: nothing on the surface shows or edits it` +
          (by === undefined ? "" : ` (bound by ${by})`) +
          "; bind it to a path a component uses.",
      });
      continue;
    }
    setAt(data, path.split("/").filter(Boolean), type);
    typed.set(path, type);
  }
  return typed;
}

/** An event's context key read from a path roux typed takes that type, and is sent. */
function typeSentContexts(
  surface: SurfaceJson,
  events: Record<string, ObjectSchema>,
  typed: Map<string | undefined, JsonSchema>,
): void {
  for (const { name, context } of eventsSent(surface.components)) {
    const event = events[name];
    if (event === undefined) continue;
    for (const [key, value] of Object.entries(context)) {
      const type = typed.get(pathOf(value));
      if (type === undefined) continue;
      event.properties[key] = type;
      event.required = [...new Set<string>(event.required).add(key)];
    }
  }
}

/** A row action carries row fields, each as its rows hold it; one event sent with two contexts is refused. */
function typeRowActions(surface: SurfaceJson, data: JsonSchema, events: Record<string, ObjectSchema>): void {
  for (const { action, row } of rowActionsOf(surface.components, data)) {
    const fields = Object.entries(action.context).map(([key, field]): [string, JsonSchema] => [
      key,
      schemaAt(row, [field]) ?? { type: "string" },
    ]);
    const context: ObjectSchema = {
      type: "object",
      properties: Object.fromEntries(fields),
      required: fields.map(([key]) => key),
    };
    const earlier = events[action.event] as ObjectSchema | undefined;
    if (earlier !== undefined && JSON.stringify(earlier) !== JSON.stringify(context)) {
      const message = `${action.event} is sent with different contexts in different places; give each its own event name.`;
      throw new SurfaceRefusal(surface.id, [{ code: "eventContexts", message }]);
    }
    events[action.event] = context;
  }
}

/** The generated file: the surface's data and events as TypeScript, importing only the value types it names. */
function generatedFile(surface: SurfaceJson, data: JsonSchema, events: Record<string, ObjectSchema>): string {
  const name = surface.id.charAt(0).toUpperCase() + surface.id.slice(1);
  const eventsSchema = { type: "object", properties: events, required: Object.keys(events) };
  const body = [
    `/** What the ${surface.id} surface shows, by top-level path: each is bound to a query or kept locally. */`,
    declaration(`${name}SurfaceData`, data),
    ``,
    `/** What each of the ${surface.id} surface's events carries. */`,
    declaration(`${name}SurfaceEvents`, eventsSchema),
    ``,
    `/** The ${surface.id} surface, for its binding: its data, its events, and what fills each path (its data block). */`,
    `export type ${name}Surface = {`,
    `  data: ${name}SurfaceData;`,
    `  events: ${name}SurfaceEvents;`,
    sourcesType(surface, data),
    `};`,
    ``,
  ].join("\n");
  // Only the names the text uses are imported: an unused type import fails an app's lint.
  const used = ["Money", "Pagination"].filter((word) => new RegExp(String.raw`\b${word}\b`).test(body));
  const imports = used.length === 0 ? [] : [`import type { ${used.join(", ")} } from "@jwcarman/roux-web/surface";`];
  return [
    `// Generated from ${surface.id}.surface.json and the typed catalog. Do not edit.`,
    ...imports,
    ``,
    body,
  ].join("\n");
}

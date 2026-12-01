// A surface's drafts (draft(...) in its binding): each a copy of a record a query answered, for a Form that edits it.
// A field holds its value as its input does (an amount as its text, a missing text as ""), so each field's value is
// copied as its component holds it; every other field of the record (its version) is copied as it is.
import type { SurfaceComponent, SurfaceJson } from "../a2ui/surfaceTypes";
import { moneyInputOf, timeInputOf } from "../form/values";
import type { Money } from "../money/money";
import type { DraftPath, Wiring } from "./bind";
import { formsOf } from "./forms";

/** A record's text, number or yes-or-no as a text field holds it; anything else (nothing) as "". */
const textOf = (value: unknown): string =>
  typeof value === "string" || typeof value === "number" || typeof value === "boolean" ? String(value) : "";

/** How a field's component holds a record's value. */
const HELD: Record<string, (value: unknown, field: SurfaceComponent) => unknown> = {
  InputField: (value, field) => (field.type === "time" ? timeInputOf(textOf(value)) : textOf(value)),
  SelectField: textOf,
  MoneyField: (value) => moneyInputOf((value ?? null) as Money | null),
  DateTimeField: textOf,
  NumberField: (value) => value ?? null,
  CheckboxField: (value) => value === true,
  MultiSelectField: (value) => value ?? [],
};

/** A draft, and how each field a Form edits in it holds the record's value, by the field's key in the draft. */
export type DraftPlan = DraftPath & { fields: Map<string, (value: unknown) => unknown> };

/** Each draft of the surface, by its path. */
export function draftPlans(surface: SurfaceJson, wiring: Wiring): Map<string, DraftPlan> {
  const byId = new Map(surface.components.map((c) => [c.id, c]));
  const plans = new Map<string, DraftPlan>();
  for (const draft of wiring.drafts) {
    const fields = new Map<string, (value: unknown) => unknown>();
    for (const form of formsOf(surface)) {
      for (const field of form.fields) {
        const key = field.path?.startsWith(`${draft.path}/`) ? field.path.slice(draft.path.length + 1) : undefined;
        // A field deeper in the draft (an address's city) is copied as it is, with the rest of its object.
        if (key === undefined || key.includes("/")) continue;
        const component = byId.get(field.componentId) as SurfaceComponent;
        fields.set(key, (value) => HELD[field.kind](value, component));
      }
    }
    plans.set(draft.path, { ...draft, fields });
  }
  return plans;
}

/** The record as the draft holds it, or undefined while there is no record. */
export function copyOf(plan: DraftPlan, record: unknown): unknown {
  if (record === null || typeof record !== "object") return undefined;
  const copy: Record<string, unknown> = { ...record };
  for (const [key, held] of plan.fields) copy[key] = held((record as Record<string, unknown>)[key]);
  return copy;
}

/** Everything under `component`, by the children the surface lists. */
function inside(byId: Map<string, SurfaceComponent>, component: SurfaceComponent): SurfaceComponent[] {
  const children = [component.children].flat().flatMap((child) => byId.get(child as string) ?? []);
  return children.flatMap((child) => [child, ...inside(byId, child)]);
}

/** Whether `component`'s value is bound to a path under `draft`. */
function edits(component: SurfaceComponent, draft: DraftPlan): boolean {
  const path = (component.value as { "@path"?: string } | undefined)?.["@path"];
  return path?.startsWith(`${draft.path}/`) === true;
}

/** For each Dialog, the drafts its fields edit: each is copied again from its record when the Dialog opens. */
export function draftsOfDialogs(surface: SurfaceJson, plans: Map<string, DraftPlan>): Map<string, DraftPlan[]> {
  const byId = new Map(surface.components.map((c) => [c.id, c]));
  const dialogs = new Map<string, DraftPlan[]>();
  for (const dialog of surface.components.filter((c) => c.component === "Dialog")) {
    const within = inside(byId, dialog);
    const edited = [...plans.values()].filter((plan) => within.some((component) => edits(component, plan)));
    if (edited.length > 0) dialogs.set(dialog.id, edited);
  }
  return dialogs;
}

// A surface's drafts (draft(...) in its binding): each a copy of a record a query answered, for a Form that edits it.
// a2ui-chakra's inputs hold values as the server sends them (an amount as {minorUnits, currency}), so a draft is the
// record copied as it is.
import type { SurfaceComponent, SurfaceJson } from "../a2ui/surfaceTypes";
import type { DraftPath, Wiring } from "./bind";
import { under } from "./forms";

/** A draft: the path it is kept at and the query whose record it copies. */
export type DraftPlan = DraftPath;

/** Each draft of the surface, by its path. */
export function draftPlans(wiring: Wiring): Map<string, DraftPlan> {
  return new Map(wiring.drafts.map((draft) => [draft.path, draft]));
}

/** The record as the draft holds it (a copy), or undefined while there is no record. */
export function copyOf(record: unknown): unknown {
  return record === null || typeof record !== "object" ? undefined : { ...record };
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
    const within = under(byId, dialog);
    const edited = [...plans.values()].filter((plan) => within.some((component) => edits(component, plan)));
    if (edited.length > 0) dialogs.set(dialog.id, edited);
  }
  return dialogs;
}

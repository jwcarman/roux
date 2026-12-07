// The items app's contract, as roux's contract.gen.ts would be generated for it: what the surface tests bind to.

import { z } from "zod";
import { boolean, date, id, integer, money, text } from "../../form/rules";
import type { Money } from "../../money/money";

export interface AddItem {
  title: string;
  day: string;
  notes?: string | null;
}

export interface Added {
  id: string;
}

export interface ItemRow {
  id: string;
  day: string;
  at: string | null;
  title: string;
  assigneeNames: string[];
  status: string;
}

export interface ItemsArgs {
  when?: "all" | "overdue" | "today" | "week";
  status?: "open" | "done";
  assignee?: "anyone" | "me";
  from?: string;
  to?: string;
}

export interface Counts {
  open: number;
  overdue: number;
  today: number;
}

export type NoArgs = Record<string, never>;

/** One item as its page shows it, with the version an edit is made from. */
export interface Item {
  id: string;
  title: string;
  notes: string | null;
  price: Money | null;
  done: boolean;
  version: number;
}

export interface ItemArgs {
  id: string;
}

export interface EditItem {
  id: string;
  title: string;
  notes?: string | null;
  price?: Money | null;
  done: boolean;
  version: number;
}

export interface Queries {
  items: { kind: "query"; args: ItemsArgs; row: ItemRow; dependsOn: ["ItemAdded"] };
  itemsWithoutStatus: { kind: "query"; args: ItemsArgs; row: Omit<ItemRow, "status">; dependsOn: [] };
  counts: { kind: "lookup"; args: NoArgs; row: Counts; dependsOn: ["ItemAdded", "ItemDone"] };
  recent: { kind: "query"; args: NoArgs; row: ItemRow; dependsOn: ["ItemAdded"] };
  item: { kind: "lookup"; args: ItemArgs; row: Item; dependsOn: ["ItemEdited"] };
}

export interface Commands {
  addItem: { input: AddItem; result: Added; emits: ["ItemAdded"] };
  editItem: { input: EditItem; result: null; emits: ["ItemEdited"] };
}

export const commandSchemas = {
  addItem: z.object({
    title: text().max(120),
    day: date(),
    notes: text().max(2000).optional(),
  }),
  editItem: z.object({
    id: id(),
    title: text().max(120),
    notes: text().max(2000).optional(),
    price: money().optional(),
    done: boolean(),
    version: integer(),
  }),
} as const;

export const contract = {
  queries: {
    items: { kind: "query", dependsOn: ["ItemAdded"] },
    itemsWithoutStatus: { kind: "query", dependsOn: [] },
    counts: { kind: "lookup", dependsOn: ["ItemAdded", "ItemDone"] },
    recent: { kind: "query", dependsOn: ["ItemAdded"] },
    item: { kind: "lookup", dependsOn: ["ItemEdited"] },
  },
  commands: {
    addItem: { emits: ["ItemAdded"], input: commandSchemas.addItem },
    editItem: { emits: ["ItemEdited"], input: commandSchemas.editItem },
  },
} as const;

/** A surface as a test writes its types by hand: its data and events, with no sources (any source may fill a path). */
export type Shaped<D, E> = { data: D; events: E; sources: Record<never, never> };

// The items app's contract, as roux's contract.gen.ts would be generated for it: what the surface tests bind to.

import { z } from "zod";
import { date, text } from "../../form/rules";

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

export interface Queries {
  items: { kind: "query"; args: ItemsArgs; row: ItemRow; dependsOn: ["ItemAdded"] };
  itemsWithoutStatus: { kind: "query"; args: ItemsArgs; row: Omit<ItemRow, "status">; dependsOn: [] };
  counts: { kind: "lookup"; args: NoArgs; row: Counts; dependsOn: ["ItemAdded", "ItemDone"] };
  recent: { kind: "query"; args: NoArgs; row: ItemRow; dependsOn: ["ItemAdded"] };
}

export interface Commands {
  addItem: { input: AddItem; result: Added; emits: ["ItemAdded"] };
}

export const commandSchemas = {
  addItem: z.object({
    title: text().max(120),
    day: date(),
    notes: text().max(2000).optional(),
  }),
} as const;

export const contract = {
  queries: {
    items: { kind: "query", dependsOn: ["ItemAdded"] },
    itemsWithoutStatus: { kind: "query", dependsOn: [] },
    counts: { kind: "lookup", dependsOn: ["ItemAdded", "ItemDone"] },
    recent: { kind: "query", dependsOn: ["ItemAdded"] },
  },
  commands: {
    addItem: { emits: ["ItemAdded"], input: commandSchemas.addItem },
  },
} as const;

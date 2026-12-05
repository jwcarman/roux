// Generated from the contract files by roux generate. Do not edit.

import { z } from "zod";
import { boolean, date, id, integer, list, moment, money, text, time } from "@jwcarman/roux-web/form";
import type { Money } from "@jwcarman/roux-web/money";

export interface AddItem {
  title: string;
  day?: string | null;
  at?: string | null;
  assigneeIds?: string[];
  estimate?: number | null;
  cost?: Money | null;
  finishedAt?: string | null;
  done?: boolean | null;
}

export interface Added {
  id: string;
}

export interface Assignable {
  people: Choice[];
}

export interface Choice {
  value: string;
  label: string;
}

export interface DeleteItem {
  id: string;
}

export interface Deleted {
  id: string;
}

export interface Detail {
  id: string;
  title: string;
  day: string;
  at: string | null;
  done: boolean;
  estimate: number | null;
  cost: Money | null;
  finishedAt: string | null;
  assigneeNames: string[];
  version: number;
  notes: string;
  assignees: Member[];
  createdBy: string;
  canDelete: boolean;
}

export interface ItemArgs {
  id: string;
}

export interface ItemCounts {
  open: number;
  overdue: number;
  today: number;
  anyOverdue: boolean;
}

export interface ItemRow {
  id: string;
  title: string;
  day: string;
  at: string | null;
  assigneeNames: string[];
  status: "Open" | "Done";
  version: number;
}

export interface ItemsArgs {
  when?: "all" | "overdue" | "today" | "week";
  status?: "open" | "done";
  assignee?: "anyone" | "me";
  from?: string;
  to?: string;
}

export interface Member {
  id: string;
  name: string;
  active: boolean;
}

export type NoArgs = Record<string, never>;

export interface UpdateItem {
  id: string;
  title: string;
  notes?: string | null;
  day: string;
  at?: string | null;
  assigneeIds?: string[];
  estimate?: number | null;
  cost?: Money | null;
  finishedAt?: string | null;
  done?: boolean | null;
  version: number;
}

export interface Queries {
  assignable: { kind: "lookup"; args: NoArgs; row: Assignable; dependsOn: [] };
  item: { kind: "lookup"; args: ItemArgs; row: Detail; dependsOn: ["itemsChanged"] };
  itemCounts: { kind: "lookup"; args: NoArgs; row: ItemCounts; dependsOn: ["itemsChanged"] };
  items: { kind: "query"; args: ItemsArgs; row: ItemRow; dependsOn: ["itemsChanged"] };
}

export interface Commands {
  addItem: { input: AddItem; result: Added; emits: ["itemsChanged"] };
  deleteItem: { input: DeleteItem; result: Deleted; emits: ["itemsChanged"] };
  updateItem: { input: UpdateItem; result: Detail; emits: ["itemsChanged"] };
}

/** Each command's input rules, the contract's, in the server's words: a form validates with them. */
export const commandSchemas = {
  addItem: z.object({
    title: text().max(120),
    day: date().optional(),
    at: time().optional(),
    assigneeIds: list(id()).max(50),
    estimate: integer().min(0).max(1440).optional(),
    cost: money().optional(),
    finishedAt: moment().optional(),
    done: boolean().optional(),
  }),
  deleteItem: z.object({
    id: id(),
  }),
  updateItem: z.object({
    id: id(),
    title: text().max(120),
    notes: text().max(2000).optional(),
    day: date(),
    at: time().optional(),
    assigneeIds: list(id()).min(1).max(50),
    estimate: integer().min(0).max(1440).optional(),
    cost: money().optional(),
    finishedAt: moment().optional(),
    done: boolean().optional(),
    version: integer(),
  }),
} as const;

/** Each query's events and each command's events and input rules, for the runtime (the types above are for the compiler). */
export const contract = {
  queries: {
    assignable: { kind: "lookup", dependsOn: [] },
    item: { kind: "lookup", dependsOn: ["itemsChanged"] },
    itemCounts: { kind: "lookup", dependsOn: ["itemsChanged"] },
    items: { kind: "query", dependsOn: ["itemsChanged"] },
  },
  commands: {
    addItem: { emits: ["itemsChanged"], input: commandSchemas.addItem },
    deleteItem: { emits: ["itemsChanged"], input: commandSchemas.deleteItem },
    updateItem: { emits: ["itemsChanged"], input: commandSchemas.updateItem },
  },
} as const;

// Generated from the Go queries and commands. Do not edit.

export interface AddItem {
  title?: string | null;
  day?: string | null;
}

export interface Added {
  id: string;
}

export interface DeleteItem {
  id?: string | null;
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
  assigneeNames: string[];
  version: number;
  notes: string;
  assignees: Member[];
  createdBy: string;
  canDelete: boolean;
}

export interface ItemArgs {
  id?: string;
}

export interface ItemCounts {
  open: number;
  overdue: number;
  today: number;
}

export interface ItemRow {
  id: string;
  title: string;
  day: string;
  at: string | null;
  assigneeNames: string[];
  status: string;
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
  id?: string | null;
  title?: string | null;
  notes?: string | null;
  day?: string | null;
  at?: string | null;
  assigneeIds: string[];
  done?: boolean | null;
  version?: number | null;
}

export interface Queries {
  item: { kind: "lookup"; args: ItemArgs; row: Detail; dependsOn: ["itemsChanged"] };
  itemCounts: { kind: "lookup"; args: NoArgs; row: ItemCounts; dependsOn: ["itemsChanged"] };
  items: { kind: "query"; args: ItemsArgs; row: ItemRow; dependsOn: ["itemsChanged"] };
}

export interface Commands {
  addItem: { input: AddItem; result: Added; emits: ["itemsChanged"] };
  deleteItem: { input: DeleteItem; result: Deleted; emits: ["itemsChanged"] };
  updateItem: { input: UpdateItem; result: Detail; emits: ["itemsChanged"] };
}

/** Each query's events and each command's, for the runtime (the types above are for the compiler). */
export const contract = {
  queries: {
    item: { kind: "lookup", dependsOn: ["itemsChanged"] },
    itemCounts: { kind: "lookup", dependsOn: ["itemsChanged"] },
    items: { kind: "query", dependsOn: ["itemsChanged"] },
  },
  commands: {
    addItem: { emits: ["itemsChanged"] },
    deleteItem: { emits: ["itemsChanged"] },
    updateItem: { emits: ["itemsChanged"] },
  },
} as const;

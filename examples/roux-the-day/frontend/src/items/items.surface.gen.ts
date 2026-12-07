// Generated from items.surface.json and the typed catalog. Do not edit.
import type { Money, Pagination } from "@jwcarman/roux-web/surface";

/** What the items surface shows, by top-level path: each is bound to a query or kept locally. */
export interface ItemsSurfaceData {
  counts: {
    anyOverdue: boolean;
    open: number;
    overdue: number;
    today: number;
  };
  itemsArgs: {
    search: string;
    assignee: string;
    when: string;
    status: string;
    pageIndex: number;
    sortBy: string;
    sortDirection: string;
  };
  draft: {
    title: string;
    day: string;
    at: string;
    assigneeIds: string[];
    estimate: number | null;
    done: boolean;
    cost: Money | null;
    finishedAt: string;
  };
  assignable: {
    people: {
      inactive: boolean;
      label: string;
      value: string;
    }[];
  };
  items: {
    data: {
      assigneeNames: string[];
      at: string | null;
      day: string;
      id: string;
      status: "Open" | "Done";
      title: string;
      version: number;
    }[];
    pagination: Pagination;
  };
}

/** What each of the items surface's events carries. */
export interface ItemsSurfaceEvents {
  addItem: {
    title: string;
    day: string;
    at: string;
    assigneeIds: string[];
    estimate: number | null;
    done: boolean;
    cost: Money | null;
    finishedAt: string;
  };
}

/** The items surface, for its binding: its data, its events, and what fills each path (its data block). */
export type ItemsSurface = {
  data: ItemsSurfaceData;
  events: ItemsSurfaceEvents;
  sources: {
    counts: { query: "itemCounts" };
    itemsArgs: { argsOf: "items" };
    draft: { sends: "addItem" };
    assignable: { query: "assignable" };
    items: { query: "items" };
  };
};

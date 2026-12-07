// Generated from items.surface.json and the typed catalog. Do not edit.
import type { Pagination } from "@jwcarman/roux-web/surface";

/** What the items surface shows, by top-level path: each is bound to a query or kept locally. */
export interface ItemsSurfaceData {
  counts: {
    open: number;
    overdue: number;
    today: number;
  };
  itemsArgs: {
    search: string;
    when: string;
    status: string;
    assignee: string;
    pageIndex: number;
    sortBy: string;
    sortDirection: string;
  };
  items: {
    data: {
      assigneeNames: string[];
      at: string | null;
      day: string;
      id: string;
      status: string;
      title: string;
    }[];
    pagination: Pagination;
  };
  draft: {
    title: string;
    day: string;
  };
}

/** What each of the items surface's events carries. */
export interface ItemsSurfaceEvents {
  addItem: {
    title: string;
    day: string;
  };
}

/** The items surface, for its binding: its data, its events, and what fills each path (its data block). */
export type ItemsSurface = {
  data: ItemsSurfaceData;
  events: ItemsSurfaceEvents;
  sources: {
    counts: { query: "counts" };
    itemsArgs: { argsOf: "items" };
    items: { query: "items" };
    draft: { sends: "addItem" };
  };
};

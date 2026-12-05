// Generated from items.surface.json and the typed catalog. Do not edit.
import type { IsoDate, Money, Pagination } from "@jwcarman/roux-web/surface";

/** What the items surface shows, by top-level path: each is bound to a query or kept locally. */
export interface ItemsSurfaceData {
  counts: {
    open: string | number;
    overdue: string | number;
    anyOverdue: boolean;
    today: string | number;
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
    day: IsoDate;
    at: string;
    assigneeIds: string[];
    estimate: number | null;
    done: boolean;
    cost: Money | null;
    finishedAt: string;
  };
  assignable: {
    people: {
      label: string;
      value: string;
      description?: string;
    }[];
  };
  items: {
    data: {
      day: IsoDate | null;
      at: string | null;
      title: string | null;
      assigneeNames: string[] | null;
      status: string | null;
      id: string;
    }[];
    pagination: Pagination;
  };
}

/** What each of the items surface's events carries. */
export interface ItemsSurfaceEvents {
  addItem: {
    title: string;
    day: IsoDate;
    at: string;
    assigneeIds: string[];
    estimate: number | null;
    done: boolean;
    cost: Money | null;
    finishedAt: string;
  };
}

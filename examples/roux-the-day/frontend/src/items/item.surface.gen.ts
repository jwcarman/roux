// Generated from item.surface.json and the typed catalog. Do not edit.
import type { Money } from "@jwcarman/roux-web/surface";

/** What the item surface shows, by top-level path: each is bound to a query or kept locally. */
export interface ItemSurfaceData {
  item: {
    assigneeIds: string[];
    assigneeNames: string[];
    at: string | null;
    canDelete: boolean;
    canEdit: boolean;
    cost: Money | null;
    createdBy: string;
    day: string;
    done: boolean;
    estimate: number | null;
    finishedAt: string | null;
    id: string;
    notes: string;
    people: {
      inactive: boolean;
      label: string;
      value: string;
    }[];
    title: string;
    version: number;
  };
  itemId: string;
  itemDraft: {
    title: string;
    day: string;
    at: string;
    assigneeIds: string[];
    estimate: number | null;
    cost: Money | null;
    finishedAt: string;
    done: boolean;
    notes: string;
    version: number;
  };
}

/** What each of the item surface's events carries. */
export interface ItemSurfaceEvents {
  deleteItem: {
    id: string;
  };
  updateItem: {
    title: string;
    day: string;
    at: string;
    assigneeIds: string[];
    estimate: number | null;
    cost: Money | null;
    finishedAt: string;
    done: boolean;
    notes: string;
    version: number;
    id: string;
  };
}

/** The item surface, for its binding: its data, its events, and what fills each path (its data block). */
export type ItemSurface = {
  data: ItemSurfaceData;
  events: ItemSurfaceEvents;
  sources: {
    item: { query: "item" };
    itemId: { param: "itemId" };
    itemDraft: { draft: "item" };
  };
};

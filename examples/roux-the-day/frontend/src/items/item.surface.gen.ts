// Generated from item.surface.json and the typed catalog. Do not edit.
import type { IsoDate, Money } from "@jwcarman/roux-web/surface";

/** What the item surface shows, by top-level path: each is bound to a query or kept locally. */
export interface ItemSurfaceData {
  item: {
    title: string;
    canDelete: boolean;
    canEdit: boolean;
    people: {
      label: string;
      value: string;
      description?: string;
      inactive?: boolean;
    }[];
  };
  itemDraft: {
    title: string;
    day: IsoDate;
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
  deleteItem: Record<string, never>;
  updateItem: {
    title: string;
    day: IsoDate;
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

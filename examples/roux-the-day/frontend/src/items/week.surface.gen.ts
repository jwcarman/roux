// Generated from week.surface.json and the typed catalog. Do not edit.
import type { Pagination } from "@jwcarman/roux-web/surface";

/** What the week surface shows, by top-level path: each is bound to a query or kept locally. */
export interface WeekSurfaceData {
  whose: string;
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
  week: string;
  view: string;
  layout: string;
  itemsArgs: {
    from: string;
    to: string;
  };
}

/** What each of the week surface's events carries. */
export type WeekSurfaceEvents = Record<string, never>;

/** The week surface, for its binding: its data, its events, and what fills each path (its data block). */
export type WeekSurface = {
  data: WeekSurfaceData;
  events: WeekSurfaceEvents;
  sources: {
    whose: { url: "whose" };
    items: { query: "items" };
    week: { url: "week" };
    view: { url: "view" };
    layout: { url: "layout" };
    itemsArgs: { argsOf: "items" };
  };
};

// Generated from week.surface.json and the typed catalog. Do not edit.
import type { IsoDate, Pagination } from "@jwcarman/roux-web/surface";

/** What the week surface shows, by top-level path: each is bound to a query or kept locally. */
export interface WeekSurfaceData {
  whose: string;
  items: {
    data: {
      day: string | null;
      at: string | null;
      title: string | null;
      status: string | null;
      id: string;
    }[];
    pagination: Pagination;
  };
  week: IsoDate;
  view: string;
  layout: string;
  itemsArgs: {
    from: IsoDate;
    to: IsoDate;
  };
}

/** What each of the week surface's events carries. */
export type WeekSurfaceEvents = Record<string, never>;

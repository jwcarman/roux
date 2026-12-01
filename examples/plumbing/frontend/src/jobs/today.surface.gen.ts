// Generated from today.surface.json and the typed catalog. Do not edit.
import type { Pagination } from "@jwcarman/roux-web/surface";

/** What the today surface shows, by top-level path: each is bound to a query or kept locally. */
export interface TodaySurfaceData {
  jobs: {
    data: {
      customerName: string;
      at: string | null;
      propertyLabel: string | null;
      work: string | null;
      status: string | null;
      id: string;
    }[];
    pagination: Pagination;
  };
}

/** What each of the today surface's events carries. */
export type TodaySurfaceEvents = Record<string, never>;

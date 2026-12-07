// Generated from today.surface.json and the typed catalog. Do not edit.
import type { Pagination } from "@jwcarman/roux-web/surface";

/** What the today surface shows, by top-level path: each is bound to a query or kept locally. */
export interface TodaySurfaceData {
  jobs: {
    data: {
      at: string;
      customerName: string;
      id: string;
      propertyLabel: string;
      status: "Scheduled" | "On site" | "Done";
      work: string;
    }[];
    pagination: Pagination;
  };
}

/** What each of the today surface's events carries. */
export type TodaySurfaceEvents = Record<string, never>;

/** The today surface, for its binding: its data, its events, and what fills each path (its data block). */
export type TodaySurface = {
  data: TodaySurfaceData;
  events: TodaySurfaceEvents;
  sources: {
    jobs: { query: "myJobs" };
  };
};

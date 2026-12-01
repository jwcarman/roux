// Generated from jobs.surface.json and the typed catalog. Do not edit.
import type { IsoDate, Pagination } from "@jwcarman/roux-web/surface";

/** What the jobs surface shows, by top-level path: each is bound to a query or kept locally. */
export interface JobsSurfaceData {
  waiting: {
    data: {
      reference: string | null;
      id: string;
      customerName: string | null;
      propertyLabel: string | null;
      work: string | null;
    }[];
    pagination: Pagination;
  };
  waitingArgs: {
    pageIndex: number;
    sortBy: string;
    sortDirection: string;
  };
  booked: {
    data: {
      day: string | null;
      at: string | null;
      summary: string | null;
      status: string | null;
      id: string;
    }[];
    pagination: Pagination;
  };
  week: IsoDate;
  view: string;
  layout: string;
  bookedArgs: {
    from: IsoDate;
    to: IsoDate;
  };
}

/** What each of the jobs surface's events carries. */
export type JobsSurfaceEvents = Record<string, never>;

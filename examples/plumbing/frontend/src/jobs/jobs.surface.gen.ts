// Generated from jobs.surface.json and the typed catalog. Do not edit.
import type { Pagination } from "@jwcarman/roux-web/surface";

/** What the jobs surface shows, by top-level path: each is bound to a query or kept locally. */
export interface JobsSurfaceData {
  waiting: {
    data: {
      at: string | null;
      customerName: string;
      day: string | null;
      id: string;
      number: number;
      plumberName: string | null;
      propertyLabel: string;
      reference: string;
      status: "To schedule" | "Scheduled" | "On site" | "Done" | "Cancelled";
      summary: string;
      version: number;
      work: string;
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
      at: string | null;
      customerName: string;
      day: string | null;
      id: string;
      number: number;
      plumberName: string | null;
      propertyLabel: string;
      reference: string;
      status: "To schedule" | "Scheduled" | "On site" | "Done" | "Cancelled";
      summary: string;
      version: number;
      work: string;
    }[];
    pagination: Pagination;
  };
  week: string;
  view: string;
  layout: string;
  bookedArgs: {
    from: string;
    to: string;
  };
}

/** What each of the jobs surface's events carries. */
export type JobsSurfaceEvents = Record<string, never>;

/** The jobs surface, for its binding: its data, its events, and what fills each path (its data block). */
export type JobsSurface = {
  data: JobsSurfaceData;
  events: JobsSurfaceEvents;
  sources: {
    waiting: { query: "jobs" };
    waitingArgs: { argsOf: "waiting" };
    booked: { query: "jobs" };
    week: { url: "week" };
    view: { url: "view" };
    layout: { url: "layout" };
    bookedArgs: { argsOf: "booked" };
  };
};

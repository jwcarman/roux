// Generated from dashboard.surface.json and the typed catalog. Do not edit.
import type { Money } from "@jwcarman/roux-web/surface";

/** What the dashboard surface shows, by top-level path: each is bound to a query or kept locally. */
export interface DashboardSurfaceData {
  invoiceSummary: {
    ages: {
      age: string;
      owed: Money;
    }[];
    anyOverdue: boolean;
    months: {
      invoiced: Money;
      month: string;
      paid: Money;
    }[];
    overdue: Money;
    owed: Money;
  };
  summary: {
    months: {
      lost: Money;
      month: string;
      sent: Money;
      won: Money;
    }[];
    openCount: number;
    openValue: Money;
    wonValue: Money;
  };
  jobSummary: {
    plumbers: {
      name: string;
      onSite: number;
      scheduled: number;
    }[];
    weeks: {
      booked: number;
      week: string;
    }[];
  };
}

/** What each of the dashboard surface's events carries. */
export type DashboardSurfaceEvents = Record<string, never>;

/** The dashboard surface, for its binding: its data, its events, and what fills each path (its data block). */
export type DashboardSurface = {
  data: DashboardSurfaceData;
  events: DashboardSurfaceEvents;
  sources: {
    invoiceSummary: { query: "invoiceSummary" };
    summary: { query: "estimateSummary" };
    jobSummary: { query: "jobSummary" };
  };
};

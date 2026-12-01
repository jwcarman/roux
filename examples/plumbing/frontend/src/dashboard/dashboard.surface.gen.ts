// Generated from dashboard.surface.json and the typed catalog. Do not edit.
import type { Money } from "@jwcarman/roux-web/surface";

/** What the dashboard surface shows, by top-level path: each is bound to a query or kept locally. */
export interface DashboardSurfaceData {
  summary: {
    openCount: number;
    openValue: Money;
    wonValue: Money;
    months: {
      month: string;
      sent: Money | null;
      won: Money | null;
      lost: Money | null;
    }[];
  };
  jobSummary: {
    weeks: {
      week: string;
      booked: number | null;
    }[];
    plumbers: {
      name: string;
      scheduled: number | null;
      onSite: number | null;
    }[];
  };
}

/** What each of the dashboard surface's events carries. */
export type DashboardSurfaceEvents = Record<string, never>;

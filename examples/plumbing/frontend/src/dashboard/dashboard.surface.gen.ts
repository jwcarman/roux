// Generated from dashboard.surface.json and the typed catalog. Do not edit.
import type { Money } from "@jwcarman/roux-web/surface";

/** What the dashboard surface shows, by top-level path: each is bound to a query or kept locally. */
export interface DashboardSurfaceData {
  invoiceSummary: {
    owed: Money;
    overdue: Money;
    anyOverdue: boolean;
    months: {
      month: string | number;
      invoiced: Money;
      paid: Money;
    }[];
    ages: {
      age: string | number;
      owed: Money;
    }[];
  };
  summary: {
    openValue: Money;
    wonValue: Money;
    months: {
      month: string | number;
      sent: Money;
      won: Money;
      lost: Money;
    }[];
  };
  jobSummary: {
    weeks: {
      week: string | number;
      booked: number;
    }[];
    plumbers: {
      name: string | number;
      scheduled: number;
      onSite: number;
    }[];
  };
}

/** What each of the dashboard surface's events carries. */
export type DashboardSurfaceEvents = Record<string, never>;

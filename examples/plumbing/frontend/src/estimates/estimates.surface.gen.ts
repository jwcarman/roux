// Generated from estimates.surface.json and the typed catalog. Do not edit.
import type { Money, Pagination } from "@jwcarman/roux-web/surface";

/** What the estimates surface shows, by top-level path: each is bound to a query or kept locally. */
export interface EstimatesSurfaceData {
  estimatesArgs: {
    search: string;
    status: string;
    pageIndex: number;
    sortBy: string;
    sortDirection: string;
  };
  estimates: {
    data: {
      customerName: string;
      expiresOn: string | null;
      id: string;
      number: number;
      propertyLabel: string;
      reference: string;
      status: "Draft" | "Sent" | "Accepted" | "Declined";
      total: Money;
      version: number;
    }[];
    pagination: Pagination;
  };
}

/** What each of the estimates surface's events carries. */
export type EstimatesSurfaceEvents = Record<string, never>;

/** The estimates surface, for its binding: its data, its events, and what fills each path (its data block). */
export type EstimatesSurface = {
  data: EstimatesSurfaceData;
  events: EstimatesSurfaceEvents;
  sources: {
    estimatesArgs: { argsOf: "estimates" };
    estimates: { query: "estimates" };
  };
};

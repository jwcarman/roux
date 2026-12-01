// Generated from estimates.surface.json and the typed catalog. Do not edit.
import type { IsoDate, Money, Pagination } from "@jwcarman/roux-web/surface";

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
      reference: string | null;
      id: string;
      customerName: string | null;
      propertyLabel: string | null;
      status: string | null;
      expiresOn: IsoDate | null;
      total: Money | null;
    }[];
    pagination: Pagination;
  };
}

/** What each of the estimates surface's events carries. */
export type EstimatesSurfaceEvents = Record<string, never>;

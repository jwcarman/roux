// Generated from priceBook.surface.json and the typed catalog. Do not edit.
import type { Money, Pagination } from "@jwcarman/roux-web/surface";

/** What the priceBook surface shows, by top-level path: each is bound to a query or kept locally. */
export interface PriceBookSurfaceData {
  draft: {
    name: string;
    description: string;
    price: Money | null;
    taxable: boolean;
  };
  priceItemsArgs: {
    search: string;
    status: string;
    pageIndex: number;
    sortBy: string;
    sortDirection: string;
  };
  priceItems: {
    data: {
      canRestore: boolean;
      canRetire: boolean;
      description: string;
      id: string;
      name: string;
      price: Money;
      status: "Active" | "Retired";
      taxable: boolean;
      version: number;
    }[];
    pagination: Pagination;
  };
}

/** What each of the priceBook surface's events carries. */
export interface PriceBookSurfaceEvents {
  addPriceItem: {
    name: string;
    description: string;
    price: Money | null;
    taxable: boolean;
  };
  retirePriceItem: {
    id: string;
  };
  restorePriceItem: {
    id: string;
  };
}

/** The priceBook surface, for its binding: its data, its events, and what fills each path (its data block). */
export type PriceBookSurface = {
  data: PriceBookSurfaceData;
  events: PriceBookSurfaceEvents;
  sources: {
    draft: { sends: "addPriceItem" };
    priceItemsArgs: { argsOf: "priceItems" };
    priceItems: { query: "priceItems" };
  };
};

// Generated from priceBook.surface.json and the typed catalog. Do not edit.
import type { Money, Pagination } from "@jwcarman/roux-web/surface";

/** What the priceBook surface shows, by top-level path: each is bound to a query or kept locally. */
export interface PriceBookSurfaceData {
  draft: {
    name: string;
    price: string;
    taxable: boolean;
    description: string;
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
      name: string | null;
      description: string | null;
      price: Money | null;
      status: string | null;
      id: string;
      canRetire: boolean;
      canRestore: boolean;
    }[];
    pagination: Pagination;
  };
}

/** What each of the priceBook surface's events carries. */
export interface PriceBookSurfaceEvents {
  retirePriceItem: {
    id: string;
  };
  restorePriceItem: {
    id: string;
  };
  addPriceItem: {
    name: string;
    description: string;
    price: string;
    taxable: boolean;
  };
}

// Generated from customers.surface.json and the typed catalog. Do not edit.
import type { Pagination } from "@jwcarman/roux-web/surface";

/** What the customers surface shows, by top-level path: each is bound to a query or kept locally. */
export interface CustomersSurfaceData {
  draft: {
    name: string;
    phone: string;
    email: string;
    address: string;
    city: string;
    postalCode: string;
    sendTexts: boolean;
  };
  customersArgs: {
    search: string;
    pageIndex: number;
    sortBy: string;
    sortDirection: string;
  };
  customers: {
    data: {
      name: string | null;
      firstAddress: string | null;
      phone: string | null;
      email: string | null;
      propertyCount: number | null;
      id: string;
    }[];
    pagination: Pagination;
  };
}

/** What each of the customers surface's events carries. */
export interface CustomersSurfaceEvents {
  addCustomer: {
    name: string;
    phone: string;
    email: string;
    address: string;
    city: string;
    postalCode: string;
    sendTexts: boolean;
  };
}

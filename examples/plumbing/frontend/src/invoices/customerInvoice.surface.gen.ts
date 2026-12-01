// Generated from customerInvoice.surface.json and the typed catalog. Do not edit.
import type { IsoDate, Money, Pagination } from "@jwcarman/roux-web/surface";

/** What the customerInvoice surface shows, by top-level path: each is bound to a query or kept locally. */
export interface CustomerInvoiceSurfaceData {
  invoice: {
    title: string;
    customerName: string | null;
    propertyLabel: string | null;
    status: string | null;
    sentOn: IsoDate | null;
    dueOn: IsoDate | null;
    subtotal: Money | null;
    tax: Money | null;
    total: Money | null;
    paid: Money | null;
    balance: Money | null;
  };
  lines: {
    data: {
      name: string | null;
      description: string | null;
      quantity: number | null;
      unitPrice: Money | null;
      amount: Money | null;
    }[];
    pagination: Pagination;
  };
  linesArgs: {
    pageIndex: number;
    sortBy: string;
    sortDirection: string;
  };
  payments: {
    data: {
      paidOn: IsoDate | null;
      method: string | null;
      amount: Money | null;
    }[];
    pagination: Pagination;
  };
  paymentsArgs: {
    pageIndex: number;
    sortBy: string;
    sortDirection: string;
  };
}

/** What each of the customerInvoice surface's events carries. */
export type CustomerInvoiceSurfaceEvents = Record<string, never>;

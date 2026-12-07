// Generated from customerInvoice.surface.json and the typed catalog. Do not edit.
import type { Money, Pagination } from "@jwcarman/roux-web/surface";

/** What the customerInvoice surface shows, by top-level path: each is bound to a query or kept locally. */
export interface CustomerInvoiceSurfaceData {
  invoice: {
    balance: Money;
    customerName: string;
    dueOn: string;
    id: string;
    paid: Money;
    propertyLabel: string;
    sentOn: string;
    status: "Due" | "Overdue" | "Paid";
    subtotal: Money;
    tax: Money;
    taxRate: number;
    title: string;
    total: Money;
  };
  lines: {
    data: {
      amount: Money;
      canRemove: boolean;
      description: string;
      id: string;
      name: string;
      quantity: number;
      taxable: boolean;
      unitPrice: Money;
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
      amount: Money;
      id: string;
      method: string;
      paidOn: string;
    }[];
    pagination: Pagination;
  };
  paymentsArgs: {
    pageIndex: number;
    sortBy: string;
    sortDirection: string;
  };
  token: string;
}

/** What each of the customerInvoice surface's events carries. */
export type CustomerInvoiceSurfaceEvents = Record<string, never>;

/** The customerInvoice surface, for its binding: its data, its events, and what fills each path (its data block). */
export type CustomerInvoiceSurface = {
  data: CustomerInvoiceSurfaceData;
  events: CustomerInvoiceSurfaceEvents;
  sources: {
    invoice: { query: "customerInvoice" };
    lines: { query: "customerInvoiceLines" };
    linesArgs: { argsOf: "lines" };
    payments: { query: "customerPayments" };
    paymentsArgs: { argsOf: "payments" };
    token: { param: "token" };
  };
};

// Generated from invoices.surface.json and the typed catalog. Do not edit.
import type { Money, Pagination } from "@jwcarman/roux-web/surface";

/** What the invoices surface shows, by top-level path: each is bound to a query or kept locally. */
export interface InvoicesSurfaceData {
  ready: {
    data: {
      customerName: string;
      doneAt: string;
      id: string;
      propertyLabel: string;
      reference: string;
      work: string;
    }[];
    pagination: Pagination;
  };
  readyArgs: {
    pageIndex: number;
    sortBy: string;
    sortDirection: string;
  };
  invoicesArgs: {
    search: string;
    status: string;
    pageIndex: number;
    sortBy: string;
    sortDirection: string;
  };
  invoices: {
    data: {
      balance: Money;
      customerName: string;
      dueOn: string | null;
      id: string;
      jobReference: string;
      propertyLabel: string;
      reference: string;
      status: "Draft" | "Sent" | "Overdue" | "Paid" | "Void";
      total: Money;
      version: number;
    }[];
    pagination: Pagination;
  };
}

/** What each of the invoices surface's events carries. */
export interface InvoicesSurfaceEvents {
  createInvoice: {
    jobId: string;
  };
}

/** The invoices surface, for its binding: its data, its events, and what fills each path (its data block). */
export type InvoicesSurface = {
  data: InvoicesSurfaceData;
  events: InvoicesSurfaceEvents;
  sources: {
    ready: { query: "readyToInvoice" };
    readyArgs: { argsOf: "ready" };
    invoicesArgs: { argsOf: "invoices" };
    invoices: { query: "invoices" };
  };
};

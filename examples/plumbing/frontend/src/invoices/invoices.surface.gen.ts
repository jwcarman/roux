// Generated from invoices.surface.json and the typed catalog. Do not edit.
import type { IsoDate, Money, Pagination } from "@jwcarman/roux-web/surface";

/** What the invoices surface shows, by top-level path: each is bound to a query or kept locally. */
export interface InvoicesSurfaceData {
  ready: {
    data: {
      reference: string | null;
      customerName: string | null;
      work: string | null;
      doneAt: string | null;
      id: string;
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
      reference: string | null;
      customerName: string | null;
      jobReference: string | null;
      status: string | null;
      dueOn: IsoDate | null;
      total: Money | null;
      balance: Money | null;
      id: string;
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

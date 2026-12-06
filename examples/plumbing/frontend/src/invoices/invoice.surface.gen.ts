// Generated from invoice.surface.json and the typed catalog. Do not edit.
import type { IsoDate, Money, Pagination } from "@jwcarman/roux-web/surface";

/** What the invoice surface shows, by top-level path: each is bound to a query or kept locally. */
export interface InvoiceSurfaceData {
  invoice: {
    title: string;
    canSend: boolean;
    canResend: boolean;
    canPay: boolean;
    canVoid: boolean;
    canReissue: boolean;
    canEdit: boolean;
    customerName: string | null;
    propertyLabel: string | null;
    jobReference: string | null;
    status: string | null;
    sentOn: IsoDate | null;
    dueOn: IsoDate | null;
    viewedAt: string | null;
    delivery: string | null;
    deliveryNote: string | null;
    subtotal: Money | null;
    tax: Money | null;
    total: Money | null;
    paid: Money | null;
    balance: Money | null;
  };
  paymentDraft: {
    amount: Money | null;
    paidOn: IsoDate;
    method: string;
  };
  serviceDraft: {
    priceItemId: string;
    quantity: number | null;
  };
  customDraft: {
    name: string;
    description: string;
    unitPrice: Money | null;
    quantity: number | null;
    taxable: boolean;
  };
  lines: {
    data: {
      name: string | null;
      description: string | null;
      quantity: number | null;
      unitPrice: Money | null;
      amount: Money | null;
      id: string;
      canRemove: boolean;
    }[];
    pagination: Pagination;
  };
  linesArgs: {
    pageIndex: number;
    sortBy: string;
    sortDirection: string;
  };
  priceChoices: {
    items: {
      label: string;
      value: string;
      description?: string;
      inactive?: boolean;
    }[];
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

/** What each of the invoice surface's events carries. */
export interface InvoiceSurfaceEvents {
  sendInvoice: Record<string, never>;
  resendInvoice: Record<string, never>;
  recordPayment: {
    amount: Money | null;
    paidOn: IsoDate;
    method: string;
  };
  voidInvoice: Record<string, never>;
  reissueInvoice: Record<string, never>;
  addInvoicePriceBookLine: {
    priceItemId: string;
    quantity: number | null;
  };
  addInvoiceCustomLine: {
    name: string;
    description: string;
    unitPrice: Money | null;
    quantity: number | null;
    taxable: boolean;
  };
  removeInvoiceLine: {
    id: string;
  };
}

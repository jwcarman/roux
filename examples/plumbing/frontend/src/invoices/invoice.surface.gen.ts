// Generated from invoice.surface.json and the typed catalog. Do not edit.
import type { Money, Pagination } from "@jwcarman/roux-web/surface";

/** What the invoice surface shows, by top-level path: each is bound to a query or kept locally. */
export interface InvoiceSurfaceData {
  invoice: {
    balance: Money;
    canEdit: boolean;
    canPay: boolean;
    canReissue: boolean;
    canResend: boolean;
    canSend: boolean;
    canVoid: boolean;
    customerId: string;
    customerName: string;
    delivery: "delivered" | "sent" | "sending" | "not_delivered" | null;
    deliveryNote: string | null;
    dueOn: string | null;
    id: string;
    jobId: string;
    jobReference: string;
    lineCount: number;
    paid: Money;
    propertyLabel: string;
    reference: string;
    reissuedAsId: string | null;
    sentOn: string | null;
    status: "Draft" | "Sent" | "Overdue" | "Paid" | "Void";
    subtotal: Money;
    tax: Money;
    title: string;
    total: Money;
    version: number;
    viewedAt: string | null;
  };
  invoiceId: string;
  paymentDraft: {
    amount: Money | null;
    paidOn: string;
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
  priceChoices: {
    items: {
      label: string;
      value: string;
    }[];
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
}

/** What each of the invoice surface's events carries. */
export interface InvoiceSurfaceEvents {
  sendInvoice: {
    id: string;
  };
  resendInvoice: {
    id: string;
  };
  recordPayment: {
    amount: Money | null;
    paidOn: string;
    method: string;
    invoiceId: string;
  };
  voidInvoice: {
    id: string;
  };
  reissueInvoice: {
    id: string;
  };
  addInvoicePriceBookLine: {
    priceItemId: string;
    quantity: number | null;
    invoiceId: string;
  };
  addInvoiceCustomLine: {
    name: string;
    description: string;
    unitPrice: Money | null;
    quantity: number | null;
    taxable: boolean;
    invoiceId: string;
  };
  removeInvoiceLine: {
    id: string;
  };
}

/** The invoice surface, for its binding: its data, its events, and what fills each path (its data block). */
export type InvoiceSurface = {
  data: InvoiceSurfaceData;
  events: InvoiceSurfaceEvents;
  sources: {
    invoice: { query: "invoice" };
    invoiceId: { param: "invoiceId" };
    paymentDraft: { sends: "recordPayment" };
    serviceDraft: { sends: "addInvoicePriceBookLine" };
    customDraft: { sends: "addInvoiceCustomLine" };
    lines: { query: "invoiceLines" };
    linesArgs: { argsOf: "lines" };
    priceChoices: { query: "priceChoices" };
    payments: { query: "payments" };
    paymentsArgs: { argsOf: "payments" };
  };
};

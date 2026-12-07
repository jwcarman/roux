// Generated from estimate.surface.json and the typed catalog. Do not edit.
import type { Money, Pagination } from "@jwcarman/roux-web/surface";

/** What the estimate surface shows, by top-level path: each is bound to a query or kept locally. */
export interface EstimateSurfaceData {
  estimate: {
    canDecide: boolean;
    canEdit: boolean;
    canResend: boolean;
    canSend: boolean;
    customerId: string;
    customerName: string;
    declineReason: string | null;
    delivery: "delivered" | "sent" | "sending" | "not_delivered" | null;
    deliveryNote: string | null;
    expiresOn: string | null;
    id: string;
    lineCount: number;
    number: number;
    propertyLabel: string;
    signedBy: string | null;
    status: "Draft" | "Sent" | "Expired" | "Accepted" | "Declined";
    subtotal: Money;
    tax: Money;
    taxRate: number;
    title: string;
    total: Money;
    version: number;
    viewedAt: string | null;
  };
  estimateId: string;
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
}

/** What each of the estimate surface's events carries. */
export interface EstimateSurfaceEvents {
  sendEstimate: {
    id: string;
  };
  resendEstimate: {
    id: string;
  };
  acceptEstimate: {
    id: string;
  };
  declineEstimate: {
    id: string;
  };
  addPriceBookLine: {
    priceItemId: string;
    quantity: number | null;
    estimateId: string;
  };
  addCustomLine: {
    name: string;
    description: string;
    unitPrice: Money | null;
    quantity: number | null;
    taxable: boolean;
    estimateId: string;
  };
  removeLine: {
    id: string;
  };
}

/** The estimate surface, for its binding: its data, its events, and what fills each path (its data block). */
export type EstimateSurface = {
  data: EstimateSurfaceData;
  events: EstimateSurfaceEvents;
  sources: {
    estimate: { query: "estimate" };
    estimateId: { param: "estimateId" };
    serviceDraft: { sends: "addPriceBookLine" };
    customDraft: { sends: "addCustomLine" };
    lines: { query: "estimateLines" };
    linesArgs: { argsOf: "lines" };
    priceChoices: { query: "priceChoices" };
  };
};

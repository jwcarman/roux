// Generated from estimate.surface.json and the typed catalog. Do not edit.
import type { IsoDate, Money, Pagination } from "@jwcarman/roux-web/surface";

/** What the estimate surface shows, by top-level path: each is bound to a query or kept locally. */
export interface EstimateSurfaceData {
  estimate: {
    title: string;
    canSend: boolean;
    canResend: boolean;
    canDecide: boolean;
    canEdit: boolean;
    customerName: string | null;
    propertyLabel: string | null;
    status: string | null;
    expiresOn: IsoDate | null;
    viewedAt: string | null;
    delivery: string | null;
    signedBy: string | null;
    declineReason: string | null;
    deliveryNote: string | null;
    subtotal: Money | null;
    tax: Money | null;
    total: Money | null;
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
}

/** What each of the estimate surface's events carries. */
export interface EstimateSurfaceEvents {
  sendEstimate: Record<string, never>;
  resendEstimate: Record<string, never>;
  acceptEstimate: Record<string, never>;
  declineEstimate: Record<string, never>;
  addPriceBookLine: {
    priceItemId: string;
    quantity: number | null;
  };
  addCustomLine: {
    name: string;
    description: string;
    unitPrice: Money | null;
    quantity: number | null;
    taxable: boolean;
  };
  removeLine: {
    id: string;
  };
}

// Generated from customerEstimate.surface.json and the typed catalog. Do not edit.
import type { Money, Pagination } from "@jwcarman/roux-web/surface";

/** What the customerEstimate surface shows, by top-level path: each is bound to a query or kept locally. */
export interface CustomerEstimateSurfaceData {
  estimate: {
    canDecide: boolean;
    customerName: string;
    decidedOn: string | null;
    declineReason: string | null;
    expiresOn: string;
    id: string;
    propertyLabel: string;
    sentOn: string;
    signedBy: string | null;
    status: "Open" | "Accepted" | "Declined";
    subtotal: Money;
    tax: Money;
    taxRate: number;
    title: string;
    total: Money;
  };
  acceptDraft: {
    signedBy: string;
  };
  token: string;
  declineDraft: {
    reason: string;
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
}

/** What each of the customerEstimate surface's events carries. */
export interface CustomerEstimateSurfaceEvents {
  customerAcceptEstimate: {
    signedBy: string;
    token: string;
  };
  customerDeclineEstimate: {
    reason: string;
    token: string;
  };
}

/** The customerEstimate surface, for its binding: its data, its events, and what fills each path (its data block). */
export type CustomerEstimateSurface = {
  data: CustomerEstimateSurfaceData;
  events: CustomerEstimateSurfaceEvents;
  sources: {
    estimate: { query: "customerEstimate" };
    acceptDraft: { sends: "customerAcceptEstimate" };
    token: { param: "token" };
    declineDraft: { sends: "customerDeclineEstimate" };
    lines: { query: "customerEstimateLines" };
    linesArgs: { argsOf: "lines" };
  };
};

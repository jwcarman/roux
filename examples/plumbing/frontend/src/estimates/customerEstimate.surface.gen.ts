// Generated from customerEstimate.surface.json and the typed catalog. Do not edit.
import type { IsoDate, Money, Pagination } from "@jwcarman/roux-web/surface";

/** What the customerEstimate surface shows, by top-level path: each is bound to a query or kept locally. */
export interface CustomerEstimateSurfaceData {
  estimate: {
    title: string;
    canDecide: boolean;
    customerName: string | null;
    propertyLabel: string | null;
    status: string | null;
    sentOn: IsoDate | null;
    expiresOn: IsoDate | null;
    signedBy: string | null;
    decidedOn: IsoDate | null;
    declineReason: string | null;
    subtotal: Money | null;
    tax: Money | null;
    total: Money | null;
  };
  acceptDraft: {
    signedBy: string;
  };
  declineDraft: {
    reason: string;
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
}

/** What each of the customerEstimate surface's events carries. */
export interface CustomerEstimateSurfaceEvents {
  customerAcceptEstimate: {
    signedBy: string;
  };
  customerDeclineEstimate: {
    reason: string;
  };
}

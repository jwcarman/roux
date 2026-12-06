// Generated from customer.surface.json and the typed catalog. Do not edit.
import type { IsoDate, Money, Pagination } from "@jwcarman/roux-web/surface";

/** What the customer surface shows, by top-level path: each is bound to a query or kept locally. */
export interface CustomerSurfaceData {
  customer: {
    name: string;
    phone: string | null;
    sendTexts: boolean | null;
    email: string | null;
  };
  contactDraft: {
    name: string;
    phone: string;
    email: string;
    sendTexts: boolean;
    version: number;
  };
  estimateDraft: {
    propertyId: string;
  };
  draft: {
    address: string;
    city: string;
    postalCode: string;
    note: string;
  };
  properties: {
    data: {
      address: string | null;
      city: string | null;
      postalCode: string | null;
      note: string | null;
    }[];
    pagination: Pagination;
  };
  propertiesArgs: {
    pageIndex: number;
    sortBy: string;
    sortDirection: string;
  };
  estimates: {
    data: {
      reference: string | null;
      propertyLabel: string | null;
      status: string | null;
      expiresOn: IsoDate | null;
      total: Money | null;
      id: string;
    }[];
    pagination: Pagination;
  };
  estimatesArgs: {
    pageIndex: number;
    sortBy: string;
    sortDirection: string;
  };
  propertyChoices: {
    properties: {
      label: string;
      value: string;
      description?: string;
      inactive?: boolean;
    }[];
  };
}

/** What each of the customer surface's events carries. */
export interface CustomerSurfaceEvents {
  editCustomer: {
    name: string;
    phone: string;
    email: string;
    sendTexts: boolean;
    version: number;
  };
  createEstimate: {
    propertyId: string;
  };
  addProperty: {
    address: string;
    city: string;
    postalCode: string;
    note: string;
  };
}

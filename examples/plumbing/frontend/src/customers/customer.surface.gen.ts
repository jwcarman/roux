// Generated from customer.surface.json and the typed catalog. Do not edit.
import type { Money, Pagination } from "@jwcarman/roux-web/surface";

/** What the customer surface shows, by top-level path: each is bound to a query or kept locally. */
export interface CustomerSurfaceData {
  customer: {
    email: string | null;
    id: string;
    name: string;
    phone: string | null;
    sendTexts: boolean;
    version: number;
  };
  contactDraft: {
    name: string;
    phone: string;
    email: string;
    sendTexts: boolean;
    version: number;
  };
  customerId: string;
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
      address: string;
      city: string;
      id: string;
      note: string;
      postalCode: string;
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
      customerName: string;
      expiresOn: string | null;
      id: string;
      number: number;
      propertyLabel: string;
      reference: string;
      status: "Draft" | "Sent" | "Accepted" | "Declined";
      total: Money;
      version: number;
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
    id: string;
  };
  createEstimate: {
    propertyId: string;
    customerId: string;
  };
  addProperty: {
    address: string;
    city: string;
    postalCode: string;
    note: string;
    customerId: string;
  };
}

/** The customer surface, for its binding: its data, its events, and what fills each path (its data block). */
export type CustomerSurface = {
  data: CustomerSurfaceData;
  events: CustomerSurfaceEvents;
  sources: {
    customer: { query: "customer" };
    contactDraft: { draft: "customer" };
    customerId: { param: "customerId" };
    estimateDraft: { sends: "createEstimate" };
    draft: { sends: "addProperty" };
    properties: { query: "properties" };
    propertiesArgs: { argsOf: "properties" };
    estimates: { query: "estimates" };
    estimatesArgs: { argsOf: "estimates" };
    propertyChoices: { query: "propertyChoices" };
  };
};

// Generated from the contract files by roux generate. Do not edit.

import { z } from "zod";
import { boolean, email, id, integer, money, phone, text } from "@jwcarman/roux-web/form";
import type { Money } from "@jwcarman/roux-web/money";

export interface AcceptEstimate {
  id: string;
}

export interface AddCustomLine {
  estimateId: string;
  name: string;
  description?: string | null;
  unitPrice: Money;
  quantity: number;
  taxable?: boolean | null;
}

export interface AddCustomer {
  name: string;
  email?: string | null;
  phone?: string | null;
  address: string;
  city: string;
  postalCode: string;
}

export interface AddPriceBookLine {
  estimateId: string;
  priceItemId: string;
  quantity: number;
}

export interface AddPriceItem {
  name: string;
  description?: string | null;
  price: Money;
  taxable?: boolean | null;
}

export interface AddProperty {
  customerId: string;
  address: string;
  city: string;
  postalCode: string;
  note?: string | null;
}

export interface CreateEstimate {
  customerId: string;
  propertyId: string;
}

export interface Customer {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  version: number;
}

export interface CustomerAdded {
  id: string;
}

export interface CustomerArgs {
  id: string;
}

export interface CustomerRow {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  propertyCount: number;
  firstAddress: string | null;
  version: number;
}

export interface DeclineEstimate {
  id: string;
  reason?: string | null;
}

export interface Estimate {
  id: string;
  number: number;
  title: string;
  customerId: string;
  customerName: string;
  propertyLabel: string;
  status: "Draft" | "Sent" | "Expired" | "Accepted" | "Declined";
  subtotal: Money;
  tax: Money;
  total: Money;
  taxRate: number;
  lineCount: number;
  expiresOn: string | null;
  declineReason: string | null;
  canEdit: boolean;
  canSend: boolean;
  canDecide: boolean;
  version: number;
}

export interface EstimateArgs {
  id: string;
}

export interface EstimateChanged {
  id: string;
}

export interface EstimateCreated {
  id: string;
}

export interface EstimateLineRow {
  id: string;
  name: string;
  description: string;
  quantity: number;
  unitPrice: Money;
  amount: Money;
  taxable: boolean;
  canRemove: boolean;
}

export interface EstimateLinesArgs {
  estimateId: string;
}

export interface EstimateMonth {
  month: string;
  sent: Money;
  won: Money;
  lost: Money;
}

export interface EstimateRow {
  id: string;
  number: number;
  reference: string;
  customerName: string;
  propertyLabel: string;
  status: "Draft" | "Sent" | "Accepted" | "Declined";
  total: Money;
  expiresOn: string | null;
  version: number;
}

export interface EstimateSummary {
  months: EstimateMonth[];
  openCount: number;
  openValue: Money;
  wonValue: Money;
}

export interface EstimatesArgs {
  status?: "draft" | "sent" | "accepted" | "declined";
  customerId?: string;
}

export type NoArgs = Record<string, never>;

export interface PriceChoice {
  value: string;
  label: string;
}

export interface PriceChoices {
  items: PriceChoice[];
}

export interface PriceItemAdded {
  id: string;
}

export interface PriceItemChanged {
  id: string;
}

export interface PriceItemRow {
  id: string;
  name: string;
  description: string;
  price: Money;
  taxable: boolean;
  status: "Active" | "Retired";
  canRetire: boolean;
  canRestore: boolean;
  version: number;
}

export interface PriceItemsArgs {
  status?: "active" | "retired";
}

export interface PropertiesArgs {
  customerId: string;
}

export interface PropertyAdded {
  id: string;
}

export interface PropertyChoice {
  value: string;
  label: string;
}

export interface PropertyChoices {
  properties: PropertyChoice[];
}

export interface PropertyChoicesArgs {
  customerId: string;
}

export interface PropertyRow {
  id: string;
  address: string;
  city: string;
  postalCode: string;
  note: string;
}

export interface RemoveLine {
  id: string;
}

export interface RestorePriceItem {
  id: string;
}

export interface RetirePriceItem {
  id: string;
}

export interface SendEstimate {
  id: string;
}

export interface Queries {
  customer: { kind: "lookup"; args: CustomerArgs; row: Customer; dependsOn: ["customersChanged"] };
  customers: { kind: "query"; args: NoArgs; row: CustomerRow; dependsOn: ["customersChanged"] };
  estimate: { kind: "lookup"; args: EstimateArgs; row: Estimate; dependsOn: ["estimatesChanged"] };
  estimateLines: { kind: "query"; args: EstimateLinesArgs; row: EstimateLineRow; dependsOn: ["estimatesChanged"] };
  estimateSummary: { kind: "lookup"; args: NoArgs; row: EstimateSummary; dependsOn: ["estimatesChanged"] };
  estimates: { kind: "query"; args: EstimatesArgs; row: EstimateRow; dependsOn: ["estimatesChanged"] };
  priceChoices: { kind: "lookup"; args: NoArgs; row: PriceChoices; dependsOn: ["priceBookChanged"] };
  priceItems: { kind: "query"; args: PriceItemsArgs; row: PriceItemRow; dependsOn: ["priceBookChanged"] };
  properties: { kind: "query"; args: PropertiesArgs; row: PropertyRow; dependsOn: ["customersChanged"] };
  propertyChoices: { kind: "lookup"; args: PropertyChoicesArgs; row: PropertyChoices; dependsOn: ["customersChanged"] };
}

export interface Commands {
  acceptEstimate: { input: AcceptEstimate; result: EstimateChanged; emits: ["estimatesChanged"] };
  addCustomLine: { input: AddCustomLine; result: EstimateChanged; emits: ["estimatesChanged"] };
  addCustomer: { input: AddCustomer; result: CustomerAdded; emits: ["customersChanged"] };
  addPriceBookLine: { input: AddPriceBookLine; result: EstimateChanged; emits: ["estimatesChanged"] };
  addPriceItem: { input: AddPriceItem; result: PriceItemAdded; emits: ["priceBookChanged"] };
  addProperty: { input: AddProperty; result: PropertyAdded; emits: ["customersChanged"] };
  createEstimate: { input: CreateEstimate; result: EstimateCreated; emits: ["estimatesChanged"] };
  declineEstimate: { input: DeclineEstimate; result: EstimateChanged; emits: ["estimatesChanged"] };
  removeLine: { input: RemoveLine; result: EstimateChanged; emits: ["estimatesChanged"] };
  restorePriceItem: { input: RestorePriceItem; result: PriceItemChanged; emits: ["priceBookChanged"] };
  retirePriceItem: { input: RetirePriceItem; result: PriceItemChanged; emits: ["priceBookChanged"] };
  sendEstimate: { input: SendEstimate; result: EstimateChanged; emits: ["estimatesChanged"] };
}

/** Each command's input rules, the contract's, in the server's words: a form validates with them. */
export const commandSchemas = {
  acceptEstimate: z.object({
    id: id(),
  }),
  addCustomLine: z.object({
    estimateId: id(),
    name: text().max(120),
    description: text().max(500).optional(),
    unitPrice: money(),
    quantity: integer().min(1).max(999),
    taxable: boolean().optional(),
  }),
  addCustomer: z.object({
    name: text().max(120),
    email: email().optional(),
    phone: phone().optional(),
    address: text().max(200),
    city: text().max(80),
    postalCode: text().max(20),
  }),
  addPriceBookLine: z.object({
    estimateId: id(),
    priceItemId: id(),
    quantity: integer().min(1).max(999),
  }),
  addPriceItem: z.object({
    name: text().max(120),
    description: text().max(500).optional(),
    price: money(),
    taxable: boolean().optional(),
  }),
  addProperty: z.object({
    customerId: id(),
    address: text().max(200),
    city: text().max(80),
    postalCode: text().max(20),
    note: text().max(500).optional(),
  }),
  createEstimate: z.object({
    customerId: id(),
    propertyId: id(),
  }),
  declineEstimate: z.object({
    id: id(),
    reason: text().max(500).optional(),
  }),
  removeLine: z.object({
    id: id(),
  }),
  restorePriceItem: z.object({
    id: id(),
  }),
  retirePriceItem: z.object({
    id: id(),
  }),
  sendEstimate: z.object({
    id: id(),
  }),
} as const;

/** Each query's events and each command's events and input rules, for the runtime (the types above are for the compiler). */
export const contract = {
  queries: {
    customer: { kind: "lookup", dependsOn: ["customersChanged"] },
    customers: { kind: "query", dependsOn: ["customersChanged"] },
    estimate: { kind: "lookup", dependsOn: ["estimatesChanged"] },
    estimateLines: { kind: "query", dependsOn: ["estimatesChanged"] },
    estimateSummary: { kind: "lookup", dependsOn: ["estimatesChanged"] },
    estimates: { kind: "query", dependsOn: ["estimatesChanged"] },
    priceChoices: { kind: "lookup", dependsOn: ["priceBookChanged"] },
    priceItems: { kind: "query", dependsOn: ["priceBookChanged"] },
    properties: { kind: "query", dependsOn: ["customersChanged"] },
    propertyChoices: { kind: "lookup", dependsOn: ["customersChanged"] },
  },
  commands: {
    acceptEstimate: { emits: ["estimatesChanged"], input: commandSchemas.acceptEstimate },
    addCustomLine: { emits: ["estimatesChanged"], input: commandSchemas.addCustomLine },
    addCustomer: { emits: ["customersChanged"], input: commandSchemas.addCustomer },
    addPriceBookLine: { emits: ["estimatesChanged"], input: commandSchemas.addPriceBookLine },
    addPriceItem: { emits: ["priceBookChanged"], input: commandSchemas.addPriceItem },
    addProperty: { emits: ["customersChanged"], input: commandSchemas.addProperty },
    createEstimate: { emits: ["estimatesChanged"], input: commandSchemas.createEstimate },
    declineEstimate: { emits: ["estimatesChanged"], input: commandSchemas.declineEstimate },
    removeLine: { emits: ["estimatesChanged"], input: commandSchemas.removeLine },
    restorePriceItem: { emits: ["priceBookChanged"], input: commandSchemas.restorePriceItem },
    retirePriceItem: { emits: ["priceBookChanged"], input: commandSchemas.retirePriceItem },
    sendEstimate: { emits: ["estimatesChanged"], input: commandSchemas.sendEstimate },
  },
} as const;

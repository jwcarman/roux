// Generated from the contract files by roux generate. Do not edit.

import { z } from "zod";
import { boolean, date, email, id, integer, moment, money, oneOf, phone, text, time } from "@jwcarman/roux-web/form";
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
  sendTexts?: boolean | null;
  address: string;
  city: string;
  postalCode: string;
}

export interface AddInvoiceCustomLine {
  invoiceId: string;
  name: string;
  description?: string | null;
  unitPrice: Money;
  quantity: number;
  taxable?: boolean | null;
}

export interface AddInvoicePriceBookLine {
  invoiceId: string;
  priceItemId: string;
  quantity: number;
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

export interface CancelJob {
  id: string;
  reason?: string | null;
}

export interface CorrectTimes {
  id: string;
  arrivedAt: string;
  doneAt: string;
  version: number;
}

export interface CreateEstimate {
  customerId: string;
  propertyId: string;
}

export interface CreateInvoice {
  jobId: string;
}

export interface Customer {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  sendTexts: boolean;
  version: number;
}

export interface CustomerAcceptEstimate {
  token: string;
  signedBy: string;
}

export interface CustomerAdded {
  id: string;
}

export interface CustomerArgs {
  id: string;
}

export interface CustomerChanged {
  id: string;
}

export interface CustomerDeclineEstimate {
  token: string;
  reason?: string | null;
}

export interface CustomerEstimate {
  id: string;
  title: string;
  customerName: string;
  propertyLabel: string;
  status: "Open" | "Accepted" | "Declined";
  sentOn: string;
  expiresOn: string;
  decidedOn: string | null;
  subtotal: Money;
  tax: Money;
  total: Money;
  taxRate: number;
  signedBy: string | null;
  declineReason: string | null;
  canDecide: boolean;
}

export interface CustomerEstimateArgs {
  token: string;
}

export interface CustomerEstimateLinesArgs {
  token: string;
}

export interface CustomerInvoice {
  id: string;
  title: string;
  customerName: string;
  propertyLabel: string;
  status: "Due" | "Overdue" | "Paid";
  sentOn: string;
  dueOn: string;
  subtotal: Money;
  tax: Money;
  total: Money;
  paid: Money;
  balance: Money;
  taxRate: number;
}

export interface CustomerInvoiceArgs {
  token: string;
}

export interface CustomerInvoiceLinesArgs {
  token: string;
}

export interface CustomerPaymentsArgs {
  token: string;
}

export interface CustomerRow {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  sendTexts: boolean;
  propertyCount: number;
  firstAddress: string | null;
  version: number;
}

export interface DeclineEstimate {
  id: string;
  reason?: string | null;
}

export interface EditCustomer {
  id: string;
  name: string;
  email?: string | null;
  phone?: string | null;
  sendTexts: boolean;
  version: number;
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
  signedBy: string | null;
  viewedAt: string | null;
  delivery: "delivered" | "sent" | "sending" | "not_delivered" | null;
  deliveryNote: string | null;
  canEdit: boolean;
  canSend: boolean;
  canResend: boolean;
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

export interface Invoice {
  id: string;
  title: string;
  reference: string;
  jobId: string;
  jobReference: string;
  customerId: string;
  customerName: string;
  propertyLabel: string;
  status: "Draft" | "Sent" | "Overdue" | "Paid" | "Void";
  subtotal: Money;
  tax: Money;
  total: Money;
  paid: Money;
  balance: Money;
  lineCount: number;
  sentOn: string | null;
  dueOn: string | null;
  reissuedAsId: string | null;
  viewedAt: string | null;
  delivery: "delivered" | "sent" | "sending" | "not_delivered" | null;
  deliveryNote: string | null;
  canEdit: boolean;
  canSend: boolean;
  canResend: boolean;
  canVoid: boolean;
  canReissue: boolean;
  canPay: boolean;
  version: number;
}

export interface InvoiceArgs {
  id: string;
}

export interface InvoiceChanged {
  id: string;
}

export interface InvoiceCreated {
  id: string;
}

export interface InvoiceLineRow {
  id: string;
  name: string;
  description: string;
  quantity: number;
  unitPrice: Money;
  amount: Money;
  taxable: boolean;
  canRemove: boolean;
}

export interface InvoiceLinesArgs {
  invoiceId: string;
}

export interface InvoiceMonth {
  month: string;
  invoiced: Money;
  paid: Money;
}

export interface InvoiceRow {
  id: string;
  reference: string;
  jobReference: string;
  customerName: string;
  propertyLabel: string;
  status: "Draft" | "Sent" | "Overdue" | "Paid" | "Void";
  total: Money;
  balance: Money;
  dueOn: string | null;
  version: number;
}

export interface InvoiceSummary {
  months: InvoiceMonth[];
  ages: OwedByAge[];
  owed: Money;
  overdue: Money;
  anyOverdue: boolean;
}

export interface InvoicesArgs {
  status?: "draft" | "sent" | "overdue" | "paid" | "void";
  customerId?: string;
}

export interface Job {
  id: string;
  number: number;
  title: string;
  estimateId: string;
  estimateNumber: number;
  customerId: string;
  customerName: string;
  propertyLabel: string;
  propertyNote: string;
  work: string[];
  status: "To schedule" | "Scheduled" | "On site" | "Done" | "Cancelled";
  day: string | null;
  at: string | null;
  hours: number | null;
  length: "30m" | "1h" | "1h30" | "2h" | "3h" | "4h" | "6h" | "8h" | null;
  plumberId: string | null;
  plumberName: string | null;
  arrivedAt: string | null;
  arrivalEnteredAt: string | null;
  doneAt: string | null;
  doneEnteredAt: string | null;
  hoursOnSite: number | null;
  cancelReason: string | null;
  canSchedule: boolean;
  canCancel: boolean;
  canCorrect: boolean;
  version: number;
}

export interface JobArgs {
  id: string;
}

export interface JobChanged {
  id: string;
}

export interface JobRow {
  id: string;
  number: number;
  reference: string;
  customerName: string;
  propertyLabel: string;
  work: string;
  summary: string;
  status: "To schedule" | "Scheduled" | "On site" | "Done" | "Cancelled";
  day: string | null;
  at: string | null;
  plumberName: string | null;
  version: number;
}

export interface JobSummary {
  weeks: JobWeek[];
  plumbers: PlumberHours[];
}

export interface JobWeek {
  week: string;
  booked: number;
}

export interface JobsArgs {
  status?: "toSchedule" | "scheduled" | "onSite" | "done" | "cancelled";
  from?: string;
  to?: string;
}

export interface MarkArrived {
  id: string;
  at?: string | null;
}

export interface MarkDone {
  id: string;
  at?: string | null;
}

export interface MyJob {
  id: string;
  title: string;
  customerName: string;
  customerPhone: string | null;
  propertyLabel: string;
  propertyNote: string;
  work: string[];
  status: "Scheduled" | "On site" | "Done" | "Cancelled";
  day: string;
  at: string;
  arrivedAt: string | null;
  doneAt: string | null;
  canArrive: boolean;
  canFinish: boolean;
  canSayOnMyWay: boolean;
}

export interface MyJobArgs {
  id: string;
}

export interface MyJobRow {
  id: string;
  customerName: string;
  propertyLabel: string;
  work: string;
  status: "Scheduled" | "On site" | "Done";
  at: string;
}

export type NoArgs = Record<string, never>;

export interface OnMyWay {
  id: string;
  minutes: string;
}

export interface OwedByAge {
  age: string;
  owed: Money;
}

export interface PaymentRow {
  id: string;
  paidOn: string;
  method: string;
  amount: Money;
}

export interface PaymentsArgs {
  invoiceId: string;
}

export interface PlumberChoice {
  value: string;
  label: string;
}

export interface PlumberHours {
  name: string;
  scheduled: number;
  onSite: number;
}

export interface Plumbers {
  people: PlumberChoice[];
}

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

export interface ReadyJobRow {
  id: string;
  reference: string;
  customerName: string;
  propertyLabel: string;
  work: string;
  doneAt: string;
}

export interface RecordPayment {
  invoiceId: string;
  amount: Money;
  paidOn: string;
  method: string;
}

export interface ReissueInvoice {
  id: string;
}

export interface RemoveInvoiceLine {
  id: string;
}

export interface RemoveLine {
  id: string;
}

export interface ResendEstimate {
  id: string;
}

export interface ResendInvoice {
  id: string;
}

export interface RestorePriceItem {
  id: string;
}

export interface RetirePriceItem {
  id: string;
}

export interface ScheduleJob {
  id: string;
  day: string;
  at: string;
  length: string;
  plumberId: string;
  version: number;
}

export interface SendEstimate {
  id: string;
}

export interface SendInvoice {
  id: string;
}

export interface VoidInvoice {
  id: string;
}

export interface Queries {
  customer: { kind: "lookup"; args: CustomerArgs; row: Customer; dependsOn: ["customersChanged"] };
  customerEstimate: { kind: "lookup"; args: CustomerEstimateArgs; row: CustomerEstimate; dependsOn: ["estimatesChanged"] };
  customerEstimateLines: { kind: "query"; args: CustomerEstimateLinesArgs; row: EstimateLineRow; dependsOn: ["estimatesChanged"] };
  customerInvoice: { kind: "lookup"; args: CustomerInvoiceArgs; row: CustomerInvoice; dependsOn: ["invoicesChanged"] };
  customerInvoiceLines: { kind: "query"; args: CustomerInvoiceLinesArgs; row: InvoiceLineRow; dependsOn: ["invoicesChanged"] };
  customerPayments: { kind: "query"; args: CustomerPaymentsArgs; row: PaymentRow; dependsOn: ["invoicesChanged"] };
  customers: { kind: "query"; args: NoArgs; row: CustomerRow; dependsOn: ["customersChanged"] };
  estimate: { kind: "lookup"; args: EstimateArgs; row: Estimate; dependsOn: ["estimatesChanged"] };
  estimateLines: { kind: "query"; args: EstimateLinesArgs; row: EstimateLineRow; dependsOn: ["estimatesChanged"] };
  estimateSummary: { kind: "lookup"; args: NoArgs; row: EstimateSummary; dependsOn: ["estimatesChanged"] };
  estimates: { kind: "query"; args: EstimatesArgs; row: EstimateRow; dependsOn: ["estimatesChanged"] };
  invoice: { kind: "lookup"; args: InvoiceArgs; row: Invoice; dependsOn: ["invoicesChanged"] };
  invoiceLines: { kind: "query"; args: InvoiceLinesArgs; row: InvoiceLineRow; dependsOn: ["invoicesChanged"] };
  invoiceSummary: { kind: "lookup"; args: NoArgs; row: InvoiceSummary; dependsOn: ["invoicesChanged"] };
  invoices: { kind: "query"; args: InvoicesArgs; row: InvoiceRow; dependsOn: ["invoicesChanged"] };
  job: { kind: "lookup"; args: JobArgs; row: Job; dependsOn: ["jobsChanged"] };
  jobSummary: { kind: "lookup"; args: NoArgs; row: JobSummary; dependsOn: ["jobsChanged"] };
  jobs: { kind: "query"; args: JobsArgs; row: JobRow; dependsOn: ["jobsChanged"] };
  myJob: { kind: "lookup"; args: MyJobArgs; row: MyJob; dependsOn: ["jobsChanged"] };
  myJobs: { kind: "query"; args: NoArgs; row: MyJobRow; dependsOn: ["jobsChanged"] };
  payments: { kind: "query"; args: PaymentsArgs; row: PaymentRow; dependsOn: ["invoicesChanged"] };
  plumbers: { kind: "lookup"; args: NoArgs; row: Plumbers; dependsOn: [] };
  priceChoices: { kind: "lookup"; args: NoArgs; row: PriceChoices; dependsOn: ["priceBookChanged"] };
  priceItems: { kind: "query"; args: PriceItemsArgs; row: PriceItemRow; dependsOn: ["priceBookChanged"] };
  properties: { kind: "query"; args: PropertiesArgs; row: PropertyRow; dependsOn: ["customersChanged"] };
  propertyChoices: { kind: "lookup"; args: PropertyChoicesArgs; row: PropertyChoices; dependsOn: ["customersChanged"] };
  readyToInvoice: { kind: "query"; args: NoArgs; row: ReadyJobRow; dependsOn: ["invoicesChanged", "jobsChanged"] };
}

export interface Commands {
  acceptEstimate: { input: AcceptEstimate; result: EstimateChanged; emits: ["estimatesChanged"] };
  addCustomLine: { input: AddCustomLine; result: EstimateChanged; emits: ["estimatesChanged"] };
  addCustomer: { input: AddCustomer; result: CustomerAdded; emits: ["customersChanged"] };
  addInvoiceCustomLine: { input: AddInvoiceCustomLine; result: InvoiceChanged; emits: ["invoicesChanged"] };
  addInvoicePriceBookLine: { input: AddInvoicePriceBookLine; result: InvoiceChanged; emits: ["invoicesChanged"] };
  addPriceBookLine: { input: AddPriceBookLine; result: EstimateChanged; emits: ["estimatesChanged"] };
  addPriceItem: { input: AddPriceItem; result: PriceItemAdded; emits: ["priceBookChanged"] };
  addProperty: { input: AddProperty; result: PropertyAdded; emits: ["customersChanged"] };
  cancelJob: { input: CancelJob; result: JobChanged; emits: ["jobsChanged"] };
  correctTimes: { input: CorrectTimes; result: JobChanged; emits: ["jobsChanged"] };
  createEstimate: { input: CreateEstimate; result: EstimateCreated; emits: ["estimatesChanged"] };
  createInvoice: { input: CreateInvoice; result: InvoiceCreated; emits: ["invoicesChanged"] };
  customerAcceptEstimate: { input: CustomerAcceptEstimate; result: EstimateChanged; emits: ["estimatesChanged"] };
  customerDeclineEstimate: { input: CustomerDeclineEstimate; result: EstimateChanged; emits: ["estimatesChanged"] };
  declineEstimate: { input: DeclineEstimate; result: EstimateChanged; emits: ["estimatesChanged"] };
  editCustomer: { input: EditCustomer; result: CustomerChanged; emits: ["customersChanged"] };
  markArrived: { input: MarkArrived; result: JobChanged; emits: ["jobsChanged"] };
  markDone: { input: MarkDone; result: JobChanged; emits: ["jobsChanged"] };
  onMyWay: { input: OnMyWay; result: JobChanged; emits: [] };
  recordPayment: { input: RecordPayment; result: InvoiceChanged; emits: ["invoicesChanged"] };
  reissueInvoice: { input: ReissueInvoice; result: InvoiceCreated; emits: ["invoicesChanged"] };
  removeInvoiceLine: { input: RemoveInvoiceLine; result: InvoiceChanged; emits: ["invoicesChanged"] };
  removeLine: { input: RemoveLine; result: EstimateChanged; emits: ["estimatesChanged"] };
  resendEstimate: { input: ResendEstimate; result: EstimateChanged; emits: ["estimatesChanged"] };
  resendInvoice: { input: ResendInvoice; result: InvoiceChanged; emits: ["invoicesChanged"] };
  restorePriceItem: { input: RestorePriceItem; result: PriceItemChanged; emits: ["priceBookChanged"] };
  retirePriceItem: { input: RetirePriceItem; result: PriceItemChanged; emits: ["priceBookChanged"] };
  scheduleJob: { input: ScheduleJob; result: JobChanged; emits: ["jobsChanged"] };
  sendEstimate: { input: SendEstimate; result: EstimateChanged; emits: ["estimatesChanged"] };
  sendInvoice: { input: SendInvoice; result: InvoiceChanged; emits: ["invoicesChanged"] };
  voidInvoice: { input: VoidInvoice; result: InvoiceChanged; emits: ["invoicesChanged"] };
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
    sendTexts: boolean().optional(),
    address: text().max(200),
    city: text().max(80),
    postalCode: text().max(20),
  }),
  addInvoiceCustomLine: z.object({
    invoiceId: id(),
    name: text().max(120),
    description: text().max(500).optional(),
    unitPrice: money(),
    quantity: integer().min(1).max(999),
    taxable: boolean().optional(),
  }),
  addInvoicePriceBookLine: z.object({
    invoiceId: id(),
    priceItemId: id(),
    quantity: integer().min(1).max(999),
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
  cancelJob: z.object({
    id: id(),
    reason: text().max(500).optional(),
  }),
  correctTimes: z.object({
    id: id(),
    arrivedAt: moment(),
    doneAt: moment(),
    version: integer(),
  }),
  createEstimate: z.object({
    customerId: id(),
    propertyId: id(),
  }),
  createInvoice: z.object({
    jobId: id(),
  }),
  customerAcceptEstimate: z.object({
    token: text(),
    signedBy: text().max(100),
  }),
  customerDeclineEstimate: z.object({
    token: text(),
    reason: text().max(500).optional(),
  }),
  declineEstimate: z.object({
    id: id(),
    reason: text().max(500).optional(),
  }),
  editCustomer: z.object({
    id: id(),
    name: text().max(120),
    email: email().optional(),
    phone: phone().optional(),
    sendTexts: boolean(),
    version: integer(),
  }),
  markArrived: z.object({
    id: id(),
    at: moment().optional(),
  }),
  markDone: z.object({
    id: id(),
    at: moment().optional(),
  }),
  onMyWay: z.object({
    id: id(),
    minutes: oneOf(["15", "30", "45"]),
  }),
  recordPayment: z.object({
    invoiceId: id(),
    amount: money(),
    paidOn: date(),
    method: oneOf(["Cash", "Check", "Card"]),
  }),
  reissueInvoice: z.object({
    id: id(),
  }),
  removeInvoiceLine: z.object({
    id: id(),
  }),
  removeLine: z.object({
    id: id(),
  }),
  resendEstimate: z.object({
    id: id(),
  }),
  resendInvoice: z.object({
    id: id(),
  }),
  restorePriceItem: z.object({
    id: id(),
  }),
  retirePriceItem: z.object({
    id: id(),
  }),
  scheduleJob: z.object({
    id: id(),
    day: date(),
    at: time(),
    length: oneOf(["30m", "1h", "1h30", "2h", "3h", "4h", "6h", "8h"]),
    plumberId: id(),
    version: integer(),
  }),
  sendEstimate: z.object({
    id: id(),
  }),
  sendInvoice: z.object({
    id: id(),
  }),
  voidInvoice: z.object({
    id: id(),
  }),
} as const;

/** Each query's events and each command's events and input rules, for the runtime (the types above are for the compiler). */
export const contract = {
  queries: {
    customer: { kind: "lookup", dependsOn: ["customersChanged"] },
    customerEstimate: { kind: "lookup", dependsOn: ["estimatesChanged"] },
    customerEstimateLines: { kind: "query", dependsOn: ["estimatesChanged"] },
    customerInvoice: { kind: "lookup", dependsOn: ["invoicesChanged"] },
    customerInvoiceLines: { kind: "query", dependsOn: ["invoicesChanged"] },
    customerPayments: { kind: "query", dependsOn: ["invoicesChanged"] },
    customers: { kind: "query", dependsOn: ["customersChanged"] },
    estimate: { kind: "lookup", dependsOn: ["estimatesChanged"] },
    estimateLines: { kind: "query", dependsOn: ["estimatesChanged"] },
    estimateSummary: { kind: "lookup", dependsOn: ["estimatesChanged"] },
    estimates: { kind: "query", dependsOn: ["estimatesChanged"] },
    invoice: { kind: "lookup", dependsOn: ["invoicesChanged"] },
    invoiceLines: { kind: "query", dependsOn: ["invoicesChanged"] },
    invoiceSummary: { kind: "lookup", dependsOn: ["invoicesChanged"] },
    invoices: { kind: "query", dependsOn: ["invoicesChanged"] },
    job: { kind: "lookup", dependsOn: ["jobsChanged"] },
    jobSummary: { kind: "lookup", dependsOn: ["jobsChanged"] },
    jobs: { kind: "query", dependsOn: ["jobsChanged"] },
    myJob: { kind: "lookup", dependsOn: ["jobsChanged"] },
    myJobs: { kind: "query", dependsOn: ["jobsChanged"] },
    payments: { kind: "query", dependsOn: ["invoicesChanged"] },
    plumbers: { kind: "lookup", dependsOn: [] },
    priceChoices: { kind: "lookup", dependsOn: ["priceBookChanged"] },
    priceItems: { kind: "query", dependsOn: ["priceBookChanged"] },
    properties: { kind: "query", dependsOn: ["customersChanged"] },
    propertyChoices: { kind: "lookup", dependsOn: ["customersChanged"] },
    readyToInvoice: { kind: "query", dependsOn: ["invoicesChanged", "jobsChanged"] },
  },
  commands: {
    acceptEstimate: { emits: ["estimatesChanged"], input: commandSchemas.acceptEstimate },
    addCustomLine: { emits: ["estimatesChanged"], input: commandSchemas.addCustomLine },
    addCustomer: { emits: ["customersChanged"], input: commandSchemas.addCustomer },
    addInvoiceCustomLine: { emits: ["invoicesChanged"], input: commandSchemas.addInvoiceCustomLine },
    addInvoicePriceBookLine: { emits: ["invoicesChanged"], input: commandSchemas.addInvoicePriceBookLine },
    addPriceBookLine: { emits: ["estimatesChanged"], input: commandSchemas.addPriceBookLine },
    addPriceItem: { emits: ["priceBookChanged"], input: commandSchemas.addPriceItem },
    addProperty: { emits: ["customersChanged"], input: commandSchemas.addProperty },
    cancelJob: { emits: ["jobsChanged"], input: commandSchemas.cancelJob },
    correctTimes: { emits: ["jobsChanged"], input: commandSchemas.correctTimes },
    createEstimate: { emits: ["estimatesChanged"], input: commandSchemas.createEstimate },
    createInvoice: { emits: ["invoicesChanged"], input: commandSchemas.createInvoice },
    customerAcceptEstimate: { emits: ["estimatesChanged"], input: commandSchemas.customerAcceptEstimate },
    customerDeclineEstimate: { emits: ["estimatesChanged"], input: commandSchemas.customerDeclineEstimate },
    declineEstimate: { emits: ["estimatesChanged"], input: commandSchemas.declineEstimate },
    editCustomer: { emits: ["customersChanged"], input: commandSchemas.editCustomer },
    markArrived: { emits: ["jobsChanged"], input: commandSchemas.markArrived },
    markDone: { emits: ["jobsChanged"], input: commandSchemas.markDone },
    onMyWay: { emits: [], input: commandSchemas.onMyWay },
    recordPayment: { emits: ["invoicesChanged"], input: commandSchemas.recordPayment },
    reissueInvoice: { emits: ["invoicesChanged"], input: commandSchemas.reissueInvoice },
    removeInvoiceLine: { emits: ["invoicesChanged"], input: commandSchemas.removeInvoiceLine },
    removeLine: { emits: ["estimatesChanged"], input: commandSchemas.removeLine },
    resendEstimate: { emits: ["estimatesChanged"], input: commandSchemas.resendEstimate },
    resendInvoice: { emits: ["invoicesChanged"], input: commandSchemas.resendInvoice },
    restorePriceItem: { emits: ["priceBookChanged"], input: commandSchemas.restorePriceItem },
    retirePriceItem: { emits: ["priceBookChanged"], input: commandSchemas.retirePriceItem },
    scheduleJob: { emits: ["jobsChanged"], input: commandSchemas.scheduleJob },
    sendEstimate: { emits: ["estimatesChanged"], input: commandSchemas.sendEstimate },
    sendInvoice: { emits: ["invoicesChanged"], input: commandSchemas.sendInvoice },
    voidInvoice: { emits: ["invoicesChanged"], input: commandSchemas.voidInvoice },
  },
} as const;

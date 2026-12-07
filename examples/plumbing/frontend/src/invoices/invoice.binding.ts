// The invoice surface (invoice.surface.json): one invoice, from the route's $invoiceId, its lines, totals and
// payments, and what may be done with it now (the server's canEdit, canSend, canPay, canVoid, canReissue).
import { bind } from "../surfaces";
import type { InvoiceSurface } from "./invoice.surface.gen";

const FIRST_LINES = { pageIndex: 0, sortBy: "POSITION", sortDirection: "ASC" };
const FIRST_PAYMENTS = { pageIndex: 0, sortBy: "PAID_ON", sortDirection: "ASC" };
const NO_SERVICE = { priceItemId: "", quantity: 1 };
const NO_CUSTOM = { name: "", description: "", unitPrice: null, quantity: 1, taxable: true };
const NO_PAYMENT = { amount: null, paidOn: "", method: "Check" };

/** An invoice's page: a draft's lines change and it is sent; a sent one takes payments, or is voided and reissued. */
export const invoiceBinding = bind<InvoiceSurface>(({ d, query, local, param, command }) => ({
  data: {
    invoiceId: param("invoiceId"),
    invoice: query("invoice", { id: d.invoiceId }),
    lines: query("invoiceLines", {
      invoiceId: d.invoiceId,
      pageIndex: d.linesArgs.pageIndex,
      sortBy: d.linesArgs.sortBy,
      sortDirection: d.linesArgs.sortDirection,
    }),
    linesArgs: local(FIRST_LINES),
    payments: query("payments", {
      invoiceId: d.invoiceId,
      pageIndex: d.paymentsArgs.pageIndex,
      sortBy: d.paymentsArgs.sortBy,
      sortDirection: d.paymentsArgs.sortDirection,
    }),
    paymentsArgs: local(FIRST_PAYMENTS),
    priceChoices: query("priceChoices"),
    serviceDraft: local(NO_SERVICE),
    customDraft: local(NO_CUSTOM),
    paymentDraft: local(NO_PAYMENT),
  },
  events: {
    addInvoicePriceBookLine: command("addInvoicePriceBookLine", (line) => line, {
      onSuccess: [{ reset: d.serviceDraft }, { toast: "Line added" }],
    }),
    addInvoiceCustomLine: command("addInvoiceCustomLine", (line) => line, {
      onSuccess: [{ reset: d.customDraft }, { toast: "Line added" }],
    }),
    removeInvoiceLine: command("removeInvoiceLine", (line) => line, { onSuccess: [{ toast: "Line removed" }] }),
    sendInvoice: command("sendInvoice", (context) => context, {
      onSuccess: [{ toast: "Invoice sent" }],
    }),
    resendInvoice: command("resendInvoice", (context) => context, {
      onSuccess: [{ toast: "Invoice sent again: the old link no longer works" }],
    }),
    recordPayment: command("recordPayment", (payment) => payment, {
      onSuccess: [{ reset: d.paymentDraft }, { toast: "Payment recorded" }],
    }),
    voidInvoice: command("voidInvoice", (context) => context, {
      confirm: {
        title: "Void this invoice?",
        message: "It can no longer be paid. Reissue it to bill the customer again.",
        confirmLabel: "Void",
        destructive: true,
      },
      onSuccess: [{ toast: "Invoice voided" }],
    }),
    // The reissue is a new draft: its page is where it is corrected and sent.
    reissueInvoice: command("reissueInvoice", (context) => context, {
      onSuccess: [{ navigate: "/invoices/$invoiceId", params: (made) => ({ invoiceId: made.id }) }],
    }),
  },
}));

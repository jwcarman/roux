// The customer's invoice (customerInvoice.surface.json), opened by the link its email carries, with no sign-in:
// the route's $token is the link's, and every query sends it.
import { bind } from "../surfaces";
import type { CustomerInvoiceSurface } from "./customerInvoice.surface.gen";

const FIRST_LINES = { pageIndex: 0, sortBy: "POSITION", sortDirection: "ASC" };
const FIRST_PAYMENTS = { pageIndex: 0, sortBy: "PAID_ON", sortDirection: "ASC" };

/** A customer's invoice: the work, what it cost, what they have paid and what is still due. */
export const customerInvoiceBinding = bind<CustomerInvoiceSurface>(({ d, query, local, param }) => ({
  data: {
    token: param("token"),
    invoice: query("customerInvoice", { token: d.token }),
    lines: query("customerInvoiceLines", {
      token: d.token,
      pageIndex: d.linesArgs.pageIndex,
      sortBy: d.linesArgs.sortBy,
      sortDirection: d.linesArgs.sortDirection,
    }),
    linesArgs: local(FIRST_LINES),
    payments: query("customerPayments", {
      token: d.token,
      pageIndex: d.paymentsArgs.pageIndex,
      sortBy: d.paymentsArgs.sortBy,
      sortDirection: d.paymentsArgs.sortDirection,
    }),
    paymentsArgs: local(FIRST_PAYMENTS),
  },
  events: {},
}));

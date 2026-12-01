// The invoices surface (invoices.surface.json): the done jobs waiting for an invoice, then every invoice, by status
// and a search.
import { bind } from "../surfaces";
import type { InvoicesSurfaceData, InvoicesSurfaceEvents } from "./invoices.surface.gen";

const FIRST_READY = { pageIndex: 0, sortBy: "DONE", sortDirection: "ASC" };
const FIRST_ARGS = { search: "", status: "", pageIndex: 0, sortBy: "NUMBER", sortDirection: "DESC" };

/** What is still to bill, then every invoice, the newest number first. */
export const invoicesBinding = bind<InvoicesSurfaceData, InvoicesSurfaceEvents>(({ d, query, local, command }) => ({
  data: {
    ready: query("readyToInvoice", {
      pageIndex: d.readyArgs.pageIndex,
      sortBy: d.readyArgs.sortBy,
      sortDirection: d.readyArgs.sortDirection,
    }),
    readyArgs: local(FIRST_READY),
    invoices: query("invoices", {
      search: d.invoicesArgs.search,
      status: d.invoicesArgs.status,
      pageIndex: d.invoicesArgs.pageIndex,
      sortBy: d.invoicesArgs.sortBy,
      sortDirection: d.invoicesArgs.sortDirection,
    }),
    invoicesArgs: local(FIRST_ARGS),
  },
  events: {
    // A new invoice is a draft of the job's estimate: its page is where it is checked, added to and sent.
    createInvoice: command("createInvoice", (job) => job, {
      onSuccess: [{ navigate: "/invoices/$invoiceId", params: (made) => ({ invoiceId: made.id }) }],
    }),
  },
}));

// The customers surface (customers.surface.json) bound to the customers query and the saveCustomer command.
import { bind } from "../surfaces";
import type { CustomersSurfaceData, CustomersSurfaceEvents } from "./customers.surface.gen";

/** The list's first page, in its default order. */
const FIRST_ARGS = { pageIndex: 0, sortBy: "CREATED_AT", sortDirection: "DESC" };
/** The add form before anything is typed. */
const EMPTY = { name: "", phone: "", email: "", address: "" };

/** The customers, a page at a time; a customer is added in a dialog. */
export const customersBinding = bind<CustomersSurfaceData, CustomersSurfaceEvents>(({ d, query, local, command }) => ({
  data: {
    customers: query("customers", {
      pageIndex: d.customersArgs.pageIndex,
      sortBy: d.customersArgs.sortBy,
      sortDirection: d.customersArgs.sortDirection,
    }),
    customersArgs: local(FIRST_ARGS),
    draft: local(EMPTY),
  },
  events: {
    saveCustomer: command("saveCustomer", (customer) => customer, {
      onSuccess: [{ reset: d.draft }, { toast: "Customer added" }],
    }),
  },
}));

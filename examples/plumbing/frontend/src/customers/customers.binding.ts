// The customers surface (customers.surface.json) bound to the customers query and addCustomer.
import { bind } from "../surfaces";
import type { CustomersSurfaceData, CustomersSurfaceEvents } from "./customers.surface.gen";

const FIRST_ARGS = { search: "", pageIndex: 0, sortBy: "NAME", sortDirection: "ASC" };
const EMPTY = { name: "", phone: "", email: "", sendTexts: false, address: "", city: "", postalCode: "" };

/** Every customer by name, with a search; a customer is added in a dialog. */
export const customersBinding = bind<CustomersSurfaceData, CustomersSurfaceEvents>(({ d, query, local, command }) => ({
  data: {
    customers: query("customers", {
      search: d.customersArgs.search,
      pageIndex: d.customersArgs.pageIndex,
      sortBy: d.customersArgs.sortBy,
      sortDirection: d.customersArgs.sortDirection,
    }),
    customersArgs: local(FIRST_ARGS),
    draft: local(EMPTY),
  },
  events: {
    addCustomer: command("addCustomer", (customer) => customer, {
      onSuccess: [{ reset: d.draft }, { toast: "Customer added" }],
    }),
  },
}));

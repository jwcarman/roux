// The customer surface (customer.surface.json): one customer, from the route's $customerId, and their properties.
import { bind } from "../surfaces";
import type { CustomerSurface } from "./customer.surface.gen";

const FIRST_ARGS = { pageIndex: 0, sortBy: "ADDRESS", sortDirection: "ASC" };
const EMPTY = { address: "", city: "", postalCode: "", note: "" };
const FIRST_ESTIMATES = { pageIndex: 0, sortBy: "NUMBER", sortDirection: "DESC" };

/**
 * A customer's name and contact, their estimates and properties; dialogs change the contact (a draft of the customer),
 * add a property or start an estimate.
 */
export const customerBinding = bind<CustomerSurface>(({ d, query, local, draft, param, command }) => ({
  data: {
    customerId: param("customerId"),
    customer: query("customer", { id: d.customerId }),
    contactDraft: draft(query("customer", { id: d.customerId })),
    properties: query("properties", {
      customerId: d.customerId,
      pageIndex: d.propertiesArgs.pageIndex,
      sortBy: d.propertiesArgs.sortBy,
      sortDirection: d.propertiesArgs.sortDirection,
    }),
    propertiesArgs: local(FIRST_ARGS),
    draft: local(EMPTY),
    estimates: query("estimates", {
      customerId: d.customerId,
      pageIndex: d.estimatesArgs.pageIndex,
      sortBy: d.estimatesArgs.sortBy,
      sortDirection: d.estimatesArgs.sortDirection,
    }),
    estimatesArgs: local(FIRST_ESTIMATES),
    propertyChoices: query("propertyChoices", { customerId: d.customerId }),
    estimateDraft: local({ propertyId: "" }),
  },
  events: {
    editCustomer: command("editCustomer", (contact) => contact, {
      onSuccess: [{ toast: "Contact saved" }],
    }),
    addProperty: command("addProperty", (property) => property, {
      onSuccess: [{ reset: d.draft }, { toast: "Property added" }],
    }),
    // A new estimate is a draft: its page is where its lines are added.
    createEstimate: command("createEstimate", (estimate) => estimate, {
      onSuccess: [
        { reset: d.estimateDraft },
        { navigate: "/estimates/$estimateId", params: (made) => ({ estimateId: made.id }) },
      ],
    }),
  },
}));

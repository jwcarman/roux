// The price book surface (priceBook.surface.json) bound to the priceItems query and addPriceItem.
import { bind } from "../surfaces";
import type { PriceBookSurfaceData, PriceBookSurfaceEvents } from "./priceBook.surface.gen";

/** The active items by name, with a search; a service is added in a dialog and retired or restored from its row. */
const FIRST_ARGS = { search: "", status: "active", pageIndex: 0, sortBy: "NAME", sortDirection: "ASC" };

export const priceBookBinding = bind<PriceBookSurfaceData, PriceBookSurfaceEvents>(({ d, query, local, command }) => ({
  data: {
    priceItems: query("priceItems", {
      search: d.priceItemsArgs.search,
      status: d.priceItemsArgs.status,
      pageIndex: d.priceItemsArgs.pageIndex,
      sortBy: d.priceItemsArgs.sortBy,
      sortDirection: d.priceItemsArgs.sortDirection,
    }),
    priceItemsArgs: local(FIRST_ARGS),
    draft: local({ name: "", price: null, taxable: true, description: "" }),
  },
  events: {
    addPriceItem: command("addPriceItem", (item) => item, {
      onSuccess: [{ reset: d.draft }, { toast: "Service added" }],
    }),
    retirePriceItem: command("retirePriceItem", (row) => row, { onSuccess: [{ toast: "Service retired" }] }),
    restorePriceItem: command("restorePriceItem", (row) => row, { onSuccess: [{ toast: "Service restored" }] }),
  },
}));

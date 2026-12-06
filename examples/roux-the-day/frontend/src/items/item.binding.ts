// The item surface (item.surface.json) bound to the item lookup and the updateItem and deleteItem commands.
import { bind } from "../surfaces";
import type { ItemSurfaceData, ItemSurfaceEvents } from "./item.surface.gen";

/**
 * One item, from the route's $itemId: its form edits a draft of it, saved from the version it was read at (a save
 * copies the saved record back in); Delete asks
 * first, then goes back to the list.
 */
export const itemBinding = bind<ItemSurfaceData, ItemSurfaceEvents>(({ d, query, draft, param, command }) => ({
  data: {
    item: query("item", { id: param("itemId") }),
    itemDraft: draft(query("item", { id: param("itemId") })),
  },
  events: {
    updateItem: command("updateItem", (item, route) => ({ ...item, id: route.itemId }), {
      // The form stays on the page: its draft takes the saved record, so the next save is from its new version.
      onSuccess: [{ reset: d.itemDraft }, { toast: "Item saved" }],
    }),
    deleteItem: command("deleteItem", (_, route) => ({ id: route.itemId }), {
      confirm: {
        title: "Delete this item?",
        message: "It is gone for everyone on the team.",
        confirmLabel: "Delete",
        destructive: true,
      },
      onSuccess: [{ toast: "Item deleted" }, { navigate: "/items" }],
    }),
  },
}));

import { createFileRoute } from "@tanstack/react-router";
import { requirePermission } from "@jwcarman/roux-web/session";
import { Surface } from "@jwcarman/roux-web/surface";
import { itemBinding } from "../../../items/item.binding";
import itemSurface from "../../../items/item.surface.json";
import { ITEMS_READ } from "../../../permissions.gen";

export const Route = createFileRoute("/_signedIn/items/$itemId")({
  beforeLoad: ({ context }) => requirePermission(context.me, ITEMS_READ),
  component: () => <Surface surface={itemSurface} binding={itemBinding} />,
});

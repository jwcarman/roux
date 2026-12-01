import { createFileRoute } from "@tanstack/react-router";
import { requirePermission } from "@jwcarman/roux-web/session";
import { Surface } from "@jwcarman/roux-web/surface";
import { priceBookBinding } from "../../pricebook/priceBook.binding";
import priceBookSurface from "../../pricebook/priceBook.surface.json";
import { PRICEBOOK_READ } from "../../permissions.gen";

export const Route = createFileRoute("/_signedIn/price-book")({
  beforeLoad: ({ context }) => requirePermission(context.me, PRICEBOOK_READ),
  component: () => <Surface surface={priceBookSurface} binding={priceBookBinding} />,
});

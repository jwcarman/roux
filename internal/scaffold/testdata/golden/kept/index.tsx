import { createFileRoute } from "@tanstack/react-router";
import { requirePermission } from "@jwcarman/roux-web/session";
import { Surface } from "@jwcarman/roux-web/surface";
import { customersBinding } from "../../../customers/customers.binding";
import customersSurface from "../../../customers/customers.surface.json";
import { CUSTOMERS_READ } from "../../../permissions.gen";

export const Route = createFileRoute("/_signedIn/customers/")({
  beforeLoad: ({ context }) => requirePermission(context.me, CUSTOMERS_READ),
  component: () => <Surface surface={customersSurface} binding={customersBinding} />,
});

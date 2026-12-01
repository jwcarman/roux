import { createFileRoute } from "@tanstack/react-router";
import { requirePermission } from "@jwcarman/roux-web/session";
import { Surface } from "@jwcarman/roux-web/surface";
import { customerBinding } from "../../../customers/customer.binding";
import customerSurface from "../../../customers/customer.surface.json";
import { CUSTOMERS_READ } from "../../../permissions.gen";

export const Route = createFileRoute("/_signedIn/customers/$customerId")({
  beforeLoad: ({ context }) => requirePermission(context.me, CUSTOMERS_READ),
  component: () => <Surface surface={customerSurface} binding={customerBinding} />,
});

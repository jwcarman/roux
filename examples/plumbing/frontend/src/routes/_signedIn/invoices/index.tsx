import { createFileRoute } from "@tanstack/react-router";
import { requirePermission } from "@jwcarman/roux-web/session";
import { Surface } from "@jwcarman/roux-web/surface";
import { invoicesBinding } from "../../../invoices/invoices.binding";
import invoicesSurface from "../../../invoices/invoices.surface.json";
import { INVOICES_READ } from "../../../permissions.gen";

export const Route = createFileRoute("/_signedIn/invoices/")({
  beforeLoad: ({ context }) => requirePermission(context.me, INVOICES_READ),
  component: () => <Surface surface={invoicesSurface} binding={invoicesBinding} />,
});

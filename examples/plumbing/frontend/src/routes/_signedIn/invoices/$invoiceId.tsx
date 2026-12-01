import { createFileRoute } from "@tanstack/react-router";
import { requirePermission } from "@jwcarman/roux-web/session";
import { Surface } from "@jwcarman/roux-web/surface";
import { invoiceBinding } from "../../../invoices/invoice.binding";
import invoiceSurface from "../../../invoices/invoice.surface.json";
import { INVOICES_READ } from "../../../permissions.gen";

export const Route = createFileRoute("/_signedIn/invoices/$invoiceId")({
  beforeLoad: ({ context }) => requirePermission(context.me, INVOICES_READ),
  component: () => <Surface surface={invoiceSurface} binding={invoiceBinding} />,
});

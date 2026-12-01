import { createFileRoute } from "@tanstack/react-router";
import { Surface } from "@jwcarman/roux-web/surface";
import surface from "../../invoices/customerInvoice.surface.json";
import { customerInvoiceBinding } from "../../invoices/customerInvoice.binding";

export const Route = createFileRoute("/customer/invoice/$token")({
  component: () => <Surface surface={surface} binding={customerInvoiceBinding} />,
});

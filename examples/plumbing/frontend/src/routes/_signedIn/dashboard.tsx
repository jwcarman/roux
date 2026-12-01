import { createFileRoute } from "@tanstack/react-router";
import { requirePermission } from "@jwcarman/roux-web/session";
import { Surface } from "@jwcarman/roux-web/surface";
import { dashboardBinding } from "../../dashboard/dashboard.binding";
import dashboardSurface from "../../dashboard/dashboard.surface.json";
import { ESTIMATES_READ } from "../../permissions.gen";

export const Route = createFileRoute("/_signedIn/dashboard")({
  beforeLoad: ({ context }) => requirePermission(context.me, ESTIMATES_READ),
  component: () => <Surface surface={dashboardSurface} binding={dashboardBinding} />,
});

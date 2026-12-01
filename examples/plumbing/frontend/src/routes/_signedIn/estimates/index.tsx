import { createFileRoute } from "@tanstack/react-router";
import { requirePermission } from "@jwcarman/roux-web/session";
import { Surface } from "@jwcarman/roux-web/surface";
import { estimatesBinding } from "../../../estimates/estimates.binding";
import estimatesSurface from "../../../estimates/estimates.surface.json";
import { ESTIMATES_READ } from "../../../permissions.gen";

export const Route = createFileRoute("/_signedIn/estimates/")({
  beforeLoad: ({ context }) => requirePermission(context.me, ESTIMATES_READ),
  component: () => <Surface surface={estimatesSurface} binding={estimatesBinding} />,
});

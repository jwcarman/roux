import { createFileRoute } from "@tanstack/react-router";
import { requirePermission } from "@jwcarman/roux-web/session";
import { Surface } from "@jwcarman/roux-web/surface";
import { estimateBinding } from "../../../estimates/estimate.binding";
import estimateSurface from "../../../estimates/estimate.surface.json";
import { ESTIMATES_READ } from "../../../permissions.gen";

export const Route = createFileRoute("/_signedIn/estimates/$estimateId")({
  beforeLoad: ({ context }) => requirePermission(context.me, ESTIMATES_READ),
  component: () => <Surface surface={estimateSurface} binding={estimateBinding} />,
});

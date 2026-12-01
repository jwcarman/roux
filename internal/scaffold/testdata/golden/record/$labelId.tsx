import { createFileRoute } from "@tanstack/react-router";
import { requirePermission } from "@jwcarman/roux-web/session";
import { Surface } from "@jwcarman/roux-web/surface";
import { labelBinding } from "../../../labels/label.binding";
import labelSurface from "../../../labels/label.surface.json";
import { LABELS_READ } from "../../../permissions.gen";

export const Route = createFileRoute("/_signedIn/labels/$labelId")({
  beforeLoad: ({ context }) => requirePermission(context.me, LABELS_READ),
  component: () => <Surface surface={labelSurface} binding={labelBinding} />,
});

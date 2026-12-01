import { createFileRoute } from "@tanstack/react-router";
import { requirePermission } from "@jwcarman/roux-web/session";
import { Surface } from "@jwcarman/roux-web/surface";
import { labelsBinding } from "../../../labels/labels.binding";
import labelsSurface from "../../../labels/labels.surface.json";
import { LABELS_READ } from "../../../permissions.gen";

export const Route = createFileRoute("/_signedIn/labels/")({
  beforeLoad: ({ context }) => requirePermission(context.me, LABELS_READ),
  component: () => <Surface surface={labelsSurface} binding={labelsBinding} />,
});

import { createFileRoute } from "@tanstack/react-router";
import { requirePermission } from "@jwcarman/roux-web/session";
import { Surface } from "@jwcarman/roux-web/surface";
import { ITEMS_READ } from "../../permissions.gen";
import { weekBinding } from "../../items/week.binding";
import weekSurface from "../../items/week.surface.json";

export const Route = createFileRoute("/_signedIn/week")({
  beforeLoad: ({ context }) => requirePermission(context.me, ITEMS_READ),
  component: () => <Surface surface={weekSurface} binding={weekBinding} />,
});

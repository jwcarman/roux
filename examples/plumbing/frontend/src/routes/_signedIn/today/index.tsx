import { createFileRoute } from "@tanstack/react-router";
import { requirePermission } from "@jwcarman/roux-web/session";
import { Surface } from "@jwcarman/roux-web/surface";
import { todayBinding } from "../../../jobs/today.binding";
import todaySurface from "../../../jobs/today.surface.json";
import { JOBS_WORK } from "../../../permissions.gen";

export const Route = createFileRoute("/_signedIn/today/")({
  beforeLoad: ({ context }) => requirePermission(context.me, JOBS_WORK),
  component: () => <Surface surface={todaySurface} binding={todayBinding} />,
});

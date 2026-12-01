import { createFileRoute } from "@tanstack/react-router";
import { requirePermission } from "@jwcarman/roux-web/session";
import { Surface } from "@jwcarman/roux-web/surface";
import { myJobBinding } from "../../../jobs/myJob.binding";
import myJobSurface from "../../../jobs/myJob.surface.json";
import { JOBS_WORK } from "../../../permissions.gen";

export const Route = createFileRoute("/_signedIn/today/$jobId")({
  beforeLoad: ({ context }) => requirePermission(context.me, JOBS_WORK),
  component: () => <Surface surface={myJobSurface} binding={myJobBinding} />,
});

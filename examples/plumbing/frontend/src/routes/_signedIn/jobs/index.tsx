import { createFileRoute } from "@tanstack/react-router";
import { requirePermission } from "@jwcarman/roux-web/session";
import { Surface } from "@jwcarman/roux-web/surface";
import { jobsBinding } from "../../../jobs/jobs.binding";
import jobsSurface from "../../../jobs/jobs.surface.json";
import { JOBS_READ } from "../../../permissions.gen";

export const Route = createFileRoute("/_signedIn/jobs/")({
  beforeLoad: ({ context }) => requirePermission(context.me, JOBS_READ),
  component: () => <Surface surface={jobsSurface} binding={jobsBinding} />,
});

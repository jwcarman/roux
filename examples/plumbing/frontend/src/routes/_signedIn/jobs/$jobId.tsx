import { createFileRoute } from "@tanstack/react-router";
import { requirePermission } from "@jwcarman/roux-web/session";
import { Surface } from "@jwcarman/roux-web/surface";
import { jobBinding } from "../../../jobs/job.binding";
import jobSurface from "../../../jobs/job.surface.json";
import { JOBS_READ } from "../../../permissions.gen";

export const Route = createFileRoute("/_signedIn/jobs/$jobId")({
  beforeLoad: ({ context }) => requirePermission(context.me, JOBS_READ),
  component: () => <Surface surface={jobSurface} binding={jobBinding} />,
});

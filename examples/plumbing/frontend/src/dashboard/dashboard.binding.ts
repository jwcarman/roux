// The dashboard surface (dashboard.surface.json): the estimates and the work at a glance, from the estimateSummary and
// jobSummary lookups.
import { bind } from "../surfaces";
import type { DashboardSurfaceData, DashboardSurfaceEvents } from "./dashboard.surface.gen";

/** What is open, what was won, six months of estimates sent, won and lost; the weeks ahead and each plumber's hours. */
export const dashboardBinding = bind<DashboardSurfaceData, DashboardSurfaceEvents>(({ query }) => ({
  data: { summary: query("estimateSummary"), jobSummary: query("jobSummary") },
  events: {},
}));

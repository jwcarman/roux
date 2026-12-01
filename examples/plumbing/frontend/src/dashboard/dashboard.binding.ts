// The dashboard surface (dashboard.surface.json): the estimates at a glance, from the estimateSummary lookup.
import { bind } from "../surfaces";
import type { DashboardSurfaceData, DashboardSurfaceEvents } from "./dashboard.surface.gen";

/** What is open, what was won, and six months of estimates sent, won and lost. */
export const dashboardBinding = bind<DashboardSurfaceData, DashboardSurfaceEvents>(({ query }) => ({
  data: { summary: query("estimateSummary") },
  events: {},
}));

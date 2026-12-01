// The dashboard surface (dashboard.surface.json): the money, the estimates and the work at a glance, from the
// invoiceSummary, estimateSummary and jobSummary lookups.
import { bind } from "../surfaces";
import type { DashboardSurfaceData, DashboardSurfaceEvents } from "./dashboard.surface.gen";

/** What is owed and overdue, invoiced and paid by month, and owed by age; what is open, what was won, six months of estimates sent, won and lost; the weeks ahead and each plumber's hours. */
export const dashboardBinding = bind<DashboardSurfaceData, DashboardSurfaceEvents>(({ query }) => ({
  data: {
    summary: query("estimateSummary"),
    jobSummary: query("jobSummary"),
    invoiceSummary: query("invoiceSummary"),
  },
  events: {},
}));

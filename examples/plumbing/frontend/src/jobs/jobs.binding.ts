// The jobs surface (jobs.surface.json): the jobs waiting to be scheduled, and the schedule as a calendar whose date,
// view and layout are kept in the URL, so a link or a refresh opens the same days the same way.
import { bind } from "../surfaces";
import type { JobsSurfaceData, JobsSurfaceEvents } from "./jobs.surface.gen";

const FIRST_WAITING = { pageIndex: 0, sortBy: "NUMBER", sortDirection: "ASC" };

/** The owner's jobs: what waits for a day and a plumber, then what is booked. */
export const jobsBinding = bind<JobsSurfaceData, JobsSurfaceEvents>(({ d, query, local, url }) => ({
  data: {
    waiting: query("jobs", {
      status: "toSchedule",
      pageIndex: d.waitingArgs.pageIndex,
      sortBy: d.waitingArgs.sortBy,
      sortDirection: d.waitingArgs.sortDirection,
    }),
    waitingArgs: local(FIRST_WAITING),
    booked: query("jobs", { from: d.bookedArgs.from, to: d.bookedArgs.to }),
    bookedArgs: local({ from: "", to: "" }),
    week: url("week", ""),
    view: url("view", "week"),
    layout: url("layout", "timeGrid"),
  },
  events: {},
}));

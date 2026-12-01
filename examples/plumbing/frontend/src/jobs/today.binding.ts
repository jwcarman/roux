// The today surface (today.surface.json): a plumber's jobs for today, each a card that opens it, on a phone.
import { bind } from "../surfaces";
import type { TodaySurfaceData, TodaySurfaceEvents } from "./today.surface.gen";

/** The caller's jobs today, by the time they start, and any they are still at. */
export const todayBinding = bind<TodaySurfaceData, TodaySurfaceEvents>(({ query }) => ({
  data: { jobs: query("myJobs") },
  events: {},
}));

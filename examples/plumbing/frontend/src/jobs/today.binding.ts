// The today surface (today.surface.json): a plumber's jobs for today, each a card that opens it, on a phone.
import { bind } from "../surfaces";
import type { TodaySurface } from "./today.surface.gen";

/** The caller's jobs today, by the time they start, and any they are still at. */
export const todayBinding = bind<TodaySurface>(({ query }) => ({
  data: { jobs: query("myJobs") },
  events: {},
}));

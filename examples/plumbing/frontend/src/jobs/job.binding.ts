// The job surface (job.surface.json): one job, from the route's $jobId, and what may be done with it now (the
// server's canSchedule, canCancel, canCorrect): scheduled with a plumber, cancelled, or its times on site corrected.
import { bind } from "../surfaces";
import type { JobSurfaceData, JobSurfaceEvents } from "./job.surface.gen";

const NO_SCHEDULE = { day: "", at: "", length: "", plumberId: "" };
const NO_TIMES = { arrivedAt: "", doneAt: "" };

/** A job's page: when and who, then what happened on site. */
export const jobBinding = bind<JobSurfaceData, JobSurfaceEvents>(({ d, query, local, param, command }) => ({
  data: {
    job: query("job", { id: param("jobId") }),
    plumbers: query("plumbers"),
    scheduleDraft: local(NO_SCHEDULE),
    correctDraft: local(NO_TIMES),
  },
  events: {
    scheduleJob: command("scheduleJob", (schedule, route) => ({ ...schedule, id: route.jobId }), {
      onSuccess: [{ reset: d.scheduleDraft }, { toast: "Job scheduled" }],
    }),
    cancelJob: command("cancelJob", (_, route) => ({ id: route.jobId, reason: null }), {
      onSuccess: [{ toast: "Job cancelled" }],
    }),
    correctTimes: command("correctTimes", (times, route) => ({ ...times, id: route.jobId }), {
      onSuccess: [{ reset: d.correctDraft }, { toast: "Times corrected" }],
    }),
  },
}));

// The job surface (job.surface.json): one job, from the route's $jobId, and what may be done with it now (the
// server's canSchedule, canCancel, canCorrect): scheduled with a plumber, cancelled, or its times on site corrected.
import { bind } from "../surfaces";
import type { JobSurface } from "./job.surface.gen";

/** A job's page: when and who, then what happened on site. */
export const jobBinding = bind<JobSurface>(({ d, query, draft, param, command }) => ({
  data: {
    jobId: param("jobId"),
    job: query("job", { id: d.jobId }),
    plumbers: query("plumbers"),
    // Each dialog opens on the job as it is: Schedule on its day, time, length and plumber, Correct on its times.
    scheduleDraft: draft(query("job", { id: d.jobId })),
    correctDraft: draft(query("job", { id: d.jobId })),
  },
  events: {
    scheduleJob: command("scheduleJob", (schedule) => schedule, {
      onSuccess: [{ reset: d.scheduleDraft }, { toast: "Job scheduled" }],
    }),
    cancelJob: command("cancelJob", (context) => ({ ...context, reason: null }), {
      onSuccess: [{ toast: "Job cancelled" }],
    }),
    correctTimes: command("correctTimes", (times) => times, {
      onSuccess: [{ reset: d.correctDraft }, { toast: "Times corrected" }],
    }),
  },
}));

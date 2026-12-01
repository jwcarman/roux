// The my-job surface (myJob.surface.json): one of a plumber's jobs, from the route's $jobId: where, what, and "I'm
// here" and "I'm done", now or at an earlier time (the server keeps both, so a back-dated one shows the owner).
import { bind } from "../surfaces";
import type { MyJobSurfaceData, MyJobSurfaceEvents } from "./myJob.surface.gen";

const NOW = { at: "" };
// A plumber on the way most often drives about a quarter of an hour: one tap sends it.
const DRIVE = { minutes: "15" as const };

/** A plumber's job: checked in and out with a tap, or at the time they pick. */
export const myJobBinding = bind<MyJobSurfaceData, MyJobSurfaceEvents>(({ d, query, local, param, command }) => ({
  data: {
    job: query("myJob", { id: param("jobId") }),
    arrivedDraft: local(NOW),
    doneDraft: local(NOW),
    onMyWayDraft: local(DRIVE),
  },
  events: {
    sayOnMyWay: command("onMyWay", (drive, route) => ({ ...drive, id: route.jobId }), {
      onSuccess: [{ toast: "Customer texted" }],
    }),
    markArrived: command("markArrived", (_, route) => ({ id: route.jobId, at: null }), {
      onSuccess: [{ toast: "Checked in" }],
    }),
    markArrivedEarlier: command("markArrived", (arrived, route) => ({ ...arrived, id: route.jobId }), {
      onSuccess: [{ reset: d.arrivedDraft }, { toast: "Checked in" }],
    }),
    markDone: command("markDone", (_, route) => ({ id: route.jobId, at: null }), {
      onSuccess: [{ toast: "Checked out" }],
    }),
    markDoneEarlier: command("markDone", (done, route) => ({ ...done, id: route.jobId }), {
      onSuccess: [{ reset: d.doneDraft }, { toast: "Checked out" }],
    }),
  },
}));

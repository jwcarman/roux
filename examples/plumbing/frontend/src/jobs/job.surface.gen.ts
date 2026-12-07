// Generated from job.surface.json and the typed catalog. Do not edit.

/** What the job surface shows, by top-level path: each is bound to a query or kept locally. */
export interface JobSurfaceData {
  job: {
    arrivalEnteredAt: string | null;
    arrivedAt: string | null;
    at: string | null;
    canCancel: boolean;
    canCorrect: boolean;
    canSchedule: boolean;
    cancelReason: string | null;
    customerId: string;
    customerName: string;
    day: string | null;
    doneAt: string | null;
    doneEnteredAt: string | null;
    estimateId: string;
    estimateNumber: number;
    hours: number | null;
    hoursOnSite: number | null;
    id: string;
    length: "30m" | "1h" | "1h30" | "2h" | "3h" | "4h" | "6h" | "8h" | null;
    number: number;
    plumberId: string | null;
    plumberName: string | null;
    propertyLabel: string;
    propertyNote: string;
    status: "To schedule" | "Scheduled" | "On site" | "Done" | "Cancelled";
    title: string;
    version: number;
    work: string[];
  };
  scheduleDraft: {
    day: string;
    at: string;
    length: string;
    plumberId: string;
    version: number;
  };
  jobId: string;
  correctDraft: {
    arrivedAt: string;
    doneAt: string;
    version: number;
  };
  plumbers: {
    people: {
      label: string;
      value: string;
    }[];
  };
}

/** What each of the job surface's events carries. */
export interface JobSurfaceEvents {
  scheduleJob: {
    day: string;
    at: string;
    length: string;
    plumberId: string;
    version: number;
    id: string;
  };
  cancelJob: {
    id: string;
  };
  correctTimes: {
    arrivedAt: string;
    doneAt: string;
    version: number;
    id: string;
  };
}

/** The job surface, for its binding: its data, its events, and what fills each path (its data block). */
export type JobSurface = {
  data: JobSurfaceData;
  events: JobSurfaceEvents;
  sources: {
    job: { query: "job" };
    scheduleDraft: { draft: "job" };
    jobId: { param: "jobId" };
    correctDraft: { draft: "job" };
    plumbers: { query: "plumbers" };
  };
};

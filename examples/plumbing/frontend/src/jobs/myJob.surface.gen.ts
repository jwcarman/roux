// Generated from myJob.surface.json and the typed catalog. Do not edit.

/** What the myJob surface shows, by top-level path: each is bound to a query or kept locally. */
export interface MyJobSurfaceData {
  job: {
    arrivedAt: string | null;
    at: string;
    canArrive: boolean;
    canFinish: boolean;
    canSayOnMyWay: boolean;
    customerName: string;
    customerPhone: string | null;
    day: string;
    doneAt: string | null;
    id: string;
    propertyLabel: string;
    propertyNote: string;
    status: "Scheduled" | "On site" | "Done" | "Cancelled";
    title: string;
    work: string[];
  };
  onMyWayDraft: {
    minutes: string;
  };
  arrivedDraft: {
    at: string;
  };
  doneDraft: {
    at: string;
  };
}

/** What each of the myJob surface's events carries. */
export interface MyJobSurfaceEvents {
  sayOnMyWay: {
    minutes: string;
  };
  markArrived: Record<string, never>;
  markArrivedEarlier: {
    at: string;
  };
  markDone: Record<string, never>;
  markDoneEarlier: {
    at: string;
  };
}

/** The myJob surface, for its binding: its data, its events, and what fills each path (its data block). */
export type MyJobSurface = {
  data: MyJobSurfaceData;
  events: MyJobSurfaceEvents;
  sources: {
    job: { query: "myJob" };
    onMyWayDraft: { sends: "onMyWay" };
    arrivedDraft: { sends: "markArrived" };
    doneDraft: { sends: "markDone" };
  };
};

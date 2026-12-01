// Generated from myJob.surface.json and the typed catalog. Do not edit.

/** What the myJob surface shows, by top-level path: each is bound to a query or kept locally. */
export interface MyJobSurfaceData {
  job: {
    customerName: string;
    canArrive: boolean;
    canFinish: boolean;
    propertyLabel: string | null;
    propertyNote: string | null;
    customerPhone: string | null;
    at: string | null;
    status: string | null;
    arrivedAt: string | null;
    doneAt: string | null;
    work: string[];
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
  markArrived: Record<string, never>;
  markArrivedEarlier: {
    at: string;
  };
  markDone: Record<string, never>;
  markDoneEarlier: {
    at: string;
  };
}

// Generated from job.surface.json and the typed catalog. Do not edit.
import type { IsoDate } from "@jwcarman/roux-web/surface";

/** What the job surface shows, by top-level path: each is bound to a query or kept locally. */
export interface JobSurfaceData {
  job: {
    title: string;
    canSchedule: boolean;
    canCancel: boolean;
    canCorrect: boolean;
    customerName: string | null;
    propertyLabel: string | null;
    propertyNote: string | null;
    work: string[] | null;
    status: string | null;
    cancelReason: string | null;
    day: IsoDate | null;
    at: string | null;
    hours: number | null;
    plumberName: string | null;
    arrivedAt: string | null;
    arrivalEnteredAt: string | null;
    doneAt: string | null;
    doneEnteredAt: string | null;
    hoursOnSite: number | null;
  };
  scheduleDraft: {
    day: IsoDate;
    at: string;
    length: string;
    plumberId: string;
    version: number;
  };
  correctDraft: {
    arrivedAt: string;
    doneAt: string;
    version: number;
  };
  plumbers: {
    people: {
      label: string;
      value: string;
      description?: string;
      inactive?: boolean;
    }[];
  };
}

/** What each of the job surface's events carries. */
export interface JobSurfaceEvents {
  scheduleJob: {
    day: IsoDate;
    at: string;
    length: string;
    plumberId: string;
    version: number;
  };
  cancelJob: Record<string, never>;
  correctTimes: {
    arrivedAt: string;
    doneAt: string;
    version: number;
  };
}

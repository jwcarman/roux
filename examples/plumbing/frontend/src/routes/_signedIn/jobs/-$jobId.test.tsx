// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { server } from "@jwcarman/roux-web/testing";
import type { Job } from "../../../contract.gen";
import { JOBS_MANAGE, JOBS_READ } from "../../../permissions.gen";
import { renderRoute } from "../../../testing/route";

const waiting = (changes: Partial<Job> = {}): Job => ({
  id: "j-1",
  number: 2001,
  title: "Job 2001",
  estimateId: "e-1",
  estimateNumber: 1001,
  customerId: "c-1",
  customerName: "Dana Diaz",
  propertyLabel: "12 Elm St, Columbus",
  propertyNote: "Dog in the yard",
  work: ["Drain cleaning", "2 × Service call"],
  status: "To schedule",
  day: null,
  at: null,
  hours: null,
  length: null,
  plumberId: null,
  plumberName: null,
  arrivedAt: null,
  arrivalEnteredAt: null,
  doneAt: null,
  doneEnteredAt: null,
  hoursOnSite: null,
  cancelReason: null,
  canSchedule: true,
  canCancel: true,
  canCorrect: false,
  version: 0,
  ...changes,
});

// Arrived at 8:40 in New York, entered at 9:15: back-dated.
const DONE = waiting({
  status: "Done",
  day: "2026-12-01",
  at: "08:00",
  hours: 1.5,
  length: "1h30",
  plumberId: "p-1",
  plumberName: "Rosa Diaz",
  arrivedAt: "2026-12-01T13:40:00Z",
  arrivalEnteredAt: "2026-12-01T14:15:00Z",
  doneAt: "2026-12-01T15:10:00Z",
  doneEnteredAt: null,
  hoursOnSite: 1.5,
  canSchedule: false,
  canCancel: false,
  canCorrect: true,
});

let job: Job;
let sent: { command: string; body: unknown }[];

beforeEach(() => {
  job = waiting();
  sent = [];
  server.use(
    http.get("/api/queries/job", () => HttpResponse.json(job)),
    http.get("/api/queries/plumbers", () => HttpResponse.json({ people: [{ value: "p-1", label: "Rosa Diaz" }] })),
    http.post("/api/commands/:command", async ({ params, request }) => {
      sent.push({ command: String(params.command), body: await request.json() });
      return HttpResponse.json({ result: { id: "j-1" }, events: [] });
    }),
  );
});

const valueOf = (label: string) =>
  screen.getByText(label, { selector: "dt, dt *" }).closest("div")?.querySelector("dd");
const button = (name: string) => screen.queryByRole("button", { name });

describe("/jobs/$jobId", () => {
  it("shows the job: who, where, the work, and that it waits to be scheduled", async () => {
    renderRoute("/jobs/j-1", { permissions: [JOBS_READ] });

    expect(await screen.findByRole("heading", { name: "Job 2001" })).toBeInTheDocument();
    expect(valueOf("Customer")).toHaveTextContent("Dana Diaz");
    expect(valueOf("Note")).toHaveTextContent("Dog in the yard");
    expect(valueOf("Work")).toHaveTextContent("Drain cleaning, 2 × Service call");
    expect(valueOf("Day")).toHaveTextContent("Not scheduled");
    expect(valueOf("Arrived")).toHaveTextContent("Not yet");
    expect(button("Schedule")).toBeInTheDocument();
    expect(button("Cancel job")).toBeInTheDocument();
    expect(button("Correct times")).not.toBeInTheDocument();
  });

  it("schedules the job on a day, at a time, for a length, with a plumber", async () => {
    renderRoute("/jobs/j-1", { permissions: [JOBS_READ, JOBS_MANAGE] });
    await userEvent.click(await screen.findByRole("button", { name: "Schedule" }));
    const dialog = await screen.findByRole("dialog", { name: "Schedule the job" });

    fireEvent.change(within(dialog).getByLabelText(/^Day/), { target: { value: "2026-12-02" } });
    fireEvent.change(within(dialog).getByLabelText(/^Time/), { target: { value: "13:30" } });
    await userEvent.click(within(dialog).getByRole("combobox", { name: /^Length/ }));
    await userEvent.click(await within(dialog).findByRole("option", { name: "1½ hours" }));
    await userEvent.click(await within(dialog).findByRole("combobox", { name: /^Plumber/ }));
    await userEvent.click(await within(dialog).findByRole("option", { name: "Rosa Diaz" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Schedule" }));

    expect(await screen.findByText("Job scheduled")).toBeInTheDocument();
    expect(sent).toEqual([
      {
        command: "scheduleJob",
        body: { id: "j-1", day: "2026-12-02", at: "13:30", length: "1h30", plumberId: "p-1", version: 0 },
      },
    ]);
  });

  it("opens Schedule on the job's schedule when it has one, to move it", async () => {
    job = waiting({
      status: "Scheduled",
      day: "2026-12-02",
      at: "13:30",
      hours: 1.5,
      length: "1h30",
      plumberId: "p-1",
      plumberName: "Rosa Diaz",
      version: 4,
    });
    renderRoute("/jobs/j-1", { permissions: [JOBS_READ, JOBS_MANAGE] });
    await userEvent.click(await screen.findByRole("button", { name: "Schedule" }));
    const dialog = await screen.findByRole("dialog", { name: "Schedule the job" });

    expect(within(dialog).getByLabelText(/^Day/)).toHaveValue("2026-12-02");
    expect(within(dialog).getByLabelText(/^Time/)).toHaveValue("13:30");
    expect(within(dialog).getByRole("combobox", { name: /^Length/ })).toHaveValue("1½ hours");
    await waitFor(() => expect(within(dialog).getByRole("combobox", { name: /^Plumber/ })).toHaveValue("Rosa Diaz"));
    fireEvent.change(within(dialog).getByLabelText(/^Time/), { target: { value: "15:00" } });
    await userEvent.click(within(dialog).getByRole("button", { name: "Schedule" }));

    expect(await screen.findByText("Job scheduled")).toBeInTheDocument();
    expect(sent).toEqual([
      {
        command: "scheduleJob",
        body: { id: "j-1", day: "2026-12-02", at: "15:00", length: "1h30", plumberId: "p-1", version: 4 },
      },
    ]);
  });

  it("cancels the job named by the path", async () => {
    renderRoute("/jobs/j-1", { permissions: [JOBS_READ, JOBS_MANAGE] });
    await userEvent.click(await screen.findByRole("button", { name: "Cancel job" }));

    expect(await screen.findByText("Job cancelled")).toBeInTheDocument();
    expect(sent).toEqual([{ command: "cancelJob", body: { id: "j-1", reason: null } }]);
  });

  it("shows a done job's times, when a back-dated one was entered, and corrects them", async () => {
    job = DONE;
    renderRoute("/jobs/j-1", { permissions: [JOBS_READ, JOBS_MANAGE] });
    await screen.findByRole("heading", { name: "Job 2001" });

    expect(valueOf("Arrived")).toHaveTextContent("Dec 1, 2026, 8:40 AM");
    expect(valueOf("Arrival entered late")).toHaveTextContent("Dec 1, 2026, 9:15 AM");
    expect(valueOf("Done entered late")).toHaveTextContent("—");
    expect(valueOf("Hours on site")).toHaveTextContent("1.5");
    expect(button("Schedule")).not.toBeInTheDocument();
    expect(button("Cancel job")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Correct times" }));
    const dialog = await screen.findByRole("dialog", { name: "Correct the times on site" });
    expect(within(dialog).getByLabelText(/^Arrived/)).toHaveValue("2026-12-01T08:40");
    expect(within(dialog).getByLabelText(/^Done/)).toHaveValue("2026-12-01T10:10");
    fireEvent.change(within(dialog).getByLabelText(/^Arrived/), { target: { value: "2026-12-01T08:30" } });
    fireEvent.change(within(dialog).getByLabelText(/^Done/), { target: { value: "2026-12-01T10:00" } });
    await userEvent.click(within(dialog).getByRole("button", { name: "Save times" }));

    expect(await screen.findByText("Times corrected")).toBeInTheDocument();
    expect(sent).toEqual([
      {
        command: "correctTimes",
        body: { id: "j-1", arrivedAt: "2026-12-01T13:30:00.000Z", doneAt: "2026-12-01T15:00:00.000Z", version: 0 },
      },
    ]);
  });
});

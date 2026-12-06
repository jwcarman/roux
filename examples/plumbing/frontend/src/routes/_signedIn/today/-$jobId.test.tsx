// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { server } from "@jwcarman/roux-web/testing";
import type { MyJob } from "../../../contract.gen";
import { JOBS_WORK } from "../../../permissions.gen";
import { renderRoute } from "../../../testing/route";

const scheduled = (changes: Partial<MyJob> = {}): MyJob => ({
  id: "j-1",
  title: "Job 2001",
  customerName: "Dana Diaz",
  customerPhone: "614-555-0142",
  propertyLabel: "12 Elm St, Columbus",
  propertyNote: "Gate code 4411",
  work: ["Drain cleaning"],
  status: "Scheduled",
  day: "2026-12-01",
  at: "08:00",
  arrivedAt: null,
  doneAt: null,
  canArrive: true,
  canFinish: false,
  canSayOnMyWay: true,
  ...changes,
});

let job: MyJob;
let sent: { command: string; body: unknown }[];

beforeEach(() => {
  job = scheduled();
  sent = [];
  server.use(
    http.get("/api/queries/myJob", () => HttpResponse.json(job)),
    http.post("/api/commands/:command", async ({ params, request }) => {
      sent.push({ command: String(params.command), body: await request.json() });
      return HttpResponse.json({ result: { id: "j-1" }, events: [] });
    }),
  );
});

const button = (name: string) => screen.queryByRole("button", { name });

describe("/today/$jobId", () => {
  it("shows where to go and what to do, and checks in now", async () => {
    renderRoute("/today/j-1", { permissions: [JOBS_WORK] });

    expect(await screen.findByRole("heading", { name: "Dana Diaz" })).toBeInTheDocument();
    expect(screen.getByText("Gate code 4411")).toBeInTheDocument();
    expect(screen.getByText("614-555-0142")).toBeInTheDocument();
    expect(button("I'm done")).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "I'm here" }));

    expect(await screen.findByText("Checked in")).toBeInTheDocument();
    expect(sent).toEqual([{ command: "markArrived", body: { id: "j-1", at: null } }]);
  });

  it("texts the customer the plumber is on the way, a 15-minute drive unless they pick another", async () => {
    renderRoute("/today/j-1", { permissions: [JOBS_WORK] });
    await userEvent.click(await screen.findByRole("button", { name: "On my way" }));
    const dialog = await screen.findByRole("dialog", { name: "Tell the customer you're on the way" });

    await userEvent.click(within(dialog).getByRole("combobox", { name: "Drive" }));
    await userEvent.click(await within(dialog).findByRole("option", { name: "About 30 minutes" }));
    await userEvent.click(within(dialog).getByRole("button", { name: "Send text" }));

    expect(await screen.findByText("Customer texted")).toBeInTheDocument();
    expect(sent).toEqual([{ command: "onMyWay", body: { id: "j-1", minutes: "30" } }]);
  });

  it("offers On my way only when the customer takes texts", async () => {
    job = scheduled({ canSayOnMyWay: false });
    renderRoute("/today/j-1", { permissions: [JOBS_WORK] });
    await screen.findByRole("heading", { name: "Dana Diaz" });
    expect(button("On my way")).not.toBeInTheDocument();
  });

  it("checks in at an earlier time", async () => {
    renderRoute("/today/j-1", { permissions: [JOBS_WORK] });
    await userEvent.click(await screen.findByRole("button", { name: "I got here earlier" }));
    const dialog = await screen.findByRole("dialog", { name: "When did you get here?" });

    fireEvent.change(within(dialog).getByLabelText(/^Got here at/), { target: { value: "2026-12-01T08:40" } });
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Checked in")).toBeInTheDocument();
    expect(sent).toEqual([{ command: "markArrived", body: { id: "j-1", at: "2026-12-01T13:40:00.000Z" } }]);
  });

  it("checks out of a job on site, now or earlier", async () => {
    job = scheduled({ status: "On site", arrivedAt: "2026-12-01T13:40:00Z", canArrive: false, canFinish: true });
    renderRoute("/today/j-1", { permissions: [JOBS_WORK] });
    await screen.findByRole("heading", { name: "Dana Diaz" });
    expect(button("I'm here")).not.toBeInTheDocument();
    expect(screen.getByText("Dec 1, 2026, 8:40 AM")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "I'm done" }));
    expect(await screen.findByText("Checked out")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "I finished earlier" }));
    const dialog = await screen.findByRole("dialog", { name: "When did you finish?" });
    fireEvent.change(within(dialog).getByLabelText(/^Finished at/), { target: { value: "2026-12-01T10:15" } });
    await userEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    // The first check-out's "Checked out" may still show, so wait for the second command itself.
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent).toEqual([
      { command: "markDone", body: { id: "j-1", at: null } },
      { command: "markDone", body: { id: "j-1", at: "2026-12-01T15:15:00.000Z" } },
    ]);
  });
});

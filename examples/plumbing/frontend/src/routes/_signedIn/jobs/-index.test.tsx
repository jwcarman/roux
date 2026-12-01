// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { pageOf, server } from "@jwcarman/roux-web/testing";
import type { JobRow } from "../../../contract.gen";
import { JOBS_READ } from "../../../permissions.gen";
import { renderRoute } from "../../../testing/route";

const job = (changes: Partial<JobRow>): JobRow => ({
  id: "j-1",
  number: 2001,
  reference: "2001",
  customerName: "Dana Diaz",
  propertyLabel: "12 Elm St, Columbus",
  work: "Drain cleaning",
  summary: "Dana Diaz: Drain cleaning",
  status: "To schedule",
  day: null,
  at: null,
  plumberName: null,
  version: 1,
  ...changes,
});

const WAITING = job({});
const BOOKED = job({
  id: "j-2",
  number: 2002,
  reference: "2002",
  customerName: "Priya Shah",
  summary: "Priya Shah: Faucet install",
  status: "Scheduled",
  day: "2026-12-01",
  at: "13:30",
  plumberName: "Rosa Diaz",
});

let asked: URLSearchParams[];

beforeEach(() => {
  asked = [];
  server.use(
    http.get("/api/queries/jobs", ({ request }) => {
      const params = new URL(request.url).searchParams;
      asked.push(params);
      return HttpResponse.json(pageOf(params.get("status") === "toSchedule" ? [WAITING] : [BOOKED], {}));
    }),
    // The job a link opens: its own page's test shows it.
    http.get("/api/queries/job", () => new HttpResponse(null, { status: 404 })),
    http.get("/api/queries/plumbers", () => HttpResponse.json({ people: [] })),
  );
});

describe("/jobs", () => {
  it("lists the jobs waiting for a day and a plumber", async () => {
    renderRoute("/jobs", { permissions: [JOBS_READ] });

    expect(await screen.findByRole("heading", { name: "Jobs" })).toBeInTheDocument();
    const waiting = screen.getByText("To schedule").closest(".chakra-card__root") as HTMLElement;
    expect(await within(waiting).findByRole("link", { name: "2001" })).toHaveAttribute("href", "/jobs/j-1");
    expect(within(waiting).getByText("Drain cleaning")).toBeInTheDocument();
  });

  it("shows what is booked on a calendar of the shown days, each opening its job", async () => {
    const { router } = renderRoute("/jobs?week=2026-12-01&view=day", { permissions: [JOBS_READ] });

    const booked = await screen.findByRole("link", { name: /Priya Shah: Faucet install/ });
    const calendarAsk = asked.find((params) => params.has("from"));
    expect(calendarAsk?.get("from")).toBe("2026-12-01");
    expect(calendarAsk?.get("to")).toBe("2026-12-01");
    expect(calendarAsk?.has("status")).toBe(false);

    await userEvent.click(booked);

    await waitFor(() => expect(router.state.location.pathname).toBe("/jobs/j-2"));
  });
});

// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { server } from "@jwcarman/roux-web/testing";
import type { EstimateSummary, InvoiceSummary, JobSummary } from "../../contract.gen";
import { ESTIMATES_READ, INVOICES_READ, JOBS_READ } from "../../permissions.gen";
import { renderRoute } from "../../testing/route";

const usd = (minorUnits: number) => ({ minorUnits, currency: "USD" });
const month = (iso: string, sent: number, won: number, lost: number) => ({
  month: iso,
  sent: usd(sent),
  won: usd(won),
  lost: usd(lost),
});

const SUMMARY: EstimateSummary = {
  months: [month("2026-11", 350000, 170000, 40000), month("2026-12", 52000, 0, 0)],
  openCount: 4,
  openValue: usd(142557),
  wonValue: usd(870248),
};

const JOBS: JobSummary = {
  weeks: [
    { week: "2026-11-29", booked: 3 },
    { week: "2026-12-06", booked: 1 },
  ],
  plumbers: [{ name: "Rosa Diaz", scheduled: 12.5, onSite: 14 }],
};

const INVOICES: InvoiceSummary = {
  months: [
    { month: "2026-11", invoiced: usd(240000), paid: usd(180000) },
    { month: "2026-12", invoiced: usd(60000), paid: usd(0) },
  ],
  ages: [
    { age: "Not due", owed: usd(60000) },
    { age: "1–30 days", owed: usd(42500) },
    { age: "31–60 days", owed: usd(0) },
    { age: "Over 60 days", owed: usd(0) },
  ],
  owed: usd(102500),
  overdue: usd(42500),
  anyOverdue: true,
};

beforeEach(() => {
  server.use(
    http.get("/api/queries/estimateSummary", () => HttpResponse.json(SUMMARY)),
    http.get("/api/queries/jobSummary", () => HttpResponse.json(JOBS)),
    http.get("/api/queries/invoiceSummary", () => HttpResponse.json(INVOICES)),
  );
});

const statValue = (label: string) => screen.getByText(label).nextElementSibling as HTMLElement;
/** The numbers a chart's Card holds, shown as its table. */
async function chartTable(title: string) {
  const card = screen.getByText(title).closest(".chakra-card__root") as HTMLElement;
  await userEvent.click(within(card).getByText("Table"));
  return within(card).getByRole("table");
}

describe("/dashboard", () => {
  it("shows what is owed, what is overdue, what is open and what was won", async () => {
    renderRoute("/dashboard", { permissions: [ESTIMATES_READ, INVOICES_READ] });

    expect(await screen.findByRole("heading", { name: "Dashboard" })).toBeInTheDocument();
    expect(await within(statValue("Owed to you")).findByText("$1,025.00")).toBeInTheDocument();
    expect(within(statValue("Overdue")).getByText("$425.00")).toBeInTheDocument();
    expect(within(statValue("Waiting on customers")).getByText("$1,425.57")).toBeInTheDocument();
    expect(within(statValue("Won, last 6 months")).getByText("$8,702.48")).toBeInTheDocument();
  });

  it("charts each month's estimates sent, won and lost", async () => {
    renderRoute("/dashboard", { permissions: [ESTIMATES_READ] });
    await screen.findByRole("heading", { name: "Dashboard" });

    await screen.findByText("Estimates sent");
    expect(within(await chartTable("Estimates sent")).getByText("$3,500.00")).toBeInTheDocument();
    const decided = await chartTable("Won and lost");
    expect(within(decided).getByText("Nov 26")).toBeInTheDocument();
    expect(within(decided).getByText("$1,700.00")).toBeInTheDocument();
    expect(within(decided).getByText("$400.00")).toBeInTheDocument();
  });

  it("charts the jobs booked each week ahead, and each plumber's hours scheduled and on site", async () => {
    renderRoute("/dashboard", { permissions: [ESTIMATES_READ, JOBS_READ] });
    await screen.findByRole("heading", { name: "Dashboard" });
    await screen.findAllByRole("radiogroup", { name: "View as" });

    const booked = await chartTable("Jobs booked, by week");
    expect(within(booked).getByText("Nov 29")).toBeInTheDocument();
    expect(within(booked).getByText("3")).toBeInTheDocument();
    const hours = await chartTable("Hours, scheduled and on site");
    expect(within(hours).getByText("Rosa Diaz")).toBeInTheDocument();
    expect(within(hours).getByText("12.5")).toBeInTheDocument();
    expect(within(hours).getByText("14")).toBeInTheDocument();
  });

  it("charts each month's money invoiced and paid, and what is owed by how late", async () => {
    renderRoute("/dashboard", { permissions: [ESTIMATES_READ, INVOICES_READ] });
    await screen.findByRole("heading", { name: "Dashboard" });
    await screen.findAllByRole("radiogroup", { name: "View as" });

    const money = await chartTable("Invoiced and paid");
    expect(within(money).getByText("Nov 26")).toBeInTheDocument();
    expect(within(money).getByText("$2,400.00")).toBeInTheDocument();
    expect(within(money).getByText("$1,800.00")).toBeInTheDocument();
    const ages = await chartTable("Owed, by how late");
    expect(within(ages).getByText("1–30 days")).toBeInTheDocument();
    expect(within(ages).getByText("$425.00")).toBeInTheDocument();
  });
});

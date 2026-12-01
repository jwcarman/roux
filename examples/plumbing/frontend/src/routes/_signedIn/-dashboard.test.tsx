// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import { server } from "@jwcarman/roux-web/testing";
import type { EstimateSummary } from "../../contract.gen";
import { ESTIMATES_READ } from "../../permissions.gen";
import { renderRoute } from "../../testing/route";

const usd = (minorUnits: number) => ({ minorUnits, currency: "USD" });
const month = (iso: string, sent: number, won: number, lost: number) => ({
  month: iso,
  sent: usd(sent),
  won: usd(won),
  lost: usd(lost),
});

const SUMMARY: EstimateSummary = {
  months: [month("2026-11-01", 350000, 170000, 40000), month("2026-12-01", 52000, 0, 0)],
  openCount: 4,
  openValue: usd(142557),
  wonValue: usd(870248),
};

beforeEach(() => {
  server.use(http.get("/api/queries/estimateSummary", () => HttpResponse.json(SUMMARY)));
});

const statValue = (label: string) => screen.getByText(label).nextElementSibling as HTMLElement;
/** The table of numbers a chart's Card holds, for a screen reader. */
const chartTable = (title: string) =>
  within(screen.getByText(title).closest(".chakra-card__root") as HTMLElement).getByRole("table", { hidden: true });

describe("/dashboard", () => {
  it("shows what is open and what was won", async () => {
    renderRoute("/dashboard", { permissions: [ESTIMATES_READ] });

    expect(await screen.findByRole("heading", { name: "Dashboard" })).toBeInTheDocument();
    expect(await within(statValue("Open estimates")).findByText("4")).toBeInTheDocument();
    expect(within(statValue("Waiting on customers")).getByText("$1,425.57")).toBeInTheDocument();
    expect(within(statValue("Won, last 6 months")).getByText("$8,702.48")).toBeInTheDocument();
  });

  it("charts each month's estimates sent, won and lost", async () => {
    renderRoute("/dashboard", { permissions: [ESTIMATES_READ] });
    await screen.findByRole("heading", { name: "Dashboard" });

    expect(await screen.findAllByRole("table", { hidden: true })).toHaveLength(2);
    expect(within(chartTable("Estimates sent")).getByText("$3,500.00")).toBeInTheDocument();
    const decided = chartTable("Won and lost");
    expect(within(decided).getByText("Nov 2026")).toBeInTheDocument();
    expect(within(decided).getByText("$1,700.00")).toBeInTheDocument();
    expect(within(decided).getByText("$400.00")).toBeInTheDocument();
  });
});

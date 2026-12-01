// @vitest-environment jsdom
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderSurface } from "../testSurface";
import { axisLabelOf, labelOf, ticksFor } from "./chart";

const usd = (minorUnits: number) => ({ minorUnits, currency: "USD" });
const months = [
  { month: "2026-10-01", won: usd(120000), lost: usd(5000) },
  { month: "2026-11-01", won: usd(30000), lost: null },
];

const chart = (extra: Record<string, unknown> = {}) => [
  {
    id: "root",
    component: "BarChart",
    rows: { "@path": "/months" },
    x: "month",
    xFormat: "month",
    format: "money",
    series: [
      { label: "Won", field: "won", tone: "success" },
      { label: "Lost", field: "lost", tone: "danger" },
    ],
    ...extra,
  },
];

/** The table a screen reader reads: each row's label, then its series' values. */
const tableRows = () =>
  within(screen.getByRole("table", { hidden: true }))
    .getAllByRole("row", { hidden: true })
    .map((row) => [...row.children].map((cell) => cell.textContent));

describe("BarChart's numbers", () => {
  it("are written out in a table, each row's label and its series' amounts", () => {
    renderSurface(chart(), { months });
    expect(tableRows()).toEqual([
      ["", "Won", "Lost"],
      ["Oct 2026", "$1,200.00", "$50.00"],
      ["Nov 2026", "$300.00", "$0.00"],
    ]);
  });

  it("are counts when the format is number, a missing one zero", () => {
    renderSurface(chart({ format: "number", xFormat: undefined, series: [{ label: "Jobs", field: "jobs" }] }), {
      months: [
        { month: "Week 1", jobs: 1204 },
        { month: "Week 2", jobs: null },
      ],
    });
    expect(tableRows()).toEqual([
      ["", "Jobs"],
      ["Week 1", "1,204"],
      ["Week 2", "0"],
    ]);
  });

  it("are zero for an amount a row lacks", () => {
    renderSurface(chart(), { months: [{ month: "2026-10-01", won: usd(500) }] });
    expect(tableRows()[1]).toEqual(["Oct 2026", "$5.00", "$0.00"]);
  });

  it("are in the currency of the rows' first amount, or the organization's when there is none", () => {
    const eur = (minorUnits: number | null) => (minorUnits === null ? null : { minorUnits, currency: "EUR" });
    const { view } = renderSurface(chart(), {
      months: [
        { month: "2026-10-01", won: null, lost: null },
        { month: "2026-11-01", won: null, lost: eur(990) },
      ],
    });
    expect(tableRows()[1]).toEqual(["Oct 2026", "€0.00", "€0.00"]);
    view.unmount();

    renderSurface(chart(), { months: [{ month: "2026-10-01", won: null, lost: null }] });
    expect(tableRows()[1]).toEqual(["Oct 2026", "$0.00", "$0.00"]);
  });

  it("say emptyText, or that there is nothing yet, when there are no rows", () => {
    const { view } = renderSurface(chart({ emptyText: "No estimates sent yet" }), { months: [] });
    expect(screen.getByText("No estimates sent yet")).toBeInTheDocument();
    expect(screen.queryByRole("table", { hidden: true })).not.toBeInTheDocument();
    view.unmount();

    renderSurface(chart(), {});
    expect(screen.getByText("Nothing yet")).toBeInTheDocument();
  });
});

describe("a BarChart's label", () => {
  it("on the axis is a date's day and month, and anything else as the table writes it", () => {
    expect(axisLabelOf("2026-11-05", "date")).toBe("Nov 5");
    expect(axisLabelOf("2026-11-01", "month")).toBe("Nov 2026");
    expect(axisLabelOf("Week 1", undefined)).toBe("Week 1");
    expect(axisLabelOf(null, "date")).toBe("");
  });

  it("is the field as it is, a month, or a date, as xFormat says", () => {
    expect(labelOf("Week 1", undefined)).toBe("Week 1");
    expect(labelOf("2026-11-01", "text")).toBe("2026-11-01");
    expect(labelOf("2026-11-01", "month")).toBe("Nov 2026");
    expect(labelOf("2026-11-05", "date")).toBe("Nov 5, 2026");
  });

  it("is a number written as text, or nothing for a missing one or anything else", () => {
    expect(labelOf(5, "month")).toBe("5");
    expect(labelOf(null, undefined)).toBe("");
    expect(labelOf({ month: 11 }, undefined)).toBe("");
    expect(labelOf(undefined, undefined)).toBe("");
  });
});

describe("a BarChart's value axis", () => {
  it("runs from zero to the first round step at or above the tallest bar, about five steps", () => {
    expect(ticksFor(2150)).toEqual([0, 500, 1000, 1500, 2000, 2500]);
    expect(ticksFor(1200)).toEqual([0, 250, 500, 750, 1000, 1250]);
    expect(ticksFor(3750)).toEqual([0, 1000, 2000, 3000, 4000]);
    expect(ticksFor(880)).toEqual([0, 200, 400, 600, 800, 1000]);
    expect(ticksFor(47)).toEqual([0, 10, 20, 30, 40, 50]);
    expect(ticksFor(5000)).toEqual([0, 1000, 2000, 3000, 4000, 5000]);
    expect(ticksFor(7)).toEqual([0, 2, 4, 6, 8]);
  });

  it("is zero to one when every bar is zero", () => {
    expect(ticksFor(0)).toEqual([0, 1]);
  });
});

describe("a BarChart drawn", () => {
  // jsdom lays nothing out; Recharts draws at the size its wrapper measures, so each element measures 600 by 300.
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(600);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(300);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  const drawing = () => screen.getByTestId("chart-drawing");
  const bars = (series: number) =>
    [...drawing().querySelectorAll(".recharts-bar")][series].querySelectorAll(".recharts-bar-rectangle path");
  const fills = () =>
    [...drawing().querySelectorAll(".recharts-bar")].map((bar) =>
      bar.querySelector(".recharts-bar-rectangle path")?.getAttribute("fill"),
    );
  const rounded = (bar: Element) => /A/.test(bar.getAttribute("d") ?? "");
  const xOf = (bar: Element) => Number(bar.getAttribute("x"));

  it("is hidden from a screen reader, which reads the table instead, and no taller than xs", async () => {
    renderSurface(chart(), { months });
    await waitFor(() => expect(bars(0)).toHaveLength(2));
    expect(drawing()).toHaveAttribute("aria-hidden", "true");
    // Nothing in it takes focus: a keyboard would land on what a screen reader is told is not there.
    expect(drawing().querySelector("[tabindex='0']")).toBeNull();
    expect(getComputedStyle(drawing()).maxHeight).toBe("320px");
  });

  it("colors each series by its tone, and the series that name none by the app's color, then info", async () => {
    const { view } = renderSurface(chart(), { months });
    await waitFor(() =>
      expect(fills()).toEqual(["var(--chakra-colors-green-solid)", "var(--chakra-colors-red-solid)"]),
    );
    view.unmount();

    renderSurface(
      chart({
        series: [
          { label: "Won", field: "won" },
          { label: "Lost", field: "lost" },
        ],
      }),
      { months },
    );
    await waitFor(() =>
      expect(fills()).toEqual(["var(--chakra-colors-color-palette-solid)", "var(--chakra-colors-blue-solid)"]),
    );
  });

  it("gives six series that name no tone six different colors, the app's first", async () => {
    const fields = ["a", "b", "c", "d", "e", "f"];
    renderSurface(chart({ series: fields.map((field) => ({ label: field, field })) }), {
      months: [Object.fromEntries([["month", "2026-10-01"], ...fields.map((field) => [field, usd(100)])])],
    });
    await waitFor(() =>
      expect(fills()).toEqual(
        ["color-palette", "blue", "orange", "green", "red", "gray"].map(
          (color) => `var(--chakra-colors-${color}-solid)`,
        ),
      ),
    );
  });

  it("draws each bar at its height at once, its top corners rounded, side by side", async () => {
    renderSurface(chart(), { months });
    await waitFor(() => expect(bars(0)).toHaveLength(2));
    const [won, lost] = [bars(0)[0], bars(1)[0]];
    expect(Number(won.getAttribute("height"))).toBeGreaterThan(Number(lost.getAttribute("height")) * 10);
    expect(rounded(won) && rounded(lost)).toBe(true);
    expect(xOf(lost)).toBeGreaterThan(xOf(won));
    // The axis tops out at its last tick, $1,250: the $1,200 bar fills that share of the plot.
    const plot = Number(drawing().querySelector("clipPath rect")?.getAttribute("height"));
    expect(Number(won.getAttribute("height"))).toBeCloseTo((plot * 1200) / 1250, 0);
  });

  it("stacks a row's series into one bar, rounded only on top, its axis reaching the pile", async () => {
    renderSurface(chart({ stacked: true }), {
      months: [...months, { month: "2026-12-01", won: usd(120000), lost: usd(40000) }],
    });
    await waitFor(() => expect(bars(0)).toHaveLength(3));
    // $1,200 and $400 piled is $1,600: the axis reaches $2K, where side by side it would stop at $1.25K.
    expect(
      [...drawing().querySelectorAll(".recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value")].at(-1)
        ?.textContent,
    ).toBe("$2K");
    const [won, lost] = [bars(0)[0], bars(1)[0]];
    expect(xOf(lost)).toBe(xOf(won));
    expect(rounded(won)).toBe(false);
    expect(rounded(lost)).toBe(true);
  });

  it("names its series in a legend only when there is more than one", async () => {
    const { view } = renderSurface(chart(), { months });
    await waitFor(() => expect(bars(0)).toHaveLength(2));
    // In the series' order, not the alphabet's.
    expect([...drawing().querySelectorAll(".recharts-legend-wrapper span")].map((span) => span.textContent)).toEqual([
      "",
      "Won",
      "",
      "Lost",
    ]);
    view.unmount();

    renderSurface(chart({ series: [{ label: "Won", field: "won" }] }), { months });
    await waitFor(() => expect(bars(0)).toHaveLength(2));
    expect(within(drawing()).queryByText("Won")).not.toBeInTheDocument();
  });

  it("labels its axes in short amounts, with a horizontal grid and no tick or axis lines", async () => {
    renderSurface(chart(), { months });
    await waitFor(() => expect(bars(0)).toHaveLength(2));
    const ticks = [
      ...drawing().querySelectorAll(".recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value"),
    ].map((tick) => tick.textContent);
    // Round steps (1, 2 or 5 of a power of ten), so the lines fall on amounts a person reads at a glance.
    expect(ticks).toEqual(["$0", "$250", "$500", "$750", "$1K", "$1.25K"]);
    expect(within(drawing()).getByText("Oct 2026")).toBeInTheDocument();
    expect(drawing().querySelector(".recharts-cartesian-axis-tick-line")).toBeNull();
    expect(drawing().querySelector(".recharts-cartesian-axis-line")).toBeNull();
    expect(drawing().querySelector(".recharts-cartesian-grid-vertical")).toBeNull();
    expect(drawing().querySelector(".recharts-cartesian-grid-horizontal line")).toHaveAttribute(
      "stroke",
      "var(--chakra-colors-border-muted)",
    );
  });

  it("labels every bar, a date as its day and month on the axis and in full in the table", async () => {
    const weeks = ["2026-11-29", "2026-12-06", "2026-12-13", "2026-12-20", "2026-12-27", "2027-01-03"];
    renderSurface(chart({ x: "week", xFormat: "date", format: "number", series: [{ label: "Jobs", field: "jobs" }] }), {
      months: weeks.map((week, i) => ({ week, jobs: i + 1 })),
    });
    await waitFor(() => expect(bars(0)).toHaveLength(6));
    const labels = [
      ...drawing().querySelectorAll(".recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value"),
    ].map((tick) => tick.textContent);
    expect(labels).toEqual(["Nov 29", "Dec 6", "Dec 13", "Dec 20", "Dec 27", "Jan 3"]);
    expect(tableRows()[1]).toEqual(["Nov 29, 2026", "1"]);
  });

  it("labels a count's axis in short numbers", async () => {
    renderSurface(chart({ format: "number", series: [{ label: "Jobs", field: "jobs" }] }), {
      months: [{ month: "2026-10-01", jobs: 4000 }],
    });
    await waitFor(() => expect(bars(0)).toHaveLength(1));
    const ticks = [
      ...drawing().querySelectorAll(".recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value"),
    ].map((tick) => tick.textContent);
    expect(ticks).toEqual(["0", "1K", "2K", "3K", "4K"]);
  });

  it("shows a bar group's exact amounts on hover", async () => {
    renderSurface(chart(), { months });
    await waitFor(() => expect(bars(0)).toHaveLength(2));
    fireEvent.mouseMove(drawing().querySelector(".recharts-surface") as Element, { clientX: 150, clientY: 150 });
    expect(await within(drawing()).findByText("$1,200.00")).toBeInTheDocument();
    expect(drawing().querySelector(".recharts-tooltip-cursor")).toHaveAttribute(
      "fill",
      "var(--chakra-colors-bg-muted)",
    );
  });
});

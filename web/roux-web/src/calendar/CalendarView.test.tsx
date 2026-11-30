// @vitest-environment jsdom
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setOrganization, testOrganization } from "../organization/organization";
import { renderInRouter } from "../testing/router";
import { CalendarView, type CalendarItemOf, type CalendarViewProps } from "./CalendarView";

const TODAY = "2026-11-30"; // a Monday

const item = (id: string, day: string, time: string | null, title: string, more: Partial<CalendarItemOf> = {}) => ({
  id,
  day,
  time,
  title,
  ...more,
});

const WEEK = [
  item("1", "2026-11-30", "15:00", "Dentist"),
  item("2", "2026-11-30", null, "Ship roux"),
  item("3", "2026-11-30", "09:00", "Standup", { tone: "success" as const }),
  item("4", "2026-12-01", "13:00", "Plan the calendar", {
    to: { to: "/members/$memberId", params: { memberId: "m-4" } },
  }),
];

function show(props: Partial<CalendarViewProps> = {}) {
  const calls = { date: vi.fn(), view: vi.fn(), layout: vi.fn() };
  const all: CalendarViewProps = {
    items: WEEK,
    capped: false,
    views: ["week", "day", "month", "agenda"],
    layouts: ["stacked"],
    date: TODAY,
    view: "week",
    layout: "stacked",
    navigation: true,
    emptyText: "Nothing planned",
    onDateChange: calls.date,
    onViewChange: calls.view,
    onLayoutChange: calls.layout,
    ...props,
  };
  renderInRouter(<CalendarView {...all} />);
  return calls;
}

beforeEach(() => setOrganization(testOrganization({ weekStart: 1, today: TODAY })));
afterEach(() => vi.restoreAllMocks());

describe("the toolbar", () => {
  it("names the range and moves by the view's step", async () => {
    const calls = show({ date: "2026-12-02" });
    expect(await screen.findByRole("heading", { name: "Nov 30 – Dec 6, 2026" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(calls.date).toHaveBeenLastCalledWith("2026-12-09");
    await userEvent.click(screen.getByRole("button", { name: "Previous" }));
    expect(calls.date).toHaveBeenLastCalledWith("2026-11-25");
    await userEvent.click(screen.getByRole("button", { name: "Today" }));
    expect(calls.date).toHaveBeenLastCalledWith(TODAY);
  });

  it("has no buttons to move when the app drives it", async () => {
    show({ navigation: false });
    await screen.findByRole("heading", { name: "Nov 30 – Dec 6, 2026" });
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Today" })).toBeNull();
  });

  it("offers a switch only between two or more views, in the order given", async () => {
    const calls = show({ views: ["month", "week"] });
    const views = await screen.findByRole("group", { name: "View" });
    expect(
      within(views)
        .getAllByRole("button")
        .map((b) => b.textContent),
    ).toEqual(["Month", "Week"]);
    expect(within(views).getByRole("button", { name: "Week" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(within(views).getByRole("button", { name: "Month" }));
    expect(calls.view).toHaveBeenCalledWith("month");
  });

  it("has no view switch for one view", async () => {
    show({ views: ["week"] });
    await screen.findByRole("heading", { name: "Nov 30 – Dec 6, 2026" });
    expect(screen.queryByRole("group", { name: "View" })).toBeNull();
  });

  it("offers the layout switch only where a layout applies", async () => {
    const calls = show({ layouts: ["stacked", "timeGrid"] });
    const layouts = await screen.findByRole("group", { name: "Layout" });
    await userEvent.click(within(layouts).getByRole("button", { name: "Grid" }));
    expect(calls.layout).toHaveBeenCalledWith("timeGrid");
  });

  it("has no layout switch on Month or Agenda, or with one layout", async () => {
    show({ layouts: ["stacked", "timeGrid"], view: "month" });
    await screen.findByRole("heading", { name: "November 2026" });
    expect(screen.queryByRole("group", { name: "Layout" })).toBeNull();
  });
});

describe("what it trusts", () => {
  it("shows the first view for a view it doesn't offer", async () => {
    show({ view: "year" });
    expect(await screen.findByRole("heading", { name: "Nov 30 – Dec 6, 2026" })).toBeInTheDocument();
  });

  it("shows the first view when none is given", async () => {
    show({ view: undefined, views: ["month", "week"] });
    expect(await screen.findByRole("heading", { name: "November 2026" })).toBeInTheDocument();
  });

  it("shows today for a date that isn't one", async () => {
    show({ date: "2026-02-30", view: "day" });
    expect(await screen.findByRole("heading", { name: "Monday, November 30, 2026" })).toBeInTheDocument();
  });

  it("shows today for no date", async () => {
    show({ date: "", view: "day" });
    expect(await screen.findByRole("heading", { name: "Monday, November 30, 2026" })).toBeInTheDocument();
  });

  it("says when the range has more items than it fetched", async () => {
    show({ capped: true });
    expect(await screen.findByText("Showing the first 1,000 items")).toBeInTheDocument();
  });
});

describe("stacked", () => {
  it("draws a column a day, all-day first, then by time", async () => {
    show();
    const monday = await screen.findByRole("region", { name: "Monday, November 30" });
    expect(
      within(monday)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["All dayShip roux", "09:00Standup", "15:00Dentist"]);
    expect(monday).toHaveAttribute("aria-current", "date");
    expect(screen.getAllByRole("region")).toHaveLength(7);
  });

  it("shows the empty text on a day with nothing", async () => {
    show();
    const sunday = await screen.findByRole("region", { name: "Sunday, December 6" });
    expect(within(sunday).getByText("Nothing planned")).toBeInTheDocument();
    expect(sunday).not.toHaveAttribute("aria-current");
  });

  it("draws Monday to Friday for Work week, and one day for Day", async () => {
    show({ view: "workWeek", views: ["workWeek", "day"] });
    await screen.findByRole("region", { name: "Friday, December 4" });
    expect(screen.getAllByRole("region")).toHaveLength(5);
  });

  it("links an item to its page", async () => {
    show();
    const link = await screen.findByRole("link", { name: "Plan the calendar" });
    expect(link).toHaveAttribute("href", "/members/m-4");
  });

  it("colours an item by its tone", async () => {
    show();
    const standup = (await screen.findByText("Standup")).closest("li");
    expect(standup).toHaveAttribute("data-tone", "success");
  });

  it("opens a day from its heading when Day is offered", async () => {
    const calls = show();
    await userEvent.click(await screen.findByRole("button", { name: "Tuesday, December 1" }));
    expect(calls.view).toHaveBeenCalledWith("day");
    expect(calls.date).toHaveBeenCalledWith("2026-12-01");
  });

  it("leaves a day's heading as text when Day isn't offered", async () => {
    show({ views: ["week"] });
    await screen.findByRole("region", { name: "Tuesday, December 1" });
    expect(screen.queryByRole("button", { name: "Tuesday, December 1" })).toBeNull();
  });
});

describe("Month", () => {
  const busy = Array.from({ length: 6 }, (_, i) => item(`b${i}`, "2026-12-08", `0${i + 1}:00`, `Busy ${i + 1}`));

  it("draws the month's whole weeks, the other months' days marked", async () => {
    show({ view: "month", date: "2026-12-15", items: [] });
    await screen.findByRole("heading", { name: "December 2026" });
    const cells = screen.getAllByRole("gridcell");
    expect(cells).toHaveLength(35);
    expect(cells[0]).toHaveAttribute("data-outside");
    expect(cells[1]).not.toHaveAttribute("data-outside");
  });

  it("shows three items a day, then how many more, which opens the day", async () => {
    const calls = show({ view: "month", date: "2026-12-15", items: busy });
    await screen.findByText("Busy 3");
    expect(screen.queryByText("Busy 4")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "+3 more" }));
    expect(calls.view).toHaveBeenCalledWith("day");
    expect(calls.date).toHaveBeenCalledWith("2026-12-08");
  });

  it("shows every item of a day that has three", async () => {
    show({ view: "month", date: "2026-12-15", items: busy.slice(0, 3) });
    await screen.findByText("Busy 3");
    expect(screen.queryByRole("button", { name: /more/ })).toBeNull();
  });
});

describe("Agenda", () => {
  it("is a row a day, the time or All day beside each item, today marked", async () => {
    show({ view: "agenda" });
    const monday = await screen.findByRole("region", { name: "Monday, November 30" });
    expect(within(monday).getByText("Today")).toBeInTheDocument();
    expect(within(monday).getByText("All day")).toBeInTheDocument();
    const tuesday = screen.getByRole("region", { name: "Tuesday, December 1" });
    expect(within(tuesday).queryByText("Today")).toBeNull();
    expect(
      within(screen.getByRole("region", { name: "Sunday, December 6" })).getByText("Nothing planned"),
    ).toBeVisible();
  });
});

describe("on a phone", () => {
  beforeEach(() => {
    vi.spyOn(window, "matchMedia").mockImplementation(
      (query) =>
        ({
          matches: true,
          media: query,
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
        }) as unknown as MediaQueryList,
    );
  });

  it("draws Week as Agenda", async () => {
    show();
    const monday = await screen.findByRole("region", { name: "Monday, November 30" });
    expect(within(monday).getByText("Today")).toBeInTheDocument();
  });

  it("draws Month as a count a day", async () => {
    show({ view: "month", date: "2026-12-15" });
    await screen.findByRole("heading", { name: "December 2026" });
    expect(screen.getByText("3 items")).toBeInTheDocument();
    expect(screen.queryByText("Dentist")).toBeNull();
  });
});

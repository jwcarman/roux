// @vitest-environment jsdom
import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setOrganization, testOrganization } from "../organization/organization";
import { paletteOf, rulesFor } from "../testing/css";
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
    ).toEqual(["All dayShip roux", "9:00 AMStandup", "3:00 PMDentist"]);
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

  it("says how many more without a button when there is no day view to open", async () => {
    show({ views: ["month"], view: "month", date: "2026-12-15", items: busy });
    expect(await screen.findByText("+3 more")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "+3 more" })).toBeNull();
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

describe("how it looks", () => {
  const region = (name: string) => screen.getByRole("region", { name });

  it("labels every view and layout", async () => {
    show({ views: ["day", "workWeek", "week", "month", "agenda"], layouts: ["stacked", "timeGrid"] });
    const labels = (name: string) =>
      within(screen.getByRole("group", { name }))
        .getAllByRole("button")
        .map((b) => b.textContent);
    await screen.findByRole("group", { name: "View" });
    expect(labels("View")).toEqual(["Day", "Work week", "Week", "Month", "Agenda"]);
    expect(labels("Layout")).toEqual(["Stacked", "Grid"]);
  });

  it("presses the view shown, solid, and leaves the others outlined", async () => {
    show({ views: ["week", "month"] });
    const views = await screen.findByRole("group", { name: "View" });
    const week = within(views).getByRole("button", { name: "Week" });
    const month = within(views).getByRole("button", { name: "Month" });
    expect(month).toHaveAttribute("aria-pressed", "false");
    expect(rulesFor(week)).toContain("background:var(--chakra-colors-color-palette-solid)");
    expect(rulesFor(month)).not.toContain("background:var(--chakra-colors-color-palette-solid)");
    expect(rulesFor(month)).toContain("--outline-color:var(--chakra-colors-color-palette-border)");
  });

  it.each(["day", "workWeek"] as const)("offers the layout switch on %s", async (view) => {
    show({ views: ["day", "workWeek", "week"], view, layouts: ["stacked", "timeGrid"] });
    expect(await screen.findByRole("group", { name: "Layout" })).toBeInTheDocument();
  });

  it("has no layout switch on Week with one layout", async () => {
    show({ layouts: ["stacked"] });
    await screen.findByRole("group", { name: "View" });
    expect(screen.queryByRole("group", { name: "Layout" })).toBeNull();
  });

  it("heads each day with its weekday and number, today's on the theme's palette", async () => {
    show();
    const monday = await screen.findByRole("region", { name: "Monday, November 30" });
    const digits = within(monday).getByText("30");
    expect(within(monday).getByText("Mon")).toBeInTheDocument();
    expect(rulesFor(digits.parentElement as HTMLElement)).toContain(
      "background:var(--chakra-colors-color-palette-solid)",
    );
    // Trimmed to the digits' own height, so the pill centres the digits themselves.
    expect(rulesFor(digits)).toContain("text-box:trim-both cap alphabetic");
    const pill = digits.parentElement as HTMLElement;
    expect(rulesFor(pill)).toContain("color:var(--chakra-colors-color-palette-contrast)");
    expect(rulesFor(pill)).toContain("padding-inline:var(--chakra-spacing-2)");
    // A low pill, its number centred, two digits included.
    for (const rule of [
      "display:inline-flex",
      "align-items:center",
      "justify-content:center",
      "min-width:var(--chakra-sizes-7)",
      "height:25px",
      "border-radius:var(--chakra-radii-full)",
    ])
      expect(rulesFor(pill)).toContain(rule);
    const tuesday = within(region("Tuesday, December 1")).getByText("1").parentElement as HTMLElement;
    expect(rulesFor(tuesday)).not.toContain("color-palette");
    expect(rulesFor(tuesday)).not.toContain("padding-inline");
    expect(rulesFor(tuesday)).toContain("display:inline-block");
  });

  it("draws a column a day, divided, the weekend shaded", async () => {
    show();
    const monday = await screen.findByRole("region", { name: "Monday, November 30" });
    expect(rulesFor(monday.parentElement as HTMLElement)).toContain("repeat(7, minmax(0, 1fr))");
    expect(rulesFor(monday)).toContain("border-inline-start-width:0");
    expect(rulesFor(region("Tuesday, December 1"))).toContain("border-inline-start-width:1px");
    expect(rulesFor(region("Saturday, December 5"))).toContain("--chakra-colors-bg-subtle");
    expect(rulesFor(region("Sunday, December 6"))).toContain("--chakra-colors-bg-subtle");
    expect(rulesFor(monday)).not.toContain("--chakra-colors-bg-subtle");
  });

  it("leaves a weekend unshaded on Day", async () => {
    show({ view: "day", date: "2026-12-05" });
    const saturday = await screen.findByRole("region", { name: "Saturday, December 5" });
    expect(rulesFor(saturday)).not.toContain("--chakra-colors-bg-subtle");
  });

  it("marks a day's heading as a button to hover and focus", async () => {
    show();
    const heading = await screen.findByRole("button", { name: "Monday, November 30" });
    const rules = rulesFor(heading);
    expect(rules).toMatch(/:hover[^}]*background:var\(--chakra-colors-bg-muted\)/);
    expect(rules).toMatch(/:focus-visible[^}]*outline:2px solid/);
    expect(rules).toMatch(/:focus-visible[^}]*outline-color:var\(--chakra-colors-color-palette-focus-ring\)/);
  });

  it("draws an item as a block, its time above its title", async () => {
    show({ items: [item("1", "2026-12-01", "09:00", "Standup")] });
    const block = (await screen.findByText("Standup")).closest("li") as HTMLElement;
    expect(getComputedStyle(block).display).toBe("block");
    expect(getComputedStyle(block).paddingTop).toBe("4px");
    expect(getComputedStyle(block).whiteSpace).not.toBe("nowrap");
    expect(rulesFor(within(block).getByText("Standup"))).not.toContain("text-overflow:ellipsis");
    for (const span of within(block).getAllByText(/./, { selector: "li > span" })) {
      expect(rulesFor(span)).toContain("display:block");
    }
  });

  it("draws an item in a month cell on one line", async () => {
    show({ view: "month", date: "2026-12-15", items: [item("1", "2026-12-08", "09:00", "Standup")] });
    const line = (await screen.findByText("Standup")).closest("li") as HTMLElement;
    expect(getComputedStyle(line).display).toBe("flex");
    expect(getComputedStyle(line).paddingTop).toBe("0px");
    expect(getComputedStyle(line).whiteSpace).toBe("nowrap");
    for (const span of within(line).getAllByText(/./, { selector: "li > span" })) {
      expect(rulesFor(span)).toContain("display:inline;");
    }
  });

  it("shows a time to the minute, in the organization's locale", async () => {
    show({ items: [item("1", "2026-11-30", "09:00:00", "Standup")] });
    const standup = (await screen.findByText("Standup")).closest("li") as HTMLElement;
    expect(standup).toHaveTextContent("9:00 AMStandup");
  });

  it("shows a time in 24 hours where the locale does", async () => {
    setOrganization(testOrganization({ weekStart: 1, today: TODAY, locale: "en-GB" }));
    show({ items: [item("1", "2026-11-30", "15:00", "Dentist")] });
    const dentist = (await screen.findByText("Dentist")).closest("li") as HTMLElement;
    expect(dentist).toHaveTextContent("15:00Dentist");
  });

  it("marks today in Agenda", async () => {
    show({ view: "agenda" });
    expect(await screen.findByRole("region", { name: "Monday, November 30" })).toHaveAttribute("aria-current", "date");
  });
});

describe("Month's cells", () => {
  const month = () => show({ view: "month", date: "2026-12-15", items: [item("1", "2026-12-08", "09:00", "Standup")] });
  const cell = (name: string) => screen.getByRole("gridcell", { name });

  it("names the weekdays and draws a row a week", async () => {
    month();
    await screen.findByRole("heading", { name: "December 2026" });
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual([
      "Mon",
      "Tue",
      "Wed",
      "Thu",
      "Fri",
      "Sat",
      "Sun",
    ]);
    expect(screen.getAllByRole("row")).toHaveLength(6);
  });

  it("divides the days, marks today and shades the other months' days", async () => {
    month();
    await screen.findByRole("heading", { name: "December 2026" });
    const outside = cell("Monday, November 30");
    expect(rulesFor(outside)).toContain("border-inline-start-width:0");
    expect(rulesFor(cell("Tuesday, December 1"))).toContain("border-inline-start-width:1px");
    expect(outside).toHaveAttribute("aria-current", "date");
    expect(outside).toHaveAttribute("data-outside", "");
    expect(cell("Tuesday, December 1")).not.toHaveAttribute("aria-current");
    expect(rulesFor(outside)).toContain("--chakra-colors-bg-subtle");
    expect(rulesFor(cell("Tuesday, December 1"))).not.toContain("--chakra-colors-bg-subtle");
    const today = within(outside).getByText("30").parentElement as HTMLElement;
    expect(rulesFor(today)).toContain("background:var(--chakra-colors-color-palette-solid)");
    expect(rulesFor(today)).toContain("color:var(--chakra-colors-color-palette-contrast)");
    expect(rulesFor(within(cell("Friday, January 1")).getByText("1").parentElement as HTMLElement)).toContain(
      "--chakra-colors-fg-subtle",
    );
    expect(rulesFor(within(cell("Tuesday, December 1")).getByText("1"))).not.toMatch(/color:var/);
  });

  it("lists nothing on a day with nothing", async () => {
    month();
    await screen.findByText("Standup");
    expect(within(cell("Tuesday, December 1")).queryAllByRole("listitem")).toEqual([]);
  });
});

describe("on a phone, as the screen changes", () => {
  /** A media query whose answer the test sets, and the listeners the calendar added to it. */
  function fakeScreen() {
    const listeners = new Map<string, Set<() => void>>();
    const screenState = { matches: false, asked: [] as string[] };
    vi.spyOn(window, "matchMedia").mockImplementation((query) => {
      screenState.asked.push(query);
      return {
        get matches() {
          return screenState.matches;
        },
        media: query,
        addEventListener: (type: string, listener: () => void) => {
          listeners.set(type, (listeners.get(type) ?? new Set()).add(listener));
        },
        removeEventListener: (type: string, listener: () => void) => listeners.get(type)?.delete(listener),
      } as unknown as MediaQueryList;
    });
    return { screenState, listeners };
  }

  it("asks whether the screen is narrower than md, and redraws when it changes", async () => {
    const { screenState, listeners } = fakeScreen();
    show();
    await screen.findByRole("region", { name: "Monday, November 30" });
    expect(screenState.asked).toContain("(max-width: 47.99em)");
    expect(within(screen.getByRole("region", { name: "Monday, November 30" })).queryByText("Today")).toBeNull();
    screenState.matches = true;
    act(() => listeners.get("change")?.forEach((listener) => listener()));
    expect(within(screen.getByRole("region", { name: "Monday, November 30" })).getByText("Today")).toBeInTheDocument();
  });

  it("stops listening when it goes", async () => {
    const { listeners } = fakeScreen();
    const { unmount } = renderInRouter(
      <CalendarView
        items={[]}
        capped={false}
        views={["week"]}
        layouts={["stacked"]}
        date={TODAY}
        view="week"
        layout="stacked"
        navigation
        emptyText="Nothing planned"
        onDateChange={vi.fn()}
        onViewChange={vi.fn()}
        onLayoutChange={vi.fn()}
      />,
    );
    await screen.findByRole("region", { name: "Monday, November 30" });
    expect(listeners.get("change")?.size).toBeGreaterThan(0);
    unmount();
    expect(listeners.get("change")?.size).toBe(0);
  });

  it("keeps Day as a day", async () => {
    const { screenState } = fakeScreen();
    screenState.matches = true;
    show({ view: "day" });
    const monday = await screen.findByRole("region", { name: "Monday, November 30" });
    expect(within(monday).queryByText("Today")).toBeNull();
  });

  it("shows a dot an item, in its tone, and the count, singular for one", async () => {
    const { screenState } = fakeScreen();
    screenState.matches = true;
    show({
      view: "month",
      date: "2026-12-15",
      items: [item("1", "2026-12-08", "09:00", "Standup", { tone: "success" }), item("2", "2026-12-09", null, "Ship")],
    });
    await screen.findByRole("heading", { name: "December 2026" });
    const tuesday = screen.getByRole("gridcell", { name: "Tuesday, December 8" });
    expect(within(tuesday).getByText("1 item")).toBeInTheDocument();
    const dots = tuesday.querySelectorAll("[aria-hidden] > div");
    expect(dots).toHaveLength(1);
    expect(paletteOf(dots[0])).toBe("green");
    expect(rulesFor(dots[0])).toContain("background:var(--chakra-colors-color-palette-solid)");
    const empty = screen.getByRole("gridcell", { name: "Monday, December 7" });
    expect(empty).not.toHaveTextContent("item");
  });
});

describe("the time grid", () => {
  const grid = (props: Partial<CalendarViewProps> = {}) =>
    show({ layouts: ["stacked", "timeGrid"], layout: "timeGrid", ...props });

  /** jsdom lays nothing out: an hour's row sits 40px below the one before it. */
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, "offsetTop", "get").mockImplementation(function (this: HTMLElement) {
      return Number(this.dataset.hourLabel ?? 0) * 40;
    });
  });

  it("shows the all-day items in a strip above the hours", async () => {
    grid();
    const strip = await screen.findByRole("group", { name: "All day" });
    expect(within(strip).getByText("Ship roux")).toBeInTheDocument();
    expect(within(strip).queryByText("Dentist")).toBeNull();
  });

  it("names an all-day item by its title alone: the strip says All day once", async () => {
    grid();
    const strip = await screen.findByRole("group", { name: "All day" });
    const ship = within(strip).getByText("Ship roux").closest("li") as HTMLElement;
    expect(ship).toHaveTextContent(/^Ship roux$/);
    expect(rulesFor(within(ship).getByText("Ship roux"))).toContain("text-overflow:ellipsis");
  });

  it("puts an item's time above its title, cut to one line, in its hour", async () => {
    grid();
    const dentist = (await screen.findByText("Dentist")).closest("li") as HTMLElement;
    expect(dentist).toHaveTextContent("3:00 PMDentist");
    expect(getComputedStyle(dentist).display).toBe("block");
    expect(getComputedStyle(dentist).paddingTop).toBe("2px");
    expect(rulesFor(within(dentist).getByText("Dentist"))).toContain("text-overflow:ellipsis");
  });

  /** The hour labels down the side, with the locale's spaces made plain. */
  const hourLabels = async () => {
    const hours = await screen.findByRole("group", { name: "Hours" });
    return Array.from(hours.querySelectorAll("[data-hour-label]")).map((l) => l.textContent.replace(/\s/g, " "));
  };

  it("draws a row an hour, labelled in the organization's locale", async () => {
    grid();
    const labels = await hourLabels();
    expect(labels).toHaveLength(24);
    expect(labels[0]).toBe("12 AM");
    expect(labels[9]).toBe("9 AM");
    expect(labels[13]).toBe("1 PM");
    expect(labels[23]).toBe("11 PM");
  });

  it("labels the hours in 24 hours where the locale does", async () => {
    setOrganization(testOrganization({ weekStart: 1, today: TODAY, locale: "en-GB" }));
    grid();
    const labels = await hourLabels();
    expect(labels[0]).toBe("00");
    expect(labels[13]).toBe("13");
  });

  it("puts an item in its hour, under its day", async () => {
    grid();
    const dentist = (await screen.findByText("Dentist")).closest("[data-hour]") as HTMLElement;
    expect(dentist.dataset.hour).toBe("15");
    expect(dentist.dataset.day).toBe("2026-11-30");
    const plan = (screen.getByText("Plan the calendar").closest("[data-hour]") as HTMLElement).dataset;
    expect([plan.day, plan.hour]).toEqual(["2026-12-01", "13"]);
  });

  it("puts two items in one hour side by side", async () => {
    grid({
      items: [item("1", "2026-11-30", "09:00", "Standup"), item("2", "2026-11-30", "09:30", "Coffee")],
    });
    const cell = (await screen.findByText("Standup")).closest("[data-hour]") as HTMLElement;
    expect(within(cell).getByText("Coffee")).toBeInTheDocument();
    expect(getComputedStyle(cell).display).toBe("flex");
    // The two share the hour's width equally, however long their titles.
    expect(rulesFor(cell)).toMatch(/>li\{[^}]*;flex:1;min-width:0;/);
  });

  it("heads each day as the stacked layout does, today marked", async () => {
    grid();
    const monday = await screen.findByRole("columnheader", { name: "Monday, November 30" });
    expect(monday).toHaveAttribute("aria-current", "date");
    expect(within(monday).getByText("Mon")).toBeInTheDocument();
    expect(screen.getAllByRole("columnheader")).toHaveLength(7);
  });

  it("lays the days out beside the hours, divided, the weekend shaded", async () => {
    grid();
    const hours = await screen.findByRole("group", { name: "Hours" });
    const strip = screen.getByRole("group", { name: "All day" });
    expect(rulesFor(strip)).toContain("grid-template-columns:3.5rem repeat(7, minmax(0, 1fr))");
    const rows = Array.from(hours.children) as HTMLElement[];
    expect(rulesFor(rows[0])).toContain("border-top-width:0");
    expect(rulesFor(rows[1])).toContain("border-top-width:1px");
    const saturday = screen.getByRole("columnheader", { name: "Saturday, December 5" });
    expect(rulesFor(saturday)).toContain("--chakra-colors-bg-subtle");
    expect(rulesFor(screen.getByRole("columnheader", { name: "Monday, November 30" }))).not.toContain(
      "--chakra-colors-bg-subtle",
    );
    const saturdayAt9 = hours.querySelector('[data-day="2026-12-05"][data-hour="9"]') as HTMLElement;
    expect(rulesFor(saturdayAt9)).toContain("--chakra-colors-bg-subtle");
  });

  it("leaves a weekend unshaded on Day", async () => {
    grid({ view: "day", date: "2026-12-05" });
    const saturday = await screen.findByRole("columnheader", { name: "Saturday, December 5" });
    expect(rulesFor(saturday)).not.toContain("--chakra-colors-bg-subtle");
  });

  it("marks only today's heading", async () => {
    grid();
    const tuesday = await screen.findByRole("columnheader", { name: "Tuesday, December 1" });
    expect(tuesday).not.toHaveAttribute("aria-current");
    expect(rulesFor(within(tuesday).getByText("1").parentElement as HTMLElement)).not.toContain("color-palette-solid");
    const today = within(screen.getByRole("columnheader", { name: "Monday, November 30" })).getByText("30")
      .parentElement as HTMLElement;
    expect(rulesFor(today)).toContain("background:var(--chakra-colors-color-palette-solid)");
  });

  it("leaves a day with no all-day items empty in the strip", async () => {
    grid();
    const strip = await screen.findByRole("group", { name: "All day" });
    expect(within(strip).getAllByRole("listitem")).toHaveLength(1);
    expect(getComputedStyle(within(strip).getByRole("listitem")).paddingTop).toBe("2px");
  });

  it("scrolls to an earlier hour when an earlier item arrives", async () => {
    function Growing() {
      const [items, setItems] = useState<CalendarItemOf[]>(WEEK);
      return (
        <>
          <button type="button" onClick={() => setItems([item("9", "2026-12-02", "05:00", "Early"), ...WEEK])}>
            Add early
          </button>
          <CalendarView
            items={items}
            capped={false}
            views={["week"]}
            layouts={["timeGrid"]}
            date={TODAY}
            view="week"
            layout="timeGrid"
            navigation
            emptyText="Nothing planned"
            onDateChange={vi.fn()}
            onViewChange={vi.fn()}
            onLayoutChange={vi.fn()}
          />
        </>
      );
    }
    renderInRouter(<Growing />);
    const hours = await screen.findByRole("group", { name: "Hours" });
    expect(hours.scrollTop).toBe(320);
    await userEvent.click(screen.getByRole("button", { name: "Add early" }));
    expect(hours.scrollTop).toBe(200);
  });

  it("opens at 08:00", async () => {
    grid();
    const hours = await screen.findByRole("group", { name: "Hours" });
    expect(hours.scrollTop).toBe(320);
  });

  it("opens at the first item's hour when it is earlier", async () => {
    grid({ items: [item("1", "2026-12-02", "06:30", "Early run"), ...WEEK] });
    const hours = await screen.findByRole("group", { name: "Hours" });
    expect(hours.scrollTop).toBe(240);
  });

  it("puts an item whose time is not HH:mm in the all-day strip, and still opens at 08:00", async () => {
    grid({ items: [item("1", "2026-12-02", "9:00", "Odd time"), item("2", "2026-12-02", "25:00", "No such hour")] });
    const strip = await screen.findByRole("group", { name: "All day" });
    expect(within(strip).getByText("Odd time")).toBeInTheDocument();
    expect(within(strip).getByText("No such hour")).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Hours" }).scrollTop).toBe(320);
  });

  it("draws one column for Day", async () => {
    grid({ view: "day" });
    await screen.findByRole("group", { name: "Hours" });
    expect(screen.getAllByRole("columnheader")).toHaveLength(1);
  });

  it("is stacked when the layout says so", async () => {
    show({ layouts: ["stacked", "timeGrid"], layout: "stacked" });
    await screen.findByRole("region", { name: "Monday, November 30" });
    expect(screen.queryByRole("group", { name: "Hours" })).toBeNull();
  });
});

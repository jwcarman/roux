import { beforeEach, describe, expect, it } from "vitest";
import { setOrganization, testOrganization } from "../organization/organization";
import { addDays, byDay, daysOf, rangeLabel, rangeOf, step, validDate } from "./range";

describe("rangeOf", () => {
  beforeEach(() => setOrganization(testOrganization({ weekStart: 1 })));

  it("is the day itself for Day", () => {
    expect(rangeOf("day", "2026-12-02")).toEqual({ from: "2026-12-02", to: "2026-12-02" });
  });

  it("is Monday to Friday for Work week, whatever the organization's week start", () => {
    expect(rangeOf("workWeek", "2026-12-02")).toEqual({ from: "2026-11-30", to: "2026-12-04" });
    expect(rangeOf("workWeek", "2026-12-06")).toEqual({ from: "2026-11-30", to: "2026-12-04" });
    setOrganization(testOrganization({ weekStart: 0 }));
    expect(rangeOf("workWeek", "2026-12-06")).toEqual({ from: "2026-11-30", to: "2026-12-04" });
    expect(rangeOf("workWeek", "2026-11-29")).toEqual({ from: "2026-11-23", to: "2026-11-27" });
  });

  it("is the organization's week for Week and Agenda", () => {
    expect(rangeOf("week", "2026-12-06")).toEqual({ from: "2026-11-30", to: "2026-12-06" });
    expect(rangeOf("agenda", "2026-11-30")).toEqual({ from: "2026-11-30", to: "2026-12-06" });
    setOrganization(testOrganization({ weekStart: 0 }));
    expect(rangeOf("week", "2026-12-02")).toEqual({ from: "2026-11-29", to: "2026-12-05" });
  });

  it("is the month's whole weeks for Month", () => {
    expect(rangeOf("month", "2026-12-15")).toEqual({ from: "2026-11-30", to: "2027-01-03" });
    expect(rangeOf("month", "2027-02-10")).toEqual({ from: "2027-02-01", to: "2027-02-28" });
    setOrganization(testOrganization({ weekStart: 0 }));
    expect(rangeOf("month", "2026-12-15")).toEqual({ from: "2026-11-29", to: "2027-01-02" });
  });
});

describe("step", () => {
  beforeEach(() => setOrganization(testOrganization({ weekStart: 1 })));

  it("moves a day, a week or a month", () => {
    expect(step("day", "2026-12-31", 1)).toBe("2027-01-01");
    expect(step("day", "2026-12-01", -1)).toBe("2026-11-30");
    expect(step("workWeek", "2026-12-02", 1)).toBe("2026-12-09");
    expect(step("week", "2026-12-30", 1)).toBe("2027-01-06");
    expect(step("agenda", "2026-12-30", -1)).toBe("2026-12-23");
    expect(step("month", "2026-12-15", 1)).toBe("2027-01-01");
    expect(step("month", "2026-03-31", -1)).toBe("2026-02-01");
  });
});

describe("addDays", () => {
  it("never lands a day off across a change of clocks", () => {
    expect(addDays("2026-03-07", 1)).toBe("2026-03-08");
    expect(addDays("2026-03-08", 1)).toBe("2026-03-09");
    expect(addDays("2026-03-29", 1)).toBe("2026-03-30");
    expect(addDays("2026-11-01", 1)).toBe("2026-11-02");
    expect(addDays("2026-10-25", -1)).toBe("2026-10-24");
  });
});

describe("daysOf", () => {
  it("lists every day from the first to the last, both included", () => {
    expect(daysOf("2026-12-30", "2027-01-02")).toEqual(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
    expect(daysOf("2026-12-02", "2026-12-02")).toEqual(["2026-12-02"]);
  });
});

describe("rangeLabel", () => {
  beforeEach(() => setOrganization(testOrganization({ weekStart: 1 })));

  it("names the range each view shows", () => {
    expect(rangeLabel("week", "2026-12-02")).toBe("Nov 30 – Dec 6, 2026");
    expect(rangeLabel("agenda", "2026-12-02")).toBe("Nov 30 – Dec 6, 2026");
    expect(rangeLabel("workWeek", "2026-12-02")).toBe("Nov 30 – Dec 4, 2026");
    expect(rangeLabel("week", "2026-12-30")).toBe("Dec 28, 2026 – Jan 3, 2027");
    expect(rangeLabel("week", "2026-12-09")).toBe("Dec 7 – 13, 2026");
    expect(rangeLabel("month", "2026-12-15")).toBe("December 2026");
    expect(rangeLabel("day", "2026-11-30")).toBe("Monday, November 30, 2026");
  });
});

describe("validDate", () => {
  it("is the day when it is a real one, else today", () => {
    expect(validDate("2026-12-09", "2026-11-30")).toBe("2026-12-09");
    expect(validDate("2026-02-30", "2026-11-30")).toBe("2026-11-30");
    expect(validDate("garbage", "2026-11-30")).toBe("2026-11-30");
    expect(validDate("", "2026-11-30")).toBe("2026-11-30");
    expect(validDate(undefined, "2026-11-30")).toBe("2026-11-30");
    expect(validDate(20261209, "2026-11-30")).toBe("2026-11-30");
  });
});

describe("byDay", () => {
  type Item = { d: string; t: string | null; title: string };
  const group = (items: Item[]) =>
    byDay(
      items,
      (i) => i.d,
      (i) => i.t,
    );

  it("compares times to the minute, so 09:00:00 and 09:00 keep their order", () => {
    const got = group([
      { d: "2026-12-01", t: "09:00:00", title: "first" },
      { d: "2026-12-01", t: "09:00", title: "second" },
    ]);
    expect(got.get("2026-12-01")?.map((i) => i.title)).toEqual(["first", "second"]);
  });

  it("groups by day, all-day first, then by time, keeping the order of equals", () => {
    const got = group([
      { d: "2026-12-01", t: "13:00", title: "c" },
      { d: "2026-12-02", t: "09:00", title: "x" },
      { d: "2026-12-01", t: null, title: "a" },
      { d: "2026-12-01", t: "09:00", title: "b1" },
      { d: "2026-12-01", t: "09:00", title: "b2" },
    ]);
    expect(got.get("2026-12-01")?.map((i) => i.title)).toEqual(["a", "b1", "b2", "c"]);
    expect(got.get("2026-12-02")?.map((i) => i.title)).toEqual(["x"]);
    expect(got.get("2026-12-03")).toBeUndefined();
  });

  it("orders 9:00 before 10:00 and reads a time with seconds", () => {
    const got = group([
      { d: "2026-12-01", t: "10:00:00", title: "late" },
      { d: "2026-12-01", t: "09:30", title: "early" },
    ]);
    expect(got.get("2026-12-01")?.map((i) => i.title)).toEqual(["early", "late"]);
  });
});

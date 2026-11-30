// The Calendar's dates: which days each view shows for a day in it, how the toolbar moves, how the range is named, and
// a day's items in the order they are drawn. Days are ISO strings (`2026-11-30`); a week starts on the organization's
// week start, as firstDayOfWeek's does, and a work week is always Monday to Friday.
import { addDays as addDaysTo, addMonths, addWeeks, endOfMonth, format, startOfMonth } from "date-fns";
import { formatIsoDate, parseIsoDate } from "../dates/dates";
import { firstDayOfWeek } from "../dates/week";

/** The Calendar's views, in the order the catalog lists them. */
export const CALENDAR_VIEWS = ["day", "workWeek", "week", "month", "agenda"] as const;
export type CalendarViewName = (typeof CALENDAR_VIEWS)[number];

/** How Day, Work week and Week are drawn. */
export const CALENDAR_LAYOUTS = ["stacked", "timeGrid"] as const;
export type CalendarLayout = (typeof CALENDAR_LAYOUTS)[number];

/** The first and last day a view shows, both included. */
export type DayRange = { from: string; to: string };

/** A real day, at local midnight: callers pass days validDate (or the range functions) produced. */
const dateOf = (day: string): Date => parseIsoDate(day) as Date;

/** `day` moved by `n` days; calendar days, so a change of clocks never moves it a day off. */
export function addDays(day: string, n: number): string {
  return formatIsoDate(addDaysTo(dateOf(day), n));
}

/** The Monday of the Monday-to-Sunday week holding `day`. */
function mondayOf(day: string): string {
  const weekday = dateOf(day).getDay(); // 0 is Sunday
  return addDays(day, -((weekday + 6) % 7));
}

/** The days `view` shows when `date` is among them. */
export function rangeOf(view: CalendarViewName, date: string): DayRange {
  switch (view) {
    case "day":
      return { from: date, to: date };
    case "workWeek": {
      const monday = mondayOf(date);
      return { from: monday, to: addDays(monday, 4) };
    }
    case "week":
    case "agenda": {
      const first = firstDayOfWeek(date);
      return { from: first, to: addDays(first, 6) };
    }
    case "month": {
      const first = formatIsoDate(startOfMonth(dateOf(date)));
      const last = formatIsoDate(endOfMonth(dateOf(date)));
      return { from: firstDayOfWeek(first), to: addDays(firstDayOfWeek(last), 6) };
    }
  }
}

/** The day the toolbar's next (`1`) or previous (`-1`) goes to: a day, a week, or the 1st of the next month. */
export function step(view: CalendarViewName, date: string, by: -1 | 1): string {
  switch (view) {
    case "day":
      return addDays(date, by);
    case "month":
      return formatIsoDate(addMonths(startOfMonth(dateOf(date)), by));
    default:
      return formatIsoDate(addWeeks(dateOf(date), by));
  }
}

/** Every day from `from` to `to`, both included. */
export function daysOf(from: string, to: string): string[] {
  const days: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
  return days;
}

/** The toolbar's name for what `view` shows: `Nov 30 – Dec 6, 2026`, `December 2026`, `Monday, November 30, 2026`. */
export function rangeLabel(view: CalendarViewName, date: string): string {
  if (view === "month") return format(dateOf(date), "MMMM yyyy");
  if (view === "day") return format(dateOf(date), "EEEE, MMMM d, yyyy");
  const { from, to } = rangeOf(view, date);
  const first = dateOf(from);
  const last = dateOf(to);
  if (first.getFullYear() !== last.getFullYear()) {
    return `${format(first, "MMM d, yyyy")} – ${format(last, "MMM d, yyyy")}`;
  }
  if (first.getMonth() !== last.getMonth()) {
    return `${format(first, "MMM d")} – ${format(last, "MMM d, yyyy")}`;
  }
  return `${format(first, "MMM d")} – ${format(last, "d, yyyy")}`;
}

/** `value` when it is a real day (`2026-12-09`), else `today`: what a URL or an empty path holds is not trusted. */
export function validDate(value: unknown, today: string): string {
  return typeof value === "string" && parseIsoDate(value) !== undefined ? value : today;
}

/**
 * `items` by day, each day's in the order they are drawn: all-day ones (no time) first, then by time; items alike in
 * that keep their order.
 */
export function byDay<T>(
  items: readonly T[],
  day: (item: T) => string,
  time: (item: T) => string | null | undefined,
): Map<string, T[]> {
  const days = new Map<string, T[]>();
  for (const item of items) {
    const key = day(item);
    days.set(key, [...(days.get(key) ?? []), item]);
  }
  const at = (item: T) => (time(item) ?? "").slice(0, 5);
  for (const [key, list] of days)
    days.set(
      key,
      [...list].sort((a, b) => at(a).localeCompare(at(b))),
    );
  return days;
}

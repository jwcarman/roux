/**
 * How the app writes dates, times, moments and numbers: in the organization's locale, a moment in
 * its time zone, and nothing for a missing value. Each reads the organization's context, so none
 * takes a locale or a zone.
 */
import { organization } from "../organization/organization";
import { parseIsoDate, parseIsoTime } from "./dates";

/** An ISO 8601 moment with its zone (`Z` or an offset): only with a zone is the day it falls on knowable. */
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

/**
 * A date, from either ISO form: a day (`2026-03-01`) is written on that day whatever any zone
 * (`Mar 1, 2026`); a moment (`2026-11-21T03:00:00Z`) is written as the day it falls on where the
 * organization is (`Nov 20, 2026` in New York). `""` for `null`; text that is neither, including a
 * moment with no zone, as it is.
 */
export function formatDate(iso: string | null): string {
  if (iso === null) {
    return "";
  }
  const { locale, timeZone } = organization();
  const day = parseIsoDate(iso);
  if (day !== undefined) {
    // The day is read and written in the browser's own zone, so it never moves.
    return new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(day);
  }
  const match = INSTANT.exec(iso);
  // Only what the pattern matched is parsed, so the pattern alone decides what is a moment.
  const moment = match === null ? undefined : new Date(match[0]);
  return moment === undefined || Number.isNaN(moment.getTime())
    ? iso
    : new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone }).format(moment);
}

/** A time of day (`16:30`, or a server's `16:30:00`), as the organization writes a time of day. */
export function formatTime(iso: string): string {
  const { locale } = organization();
  const time = parseIsoTime(iso);
  return time === undefined ? iso : new Intl.DateTimeFormat(locale, { timeStyle: "short" }).format(time);
}

/**
 * An instant, with its date and time where the organization is (`Nov 20, 2026, 10:00 PM`); `""` for `null`; text that
 * is not a moment with its zone, as it is.
 */
export function formatDateTime(iso: string | null): string {
  if (iso === null) {
    return "";
  }
  const { locale, timeZone } = organization();
  const match = INSTANT.exec(iso);
  const moment = match === null ? undefined : new Date(match[0]);
  return moment === undefined || Number.isNaN(moment.getTime())
    ? iso
    : new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone }).format(moment);
}

/** A number in the organization's locale (`1,234.5`); `""` for `null`. */
export function formatNumber(value: number | null): string {
  if (value === null) {
    return "";
  }
  return new Intl.NumberFormat(organization().locale).format(value);
}

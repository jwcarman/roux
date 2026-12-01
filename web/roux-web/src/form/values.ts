import { decimalTextOf, digitsOf, numberMarks, type Money } from "../money/money";
import { organization } from "../organization/organization";
import { formatIsoTime, parseIsoTime } from "../dates/dates";

/**
 * A record's values as inputs hold them: strings (and NumberField's `number | undefined`). The
 * schema's parse turns them back into the request.
 */

/** A record's number as a number input's value. */
export function numberInputOf(value: number | null): number | undefined {
  return value ?? undefined;
}

/** A record's text as an input's value. */
export function inputOf(value: string | null): string {
  return value ?? "";
}

const pad = (n: number) => String(n).padStart(2, "0");

/** An ISO instant as a `datetime-local` input's value, in the browser's time zone. */
export function dateTimeInputOf(iso: string | null): string {
  if (iso === null) {
    return "";
  }
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * A record's time of day as a `time` input's value (`HH:mm`, without any seconds the server writes);
 * `null` as `""`. Text that is not a time is kept as it is, so the form's rule refuses it.
 */
export function timeInputOf(iso: string | null): string {
  if (iso === null) {
    return "";
  }
  const parsed = parseIsoTime(iso);
  return parsed === undefined ? iso : formatIsoTime(parsed);
}

/** A saved amount as a MoneyField's text (`15050` → `"150.50"`); nothing for `null`. */
export function moneyInputOf(money: Money | null): string {
  if (money === null) {
    return "";
  }
  // The locale's decimal mark, and no thousands separator: easy to edit, and money() reads it back.
  return decimalTextOf(money.minorUnits, digitsOf(money.currency)).replace(
    ".",
    numberMarks(organization().locale).decimal,
  );
}

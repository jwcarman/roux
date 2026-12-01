import { organization } from "../organization/organization";

/**
 * An amount of money: whole minor units of its currency (cents for USD), never a fraction. The
 * server's `Money`, as it travels: `{ minorUnits: 15000, currency: "USD" }`.
 */
export interface Money {
  minorUnits: number;
  currency: string;
}

/** The organization's currency (`ORG_CURRENCY`) and its digits, from the context. */
export function organizationCurrency(): { currency: string; fractionDigits: number } {
  const { currency, fractionDigits } = organization();
  if (currency === null) {
    throw new Error(
      "ORG_CURRENCY is not set: the organization has no currency (set it on the server, such as ORG_CURRENCY=USD)",
    );
  }
  // The context carries a currency with its digits, never one without the other.
  return { currency, fractionDigits: fractionDigits as number };
}

/**
 * How many minor-unit digits `currency` has: the server's (ISO 4217) for the organization's own
 * currency, the browser's for any other.
 */
export function digitsOf(currency: string): number {
  const context = organization();
  return context.currency === currency ? (context.fractionDigits as number) : intlDigitsOf(currency);
}

/** The browser's (CLDR's) digits for `currency`. */
function intlDigitsOf(currency: string): number {
  return new Intl.NumberFormat("en", { style: "currency", currency })
    .formatToParts(0)
    .filter((part) => part.type === "fraction")
    .reduce((count, part) => count + part.value.length, 0);
}

/** `minorUnits` as decimal text (`15050` → `"150.50"`), by string arithmetic: no floating point. */
export function decimalTextOf(minorUnits: number, fractionDigits: number): string {
  const sign = minorUnits < 0 ? "-" : "";
  const digits = String(Math.abs(minorUnits)).padStart(fractionDigits + 1, "0");
  if (fractionDigits === 0) {
    return sign + digits;
  }
  return `${sign}${digits.slice(0, -fractionDigits)}.${digits.slice(-fractionDigits)}`;
}

/** `money` in the organization's locale, with its currency's digits: `$150.00`, `¥150`, `1.234,56 €`. */
export function formatMoney(money: Money): string {
  const digits = digitsOf(money.currency);
  const text = decimalTextOf(money.minorUnits, digits);
  // A decimal string, not a number, so no amount passes through floating point on its way out.
  return new Intl.NumberFormat(organization().locale, {
    style: "currency",
    currency: money.currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(text as unknown as number);
}

/** `money` `n` times (a price for `n` periods). */
export function timesMoney(money: Money, n: number): Money {
  return { minorUnits: money.minorUnits * n, currency: money.currency };
}

/**
 * The currency's narrow symbol (`$`, `€`, `kr`) and the side of the amount the organization's locale writes it on:
 * `$1,234.50` (before) in en-US, `1.234,50 €` (after) in de-DE. A money field draws it there.
 */
export function currencyPlacement(currency: string): { symbol: string; side: "before" | "after" } {
  const parts = new Intl.NumberFormat(organization().locale, {
    style: "currency",
    currency,
    currencyDisplay: "narrowSymbol",
  }).formatToParts(1);
  const symbol = parts.find((part) => part.type === "currency") as Intl.NumberFormatPart;
  const amountAt = parts.findIndex((part) => part.type === "integer");
  const before = parts.slice(0, amountAt).some((part) => part.type === "currency");
  return { symbol: symbol.value, side: before ? "before" : "after" };
}

/**
 * The characters `locale` writes a number with: its decimal mark and thousands separator, spaces made plain and
 * apostrophes straight (as `typed` makes what a person types), so `1 234,50` typed with a plain space reads as
 * French writes it with a narrow no-break one.
 */
export function numberMarks(locale: string): { decimal: string; group: string } {
  const format = new Intl.NumberFormat(locale);
  // 1.5 is written "1.5" or "1,5"; 10000 "10,000", "10.000", "10 000" (10000 because some locales group only past four digits).
  return { decimal: typed(format.format(1.5).charAt(1)), group: typed(format.format(10000).charAt(2)) };
}

/** Text as a person types it: any space a plain one, any apostrophe a straight one. */
export function typed(text: string): string {
  return text.replaceAll(/\s/g, " ").replaceAll("’", "'");
}

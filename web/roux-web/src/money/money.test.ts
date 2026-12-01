// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { moneyInputOf } from "../form/values";
import { clearOrganization, setOrganization, testOrganization } from "../organization/organization";
import { currencyPlacement, formatMoney, timesMoney } from "./money";

describe("money", () => {
  it("formats minor units in the organization's locale", () => {
    expect(formatMoney({ minorUnits: 15000, currency: "USD" })).toBe("$150.00");
    expect(formatMoney({ minorUnits: 5, currency: "USD" })).toBe("$0.05");
    expect(formatMoney({ minorUnits: 0, currency: "USD" })).toBe("$0.00");
    expect(formatMoney({ minorUnits: -15050, currency: "USD" })).toBe("-$150.50");
    setOrganization(testOrganization({ locale: "de-DE", currency: "EUR" }));
    expect(formatMoney({ minorUnits: 123456789, currency: "EUR" })).toBe("1.234.567,89\u00a0€");
  });

  it("formats with the server's digits for the organization's currency", () => {
    // ISO 4217 gives HUF two digits; the browser's CLDR gives it none.
    setOrganization(testOrganization({ currency: "HUF", fractionDigits: 2 }));
    expect(formatMoney({ minorUnits: 150000, currency: "HUF" })).toMatch(/1,500\.00/);
    setOrganization(testOrganization({ currency: "JPY", fractionDigits: 0 }));
    expect(formatMoney({ minorUnits: 150, currency: "JPY" })).toBe("¥150");
  });

  it("formats another currency with its own digits", () => {
    expect(formatMoney({ minorUnits: 150, currency: "JPY" })).toBe("¥150");
    setOrganization(testOrganization({ currency: null, fractionDigits: null }));
    expect(formatMoney({ minorUnits: 15000, currency: "USD" })).toBe("$150.00");
  });

  it("needs a context", () => {
    clearOrganization();
    expect(() => formatMoney({ minorUnits: 1, currency: "USD" })).toThrow("No organization context");
  });

  it("multiplies whole minor units", () => {
    expect(timesMoney({ minorUnits: 15000, currency: "USD" }, 3)).toEqual({ minorUnits: 45000, currency: "USD" });
  });

  it("places the currency's symbol where the organization's locale writes it", () => {
    expect(currencyPlacement("USD")).toEqual({ symbol: "$", side: "before" });
    expect(currencyPlacement("JPY")).toEqual({ symbol: "¥", side: "before" });
    setOrganization(testOrganization({ locale: "de-DE", currency: "EUR" }));
    expect(currencyPlacement("EUR")).toEqual({ symbol: "€", side: "after" });
    setOrganization(testOrganization({ locale: "sv-SE", currency: "SEK" }));
    expect(currencyPlacement("SEK")).toEqual({ symbol: "kr", side: "after" });
    setOrganization(testOrganization({ locale: "de-CH", currency: "CHF" }));
    expect(currencyPlacement("CHF")).toEqual({ symbol: "CHF", side: "before" });
    // Hebrew writes a direction mark before the amount, and the symbol after it.
    setOrganization(testOrganization({ locale: "he-IL", currency: "ILS" }));
    expect(currencyPlacement("ILS")).toEqual({ symbol: "₪", side: "after" });
    // Saudi Arabic writes a direction mark after the symbol: the symbol is still after the amount.
    setOrganization(testOrganization({ locale: "ar-SA", currency: "SAR" }));
    expect(currencyPlacement("SAR")).toEqual({ symbol: "ر.س.", side: "after" });
  });

  it("writes zero without a sign", () => {
    expect(moneyInputOf({ minorUnits: 0, currency: "USD" })).toBe("0.00");
  });

  it("writes an amount to edit with the locale's decimal mark and no thousands separator", () => {
    expect(moneyInputOf({ minorUnits: 123450, currency: "USD" })).toBe("1234.50");
    setOrganization(testOrganization({ locale: "de-DE", currency: "EUR" }));
    expect(moneyInputOf({ minorUnits: 123450, currency: "EUR" })).toBe("1234,50");
  });
});

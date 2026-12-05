import { describe, expect, expectTypeOf, it, vi } from "vitest";
import { clearOrganization, setOrganization, testOrganization } from "../organization/organization";
import { z } from "zod";
import {
  after,
  boolean,
  date,
  email,
  fieldRules,
  id,
  integer,
  list,
  moment,
  money,
  number,
  oneOf,
  phone,
  text,
  time,
  url,
} from "./rules";

/** The messages a failed parse reports, in order. */
function messagesOf(result: { success: boolean; error?: z.ZodError }): string[] {
  return result.error?.issues.map((issue) => issue.message) ?? [];
}

describe("rules", () => {
  it("turns Zod's eval probe off when /form loads", () => {
    expect(z.config().jitless).toBe(true);
  });

  describe("text", () => {
    it("trims", () => {
      expect(text().safeParse("  Ann ")).toEqual({ success: true, data: "Ann" });
    });

    it("refuses blank", () => {
      expect(messagesOf(text().safeParse("   "))).toEqual(["Must not be blank"]);
    });

    it("is required, with no length limit", () => {
      expect(fieldRules.get(text())).toStrictEqual({ kind: "text", required: true });
    });

    it("limits the length of the trimmed value", () => {
      expect(messagesOf(text().max(3).safeParse("Anna"))).toEqual(["Must be between 1 and 3 characters"]);
      expect(text().max(3).safeParse(" Ann ")).toEqual({ success: true, data: "Ann" });
      expect(fieldRules.get(text().max(3))).toEqual({ kind: "text", required: true, maxLength: 3 });
    });

    it("reports only blank for a blank value, without running the schema's refinements", () => {
      const long = text().refine((value) => value.length > 3, { error: "Too short" });
      expect(messagesOf(long.safeParse(""))).toEqual(["Must not be blank"]);
      const matching = z
        .object({ password: text(), confirm: text() })
        .refine((v) => v.password === v.confirm, { path: ["confirm"], error: "Must match" });
      expect(messagesOf(matching.safeParse({ password: "", confirm: "secret" }))).toEqual(["Must not be blank"]);
    });

    it("reports only blank for a blank value with a limit", () => {
      expect(messagesOf(text().max(3).safeParse(""))).toEqual(["Must not be blank"]);
    });

    it("turns blank into null when optional", () => {
      expect(text().max(3).optional().parse("  ")).toBeNull();
      expect(text().optional().parse(" Ann ")).toBe("Ann");
      expect(messagesOf(text().optional().max(3).safeParse("Anna"))).toEqual(["Must be between 0 and 3 characters"]);
    });

    it("registers either order the same", () => {
      expect(fieldRules.get(text().max(100).optional())).toEqual({ kind: "text", required: false, maxLength: 100 });
      expect(fieldRules.get(text().optional().max(100))).toEqual({ kind: "text", required: false, maxLength: 100 });
      expect(fieldRules.get(text().optional())).toStrictEqual({ kind: "text", required: false });
    });

    it("keeps the last limit and stays optional", () => {
      expect(fieldRules.get(text().max(5).max(2))).toEqual({ kind: "text", required: true, maxLength: 2 });
      expect(fieldRules.get(text().optional().optional())).toEqual({ kind: "text", required: false });
    });

    it("types its input and output", () => {
      expectTypeOf<z.input<ReturnType<typeof text>>>().toEqualTypeOf<string>();
      expectTypeOf<z.output<ReturnType<typeof text>>>().toEqualTypeOf<string>();
      const optional = text().max(100).optional();
      expectTypeOf<z.input<typeof optional>>().toEqualTypeOf<string>();
      expectTypeOf(optional.parse).returns.toEqualTypeOf<string | null>();
      expectTypeOf(text().optional().max(100).parse).returns.toEqualTypeOf<string | null>();
    });

    it("sits in an object schema, registered as the shape's entry", () => {
      const schema = z.object({ name: text().max(100), nickname: text().optional() });
      expect(schema.parse({ name: " Ann ", nickname: " " })).toEqual({ name: "Ann", nickname: null });
      expect(fieldRules.get(schema.shape.name)).toEqual({ kind: "text", required: true, maxLength: 100 });
      expect(fieldRules.get(schema.shape.nickname)).toEqual({ kind: "text", required: false });
      expectTypeOf<z.output<typeof schema>>().toEqualTypeOf<{ name: string; nickname: string | null }>();
    });
  });

  describe("email", () => {
    it("accepts an address, trimmed", () => {
      expect(email().safeParse(" ann@example.com ")).toEqual({ success: true, data: "ann@example.com" });
    });

    it("refuses a malformed address", () => {
      expect(messagesOf(email().safeParse("ann@"))).toEqual(["Must be a valid email address"]);
    });

    it("reports only blank for a blank value", () => {
      expect(messagesOf(email().safeParse(" "))).toEqual(["Must not be blank"]);
    });

    it("lets an optional one be empty, but not malformed", () => {
      expect(email().optional().parse("")).toBeNull();
      expect(messagesOf(email().optional().safeParse("ann"))).toEqual(["Must be a valid email address"]);
      expect(messagesOf(email().max(5).optional().safeParse("ann@example.com"))).toEqual([
        "Must be between 0 and 5 characters",
      ]);
    });
  });

  describe("url", () => {
    it("accepts a web address", () => {
      expect(url().safeParse(" https://example.com/a ")).toEqual({ success: true, data: "https://example.com/a" });
      expect(url().safeParse("http://example.com").success).toBe(true);
    });

    it.each(["example", "ftp://example.com", "mailto:ann@example.com", "https://"])("refuses %s", (value) => {
      expect(messagesOf(url().safeParse(value))).toEqual(["Must be a valid web address"]);
    });

    it("lets an optional one be empty", () => {
      expect(url().optional().parse(" ")).toBeNull();
    });
  });

  describe("phone", () => {
    it.each(["(614) 555-1212", "+1 614.555.1212", "+44 20 7946 0958"])("accepts %s", (value) => {
      expect(phone().safeParse(value)).toEqual({ success: true, data: value });
    });

    it.each(["5551212", "614-555-CALL", "call me", "call 6145551212", "+44 (0)20 7946 0958"])("refuses %s", (value) => {
      expect(messagesOf(phone().safeParse(value))).toEqual(["Must have its area code, or + and its country code"]);
    });

    it("lets an optional one be empty", () => {
      expect(phone().optional().parse("")).toBeNull();
    });
  });

  describe("date", () => {
    it("accepts a date input's value", () => {
      expect(date().safeParse("2026-11-14")).toEqual({ success: true, data: "2026-11-14" });
    });

    it("takes a date in the future unless told not to", () => {
      expect(date().safeParse("2999-01-01")).toEqual({ success: true, data: "2999-01-01" });
      expect(date().optional().safeParse("2999-01-01")).toEqual({ success: true, data: "2999-01-01" });
    });

    it("refuses empty", () => {
      expect(messagesOf(date().safeParse(""))).toEqual(["Must not be empty"]);
      expect(fieldRules.get(date())).toEqual({ kind: "date", required: true });
    });

    it("reports only empty for an empty date, without running the schema's refinements", () => {
      const range = z
        .object({ from: date(), to: date() })
        .refine((v) => v.from <= v.to, { path: ["to"], error: "To before from" });
      expect(messagesOf(range.safeParse({ from: "2026-11-14", to: "" }))).toEqual(["Must not be empty"]);
    });

    it("refuses something that is not a date", () => {
      expect(messagesOf(date().safeParse("11/14/2026"))).toEqual(["Is not in the expected format"]);
    });

    it("turns empty into null when optional", () => {
      expect(date().optional().parse("")).toBeNull();
      expect(date().optional().parse("2026-11-14")).toBe("2026-11-14");
      expect(messagesOf(date().optional().safeParse("2026-13-01"))).toEqual(["Is not in the expected format"]);
      expect(fieldRules.get(date().optional())).toEqual({ kind: "date", required: false });
      expect(fieldRules.get(date().optional().optional())).toEqual({ kind: "date", required: false });
    });

    it("types its input and output", () => {
      expectTypeOf<z.input<ReturnType<typeof date>>>().toEqualTypeOf<string>();
      expectTypeOf<z.output<ReturnType<typeof date>>>().toEqualTypeOf<string>();
      const optional = date().optional();
      expectTypeOf<z.input<typeof optional>>().toEqualTypeOf<string>();
      expectTypeOf(optional.parse).returns.toEqualTypeOf<string | null>();
    });
  });

  describe("time", () => {
    it("accepts a time input's value, and the server's seconds", () => {
      expect(time().safeParse("18:30")).toEqual({ success: true, data: "18:30" });
      expect(time().safeParse("18:30:00")).toEqual({ success: true, data: "18:30:00" });
    });

    it("refuses empty, as required", () => {
      expect(messagesOf(time().safeParse(""))).toEqual(["Must not be empty"]);
      expect(fieldRules.get(time())).toStrictEqual({ kind: "time", required: true });
    });

    it("refuses what is not a time, reporting only that", () => {
      expect(messagesOf(time().safeParse("6pm"))).toEqual(["Is not in the expected format"]);
      expect(messagesOf(time().safeParse("24:00"))).toEqual(["Is not in the expected format"]);
    });

    it("lets an optional one be empty, which gives null, but not malformed", () => {
      expect(time().optional().parse("")).toBeNull();
      expect(time().optional().parse("09:00")).toBe("09:00");
      expect(messagesOf(time().optional().safeParse("late"))).toEqual(["Is not in the expected format"]);
      expect(fieldRules.get(time().optional())).toStrictEqual({ kind: "time", required: false });
      expect(fieldRules.get(time().optional().optional())).toStrictEqual({ kind: "time", required: false });
    });

    it("types its input and output", () => {
      expectTypeOf<z.input<ReturnType<typeof time>>>().toEqualTypeOf<string>();
      expectTypeOf(time().optional().parse).returns.toEqualTypeOf<string | null>();
      expectTypeOf(time().parse).returns.toEqualTypeOf<string>();
    });
  });

  describe("date().notInFuture()", () => {
    const on = (today: string) => setOrganization(testOrganization({ today }));

    it("accepts the organization's today and every earlier day", () => {
      on("2026-01-05");
      for (const value of ["2026-01-05", "2026-01-04", "2025-12-31", "1990-02-03"]) {
        expect(date().notInFuture().safeParse(value)).toEqual({ success: true, data: value });
      }
    });

    it("refuses tomorrow and later, as the server's words say", () => {
      on("2026-01-05");
      for (const value of ["2026-01-06", "2026-02-01", "2027-01-01"]) {
        expect(messagesOf(date().notInFuture().safeParse(value))).toEqual(["Must not be in the future"]);
      }
    });

    it("reads today when it parses, not when the rule was built", () => {
      on("2026-01-05");
      const rule = date().notInFuture();
      on("2026-01-06");
      expect(rule.safeParse("2026-01-06").success).toBe(true);
    });

    it("ignores the device's own date", () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2030, 0, 1));
      on("2026-03-07");
      expect(date().notInFuture().safeParse("2026-03-07").success).toBe(true);
      expect(date().notInFuture().safeParse("2026-03-08").success).toBe(false);
      vi.useRealTimers();
    });

    it("reports a value that is not a date only as that, and empty only as empty", () => {
      expect(messagesOf(date().notInFuture().safeParse("2026-13-01"))).toEqual(["Is not in the expected format"]);
      expect(messagesOf(date().notInFuture().safeParse(""))).toEqual(["Must not be empty"]);
    });

    it("lets an optional one be empty, in either order", () => {
      expect(date().notInFuture().optional().parse("")).toBeNull();
      expect(date().optional().notInFuture().parse("")).toBeNull();
      expect(date().optional().notInFuture().parse("2000-01-01")).toBe("2000-01-01");
      expect(messagesOf(date().optional().notInFuture().safeParse("2999-01-01"))).toEqual([
        "Must not be in the future",
      ]);
      expect(messagesOf(date().notInFuture().optional().safeParse("2999-01-01"))).toEqual([
        "Must not be in the future",
      ]);
    });

    it("keeps the field's rule", () => {
      expect(fieldRules.get(date().notInFuture())).toEqual({ kind: "date", required: true });
      expect(fieldRules.get(date().notInFuture().optional())).toEqual({ kind: "date", required: false });
      expect(fieldRules.get(date().notInFuture().notInFuture())).toEqual({ kind: "date", required: true });
    });

    it("keeps its types", () => {
      const required = date().notInFuture();
      expectTypeOf(required.parse).returns.toEqualTypeOf<string>();
      const optional = date().notInFuture().optional();
      expectTypeOf(optional.parse).returns.toEqualTypeOf<string | null>();
      expectTypeOf(date().optional().notInFuture().parse).returns.toEqualTypeOf<string | null>();
    });
  });

  describe("number", () => {
    it("accepts a number", () => {
      expect(number().safeParse(1.5)).toEqual({ success: true, data: 1.5 });
    });

    it("refuses unset", () => {
      expect(messagesOf(number().safeParse(undefined))).toEqual(["Must not be empty"]);
      expect(messagesOf(number().safeParse(Number.NaN))).toEqual(["Must not be empty"]);
      expect(fieldRules.get(number())).toEqual({ kind: "number", required: true });
    });

    it("keeps to its bounds", () => {
      expect(messagesOf(number().min(5).safeParse(4))).toEqual(["Must be at least 5"]);
      expect(messagesOf(number().max(5).safeParse(6))).toEqual(["Must be at most 5"]);
      expect(number().min(5).max(5).safeParse(5)).toEqual({ success: true, data: 5 });
      expect(messagesOf(number().max(5).min(1).safeParse(undefined))).toEqual(["Must not be empty"]);
    });

    it("turns unset into null when optional", () => {
      expect(number().optional().parse(undefined)).toBeNull();
      expect(number().min(1).optional().parse(2)).toBe(2);
      expect(messagesOf(number().optional().min(1).safeParse(0))).toEqual(["Must be at least 1"]);
      expect(messagesOf(number().optional().max(5).safeParse(6))).toEqual(["Must be at most 5"]);
      expect(fieldRules.get(number().min(1).optional())).toEqual({ kind: "number", required: false });
      expect(fieldRules.get(number().optional().optional())).toEqual({ kind: "number", required: false });
    });

    it("types its input and output", () => {
      expectTypeOf<z.input<ReturnType<typeof number>>>().toEqualTypeOf<number | undefined>();
      expectTypeOf<z.output<ReturnType<typeof number>>>().toEqualTypeOf<number>();
      const optional = number().min(1).optional();
      expectTypeOf<z.input<typeof optional>>().toEqualTypeOf<number | undefined>();
      expectTypeOf(optional.parse).returns.toEqualTypeOf<number | null>();
    });
  });

  describe("integer", () => {
    it("refuses a fraction", () => {
      expect(messagesOf(integer().min(1).safeParse(1.5))).toEqual(["Must be a whole number"]);
      expect(messagesOf(integer().optional().safeParse(0.5))).toEqual(["Must be a whole number"]);
    });

    it("accepts a whole number", () => {
      expect(integer().max(3).safeParse(3)).toEqual({ success: true, data: 3 });
      expect(messagesOf(integer().safeParse(undefined))).toEqual(["Must not be empty"]);
    });
  });

  describe("oneOf", () => {
    const statuses = ["LEAD", "ACTIVE"] as const;

    it("accepts one of the values", () => {
      expect(oneOf(statuses).safeParse("ACTIVE")).toEqual({ success: true, data: "ACTIVE" });
    });

    it.each(["", "GONE", undefined])("refuses %s", (value) => {
      expect(messagesOf(oneOf(statuses).safeParse(value))).toEqual(["Must not be empty"]);
    });

    it("is required", () => {
      expect(fieldRules.get(oneOf(statuses))).toEqual({ kind: "choice", required: true });
    });

    it("takes the placeholder in, then refuses it as no value chosen, naming the values", () => {
      expect(oneOf(statuses).safeParse("").error?.issues).toMatchObject([
        { code: "invalid_value", values: ["LEAD", "ACTIVE"], message: "Must not be empty" },
      ]);
    });

    it("takes a select's placeholder as input", () => {
      expectTypeOf<z.input<ReturnType<typeof oneOf<typeof statuses>>>>().toEqualTypeOf<"LEAD" | "ACTIVE" | "">();
      expectTypeOf<z.output<ReturnType<typeof oneOf<typeof statuses>>>>().toEqualTypeOf<"LEAD" | "ACTIVE">();
    });
  });

  describe("oneOf(...).optional()", () => {
    const statuses = ["LEAD", "ACTIVE"] as const;

    it("takes the placeholder as no choice, which is null", () => {
      expect(oneOf(statuses).optional().parse("")).toBeNull();
      expect(oneOf(statuses).optional().optional().parse("")).toBeNull();
      expect(oneOf(statuses).optional().parse("LEAD")).toBe("LEAD");
    });

    it("still refuses a value that is not one of them", () => {
      expect(messagesOf(oneOf(statuses).optional().safeParse("GONE"))).toEqual(["Must not be empty"]);
    });

    it("is not required", () => {
      expect(fieldRules.get(oneOf(statuses).optional())).toStrictEqual({ kind: "choice", required: false });
      expect(fieldRules.get(oneOf(statuses).optional().optional())).toStrictEqual({ kind: "choice", required: false });
      expect(fieldRules.get(z.object({ status: oneOf(statuses).optional() }).shape.status)).toStrictEqual({
        kind: "choice",
        required: false,
      });
    });

    it("types the placeholder as input and null as output", () => {
      const optional = oneOf(statuses).optional();
      expectTypeOf<z.input<typeof optional>>().toEqualTypeOf<"LEAD" | "ACTIVE" | "">();
      expectTypeOf(optional.parse).returns.toEqualTypeOf<"LEAD" | "ACTIVE" | null>();
    });
  });

  describe("id().optional()", () => {
    it("takes the placeholder as no choice, which is null", () => {
      expect(id().optional().parse("")).toBeNull();
      expect(id().optional().optional().parse("")).toBeNull();
      expect(id().optional().parse("0b9f6c0e-4d3a-4f6e-9a57-1c2d3e4f5a6b")).toBe(
        "0b9f6c0e-4d3a-4f6e-9a57-1c2d3e4f5a6b",
      );
    });

    it("is not required, and types its output as string or null", () => {
      const schema = z.object({ instructorId: id().optional() });
      expect(fieldRules.get(schema.shape.instructorId)).toStrictEqual({ kind: "choice", required: false });
      expect(fieldRules.get(id().optional().optional())).toStrictEqual({ kind: "choice", required: false });
      expectTypeOf<z.input<typeof schema>>().toEqualTypeOf<{ instructorId: string }>();
      expectTypeOf<z.output<typeof schema>>().toEqualTypeOf<{ instructorId: string | null }>();
    });
  });

  describe("id", () => {
    it("accepts a chosen id", () => {
      expect(id().safeParse("0b9f6c0e-4d3a-4f6e-9a57-1c2d3e4f5a6b")).toEqual({
        success: true,
        data: "0b9f6c0e-4d3a-4f6e-9a57-1c2d3e4f5a6b",
      });
    });

    it.each(["", undefined])("refuses %s as no choice made", (value) => {
      expect(messagesOf(id().safeParse(value))).toEqual(["Must not be empty"]);
    });

    it("is required, and registered as the shape's entry", () => {
      const schema = z.object({ rankId: id() });
      expect(fieldRules.get(schema.shape.rankId)).toStrictEqual({ kind: "choice", required: true });
    });

    it("takes a select's placeholder as input", () => {
      expectTypeOf<z.input<ReturnType<typeof id>>>().toEqualTypeOf<string>();
      expectTypeOf<z.output<ReturnType<typeof id>>>().toEqualTypeOf<string>();
    });
  });

  describe("after", () => {
    const shifts = after(z.object({ startsAt: time(), endsAt: time() }), { field: "endsAt", other: "startsAt" });

    function issuesOf(result: { success: boolean; error?: z.ZodError }) {
      return result.error?.issues.map((issue) => ({ path: issue.path, message: issue.message })) ?? [];
    }

    it("accepts a later time, comparing times and not text", () => {
      expect(shifts.safeParse({ startsAt: "09:00", endsAt: "10:00" }).success).toBe(true);
      expect(shifts.safeParse({ startsAt: "09:00:00", endsAt: "09:00:30" }).success).toBe(true);
    });

    it("puts the message, in words, under the later field", () => {
      expect(issuesOf(shifts.safeParse({ startsAt: "10:00", endsAt: "09:00" }))).toEqual([
        { path: ["endsAt"], message: "Must be after starts at" },
      ]);
    });

    it("says an equal one is not after", () => {
      expect(shifts.safeParse({ startsAt: "09:00", endsAt: "09:00:00" }).success).toBe(false);
    });

    it("leaves an empty or invalid field to its own rule", () => {
      expect(messagesOf(shifts.safeParse({ startsAt: "", endsAt: "09:00" }))).toEqual(["Must not be empty"]);
      expect(messagesOf(shifts.safeParse({ startsAt: "10:00", endsAt: "late" }))).toEqual([
        "Is not in the expected format",
      ]);
      const optional = after(z.object({ from: date().optional(), to: date().optional() }), {
        field: "to",
        other: "from",
      });
      expect(optional.safeParse({ from: "", to: "2026-01-01" }).success).toBe(true);
      expect(optional.safeParse({ from: "2026-01-01", to: "" }).success).toBe(true);
    });

    it("compares dates, date-times and numbers, and takes a label", () => {
      const stay = after(z.object({ start: date(), end: date() }), {
        field: "end",
        other: "start",
        otherLabel: "the first day",
      });
      expect(messagesOf(stay.safeParse({ start: "2026-03-02", end: "2026-03-01" }))).toEqual([
        "Must be after the first day",
      ]);
      expect(stay.safeParse({ start: "2026-03-01", end: "2026-03-02" }).success).toBe(true);
      const range = after(z.object({ min: number(), max: number() }), { field: "max", other: "min" });
      expect(messagesOf(range.safeParse({ min: 2, max: 1 }))).toEqual(["Must be after min"]);
      expect(range.safeParse({ min: 1, max: 2 }).success).toBe(true);
      const at = after(z.object({ from: z.string(), to: z.string() }), { field: "to", other: "from" });
      expect(at.safeParse({ from: "2026-03-01T10:00", to: "2026-03-01T09:00" }).success).toBe(false);
      expect(at.safeParse({ from: "2026-03-01T10:00", to: "2026-03-01T10:01" }).success).toBe(true);
    });

    it("words a camelCase name, and a name with digits", () => {
      const schema = after(z.object({ line2Start: number(), lineEnd: number() }), {
        field: "lineEnd",
        other: "line2Start",
      });
      expect(messagesOf(schema.safeParse({ line2Start: 5, lineEnd: 1 }))).toEqual(["Must be after line2 start"]);
    });

    it("keeps the fields' rules, and takes only the schema's own fields", () => {
      expect(fieldRules.get(shifts.shape.endsAt)).toEqual({ kind: "time", required: true });
      // @ts-expect-error `finish` is not a field of the schema
      after(z.object({ startsAt: time() }), { field: "finish", other: "startsAt" });
    });
  });
});

describe("money()", () => {
  const moneyIn = (currency: string, fractionDigits: number) => {
    setOrganization(testOrganization({ currency, fractionDigits }));
    return money();
  };

  it("reads the organization's currency when it parses, not when it was built", () => {
    clearOrganization();
    const rule = money();
    setOrganization(testOrganization({ currency: "EUR" }));
    expect(rule.safeParse("150").data).toEqual({ minorUnits: 15000, currency: "EUR" });
  });

  it("is an error in an organization without a currency", () => {
    setOrganization(testOrganization({ currency: null, fractionDigits: null }));
    expect(() => money().safeParse("150")).toThrow(
      "ORG_CURRENCY is not set: the organization has no currency (set it on the server, such as ORG_CURRENCY=USD)",
    );
  });

  it("counts decimal places by the currency's digits", () => {
    const one = moneyIn("USD", 1).safeParse("1.55");
    const three = moneyIn("KWD", 3).safeParse("1.5555");
    expect(one.error?.issues[0]?.message).toBe("Must have at most 1 decimal place");
    expect(three.error?.issues[0]?.message).toBe("Must have at most 3 decimal places");
    expect(moneyIn("KWD", 3).safeParse("1.5")).toEqual({
      success: true,
      data: { minorUnits: 1500, currency: "KWD" },
    });
  });

  it("reads a symbol followed by a space", () => {
    expect(money().safeParse("$ 150").data).toEqual({ minorUnits: 15000, currency: "USD" });
  });

  it("takes only its own currency's symbol", () => {
    expect(moneyIn("EUR", 2).safeParse("€150").data).toEqual({
      minorUnits: 15000,
      currency: "EUR",
    });
    expect(moneyIn("EUR", 2).safeParse("$150").error?.issues[0]?.message).toBe("Must be an amount");
  });

  it("reads the organization's decimal mark and thousands separator", () => {
    const amountIn = (locale: string, currency: string, text: string) => {
      setOrganization(testOrganization({ locale, currency }));
      const parsed = money().safeParse(text);
      return parsed.success ? parsed.data?.minorUnits : parsed.error.issues[0]?.message;
    };
    expect(amountIn("en-US", "USD", "1,234.50")).toBe(123450);
    expect(amountIn("de-DE", "EUR", "1.234,50")).toBe(123450);
    expect(amountIn("de-DE", "EUR", "450,5")).toBe(45050);
    expect(amountIn("de-DE", "EUR", "1.234,50 €")).toBe(123450);
    // Typed with a plain space, or the narrow no-break space French writes.
    expect(amountIn("fr-FR", "EUR", "1 234,50")).toBe(123450);
    expect(amountIn("fr-FR", "EUR", "1\u202f234,50\u00a0€")).toBe(123450);
    expect(amountIn("de-CH", "CHF", "1'234.50")).toBe(123450);
    expect(amountIn("de-CH", "CHF", "1’234.50")).toBe(123450);
    expect(amountIn("de-CH", "CHF", "CHF 1'234.50")).toBe(123450);
    expect(amountIn("en-IN", "INR", "12,34,567.50")).toBe(123456750);
  });

  it("refuses a separator where the locale writes none, so 450.50 in German is not 45,050", () => {
    const messageIn = (locale: string, currency: string, text: string) => {
      setOrganization(testOrganization({ locale, currency }));
      return money().safeParse(text).error?.issues[0]?.message;
    };
    expect(messageIn("de-DE", "EUR", "450.50")).toBe("Must be an amount");
    expect(messageIn("de-DE", "EUR", "1,234,50")).toBe("Must be an amount");
    expect(messageIn("en-US", "USD", "450,50")).toBe("Must be an amount");
    expect(messageIn("en-US", "USD", "1,2345.00")).toBe("Must be an amount");
    expect(messageIn("en-US", "USD", "12,34,567")).toBe("Must be an amount");
    expect(messageIn("en-US", "USD", ",450")).toBe("Must be an amount");
    expect(messageIn("en-US", "USD", "1.2.3")).toBe("Must be an amount");
    expect(messageIn("en-US", "USD", ".")).toBe("Must be an amount");
    expect(messageIn("en-US", "USD", ",")).toBe("Must be an amount");
    expect(messageIn("en-US", "USD", "1.5x")).toBe("Must be an amount");
    expect(messageIn("en-US", "USD", "x1.5")).toBe("Must be an amount");
    expect(messageIn("en-US", "USD", "1,2x")).toBe("Must be an amount");
    expect(messageIn("en-US", "USD", "1x.5")).toBe("Must be an amount");
    expect(messageIn("en-US", "USD", "150$")).toBeUndefined();
    // A space or an apostrophe is a separator only where the locale writes one.
    expect(messageIn("en-US", "USD", "1 234")).toBe("Must be an amount");
    expect(messageIn("en-US", "USD", "1’234")).toBe("Must be an amount");
    expect(messageIn("es-ES", "EUR", "1234,5")).toBeUndefined();
    expect(messageIn("es-ES", "EUR", "12.345,5")).toBeUndefined();
  });

  it("refuses an amount too large to count exactly", () => {
    expect(money().safeParse("90071992547409.91").data).toEqual({
      minorUnits: Number.MAX_SAFE_INTEGER,
      currency: "USD",
    });
    expect(money().safeParse("99999999999999999").error?.issues[0]?.message).toBe("Must be an amount");
  });

  it("treats blank as empty", () => {
    expect(money().safeParse("   ").error?.issues[0]?.message).toBe("Must not be empty");
    expect(money().optional().safeParse("   ")).toEqual({ success: true, data: null });
    expect(money().optional().safeParse("")).toEqual({ success: true, data: null });
  });

  it("keeps an optional amount's checks", () => {
    expect(money().optional().positive().safeParse("0").error?.issues[0]?.message).toBe("Must be more than 0");
    expect(money().optional().safeParse("2.5").data).toEqual({ minorUnits: 250, currency: "USD" });
  });

  it("marks the field required unless optional", () => {
    expect(fieldRules.get(money())).toEqual({ kind: "money", required: true });
    expect(fieldRules.get(money().optional())).toEqual({ kind: "money", required: false });
  });

  it("reports each refusal as a custom issue on the field", () => {
    for (const [rule, text] of [
      [money(), ""],
      [money(), "abc"],
      [money().positive(), "0"],
    ] as const) {
      expect(rule.safeParse(text).error?.issues[0]?.code).toBe("custom");
    }
  });
});

describe("text().min", () => {
  it("names both limits", () => {
    expect(messagesOf(text().min(3).max(5).safeParse("ab"))).toEqual(["Must be between 3 and 5 characters"]);
    expect(text().min(3).max(5).safeParse(" abc ")).toEqual({ success: true, data: "abc" });
    expect(messagesOf(text().max(5).min(3).optional().safeParse("ab"))).toEqual(["Must be between 3 and 5 characters"]);
    expect(messagesOf(text().optional().max(5).min(3).safeParse("ab"))).toEqual(["Must be between 3 and 5 characters"]);
    expect(text().optional().max(5).min(3).safeParse("")).toEqual({ success: true, data: null });
  });

  it("counts characters, not UTF-16 units", () => {
    expect(text().max(2).safeParse("😀😀").success).toBe(true);
    expect(messagesOf(text().max(2).safeParse("😀😀😀"))).toEqual(["Must be between 1 and 2 characters"]);
  });
});

describe("list", () => {
  it("takes items of its rule", () => {
    expect(list(id()).safeParse(["a", "b"])).toEqual({ success: true, data: ["a", "b"] });
    expect(list(id()).safeParse([])).toEqual({ success: true, data: [] });
  });

  it("has a min and a max", () => {
    expect(messagesOf(list(id()).min(1).safeParse([]))).toEqual(["Must not be empty"]);
    expect(messagesOf(list(id()).min(2).safeParse(["a"]))).toEqual(["Must be at least 2"]);
    expect(messagesOf(list(id()).max(1).safeParse(["a", "b"]))).toEqual(["Must be at most 1"]);
    expect(list(id()).min(1).max(2).safeParse(["a", "b"]).success).toBe(true);
    expect(list(id()).min(2).safeParse(["a", "b"]).success).toBe(true);
    expect(list(id()).max(2).safeParse(["a", "b"]).success).toBe(true);
    expect(messagesOf(list(id()).max(2).min(1).safeParse([]))).toEqual(["Must not be empty"]);
  });

  it("is required once it has a min", () => {
    expect(fieldRules.get(list(id()).min(1))).toEqual({ kind: "list", required: true });
    expect(fieldRules.get(list(id()))).toEqual({ kind: "list", required: false });
    expect(fieldRules.get(list(id()).max(3))).toEqual({ kind: "list", required: false, maxItems: 3 });
    expect(fieldRules.get(list(id()).max(50))).toStrictEqual({ kind: "list", required: false, maxItems: 50 });
    expect(fieldRules.get(list(id()).min(1))).toStrictEqual({ kind: "list", required: true });
  });

  it("refuses something that is not a list", () => {
    expect(messagesOf(list(id()).safeParse("a"))).toEqual(["Invalid value"]);
  });
});

describe("boolean", () => {
  it("is required, and may be optional", () => {
    expect(boolean().safeParse(true)).toEqual({ success: true, data: true });
    expect(messagesOf(boolean().safeParse(undefined))).toEqual(["Must not be empty"]);
    expect(boolean().optional().safeParse(undefined)).toEqual({ success: true, data: null });
    expect(boolean().optional().safeParse(false)).toEqual({ success: true, data: false });
    expect(messagesOf(boolean().safeParse("yes"))).toEqual(["Invalid value"]);
    expect(messagesOf(boolean().optional().safeParse("yes"))).toEqual(["Invalid value"]);
    expect(boolean().optional().optional().safeParse(undefined)).toEqual({ success: true, data: null });
    expect(fieldRules.get(boolean())).toEqual({ kind: "boolean", required: true });
    expect(fieldRules.get(boolean().optional())).toEqual({ kind: "boolean", required: false });
  });
});

describe("moment", () => {
  it("is an ISO 8601 date-time with its offset", () => {
    expect(moment().safeParse("2026-11-30T09:00:00Z")).toEqual({ success: true, data: "2026-11-30T09:00:00Z" });
    expect(moment().safeParse("2026-11-30T09:00:00-05:00").success).toBe(true);
    expect(messagesOf(moment().safeParse("tomorrow"))).toEqual(["Invalid value"]);
    expect(messagesOf(moment().safeParse(""))).toEqual(["Must not be empty"]);
    expect(moment().optional().safeParse("")).toEqual({ success: true, data: null });
    expect(fieldRules.get(moment())).toEqual({ kind: "moment", required: true });
    expect(fieldRules.get(moment().optional())).toEqual({ kind: "moment", required: false });
    expect(moment().optional().optional().safeParse("")).toEqual({ success: true, data: null });
    expect(fieldRules.get(moment().optional().optional())).toEqual({ kind: "moment", required: false });
    expect(messagesOf(moment().safeParse(undefined))).toEqual(["Must not be empty"]);
    expect(messagesOf(moment().optional().safeParse("noon"))).toEqual(["Invalid value"]);
  });
});

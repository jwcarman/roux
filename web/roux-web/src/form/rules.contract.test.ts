import { describe, expect, it } from "vitest";
import { setOrganization, testOrganization } from "../organization/organization";
import { validationMessage } from "../testing/validationMessages";
import { contract } from "../testing/contracts";
import { z } from "zod";
import {
  boolean,
  moment,
  after,
  date,
  email,
  id,
  integer,
  list,
  money,
  number,
  oneOf,
  PHONE_PATTERN,
  phone,
  text,
  time,
  url,
} from "./rules";

/** The single message a failed parse reports. */
function messageOf(result: { success: boolean; error?: z.ZodError }): string | undefined {
  expect(result.error?.issues).toHaveLength(1);
  return result.error?.issues[0]?.message;
}

// The browser's words for a mistake are the server's (contracts/messages.json).
describe("rules say what the server says", () => {
  it.each([
    ["blank text", () => text().safeParse(" "), "NotBlank", {}],
    ["text over its limit", () => text().max(100).safeParse("x".repeat(101)), "Size", { min: 1, max: 100 }],
    ["a malformed email", () => email().safeParse("ann@"), "Email", {}],
    ["an unset choice", () => oneOf(["LEAD"] as const).safeParse(""), "NotNull", {}],
    ["an unset id", () => id().safeParse(""), "NotNull", {}],
    ["an unset number", () => number().safeParse(undefined), "NotNull", {}],
    ["an unset date", () => date().safeParse(""), "NotNull", {}],
    ["a number under its minimum", () => number().min(5).safeParse(4), "Min", { value: 5 }],
    ["a number over its maximum", () => number().max(5).safeParse(6), "Max", { value: 5 }],
    ["a malformed phone number", () => phone().safeParse("call me"), "Phone", {}],
    ["a date in the future", () => date().notInFuture().safeParse("2999-01-01"), "NotInFuture", {}],
    ["an unset time", () => time().safeParse(""), "NotNull", {}],
    [
      "a time not after another",
      () =>
        after(z.object({ startsAt: time(), endsAt: time() }), { field: "endsAt", other: "startsAt" }).safeParse({
          startsAt: "10:00",
          endsAt: "09:00",
        }),
      "After",
      { other: "starts at" },
    ],
    ["a malformed web address", () => url().safeParse("example"), "URL", {}],
  ] as const)("%s", (_, parse, constraint, args) => {
    expect(messageOf(parse())).toBe(validationMessage(constraint, args));
  });

  it("refuses a constraint the server has no message for", () => {
    expect(() => validationMessage("Unknown")).toThrow("Unknown is not in contracts/messages.json");
  });

  it("leaves a placeholder it has no value for", () => {
    expect(validationMessage("Size", { max: 3 })).toBe("Must be between {min} and 3 characters");
  });
});

// phone() here is the rule contracts/phone.json holds, for a server check to match.
describe("phone() is contracts/phone.json's rule", () => {
  const fixture = contract<{ pattern: string; message: string; valid: string[]; invalid: string[] }>("phone.json");

  it("has the server's pattern", () => {
    expect(PHONE_PATTERN).toBe(fixture.pattern);
  });

  it.each(fixture.valid)("the pattern accepts %j", (value) => {
    expect(new RegExp(fixture.pattern).test(value)).toBe(true);
    expect(phone().safeParse(value)).toEqual({ success: true, data: value });
  });

  it.each(fixture.invalid)("the pattern refuses %j", (value) => {
    expect(new RegExp(fixture.pattern).test(value)).toBe(false);
  });

  // The rule trims before it checks, so only a value that has nothing to trim shows the pattern's own answer.
  it.each(fixture.invalid.filter((value) => value === value.trim()))("phone() refuses %j", (value) => {
    expect(messageOf(phone().safeParse(value))).toBe(fixture.message);
  });
});

// email() here is the rule contracts/email.json holds, for the server's problem.Email to match.
describe("email() is contracts/email.json's rule", () => {
  const fixture = contract<{ pattern: string; message: string; valid: string[]; invalid: string[] }>("email.json");

  it("has the server's pattern", () => {
    expect(z.regexes.email.source).toBe(fixture.pattern);
  });

  it.each(fixture.valid)("email() accepts %j", (value) => {
    expect(email().safeParse(value)).toEqual({ success: true, data: value });
  });

  // The rule trims before it checks, so only a value that has nothing to trim shows the pattern's own answer.
  it.each(fixture.invalid.filter((value) => value === value.trim()))("email() refuses %j", (value) => {
    expect(messageOf(email().safeParse(value))).toBe(fixture.message);
  });
});

// A malformed time in a body is a field error with the browser's words (contracts/time.json).
describe("time() reads a time as contracts/time.json says", () => {
  const fixture = contract<{ message: string; valid: string[]; invalid: string[] }>("time.json");

  it.each(fixture.valid)("accepts %j", (value) => {
    expect(time().safeParse(value)).toEqual({ success: true, data: value });
  });

  it.each(fixture.invalid)("refuses %j with the server's message", (value) => {
    expect(messageOf(time().safeParse(value))).toBe(fixture.message);
  });
});

// after() here is the rule contracts/after.json holds, for a server check to match.
describe("after() is contracts/after.json's rule", () => {
  interface Case {
    field: string;
    other: string;
    otherLabel?: string;
    message: string;
    valid: [string, string][];
    invalid: [string, string][];
  }
  const fixture = contract<{ time: Case; date: Case }>("after.json");

  function schemaOf(example: Case, rule: typeof time | typeof date) {
    return after(z.object({ [example.other]: rule(), [example.field]: rule() }), {
      field: example.field,
      other: example.other,
      otherLabel: example.otherLabel,
    });
  }

  it.each([
    ["times", fixture.time, time],
    ["dates", fixture.date, date],
  ] as const)("%s: the server's examples, and its message", (_, example, rule) => {
    const schema = schemaOf(example, rule);
    for (const [start, end] of example.valid) {
      expect(schema.safeParse({ [example.other]: start, [example.field]: end }).success).toBe(true);
    }
    for (const [start, end] of example.invalid) {
      const result = schema.safeParse({ [example.other]: start, [example.field]: end });
      expect(result.error?.issues).toHaveLength(1);
      expect(result.error?.issues[0]?.path).toEqual([example.field]);
      expect(result.error?.issues[0]?.message).toBe(example.message);
    }
  });
});

// money() here and the money package on the server are one rule (contracts/money.json; the Go
// side is money_test.go). The server never parses typed text: "parse" is the browser's
// alone, and "rules" checks the messages both sides give for the same amount.
describe("money() is the server's money", () => {
  interface ParseCase {
    currency: string;
    input: string;
    minorUnits?: number;
    message?: string;
  }
  interface RuleCase {
    money: { minorUnits: number; currency: string };
    positive: boolean;
    message: string | null;
  }
  const fixture = contract<{ parse: ParseCase[]; rules: RuleCase[] }>("money.json");
  const moneyIn = (currency: string) => {
    setOrganization(testOrganization({ currency, fractionDigits: currency === "JPY" ? 0 : 2 }));
    return money();
  };

  it.each(fixture.parse.filter((c) => c.minorUnits !== undefined))("money() reads $input ($currency)", (c) => {
    expect(moneyIn(c.currency).safeParse(c.input)).toEqual({
      success: true,
      data: { minorUnits: c.minorUnits, currency: c.currency },
    });
  });

  it.each(fixture.parse.filter((c) => c.message !== undefined))("money() refuses $input ($currency)", (c) => {
    expect(messageOf(moneyIn(c.currency).safeParse(c.input))).toBe(c.message);
  });

  // The browser's amounts are always in the app's currency, so the other-currency case is the server's.
  it.each(fixture.rules.filter((c) => c.money.currency === "USD"))("gives the server's answer for %j", (c) => {
    const text = (c.money.minorUnits / 100).toFixed(2);
    const rule = c.positive ? money().positive() : money();
    const result = rule.safeParse(text);
    expect(result.success ? null : messageOf(result)).toBe(c.message);
  });
});

// The contract's limits (contracts/limits.json): the generated Go checks the same cases (problem/limits_test.go).
describe("rules match the limits fixture", () => {
  type LimitCase = {
    name: string;
    kind: "text" | "integer" | "number" | "list";
    optional: boolean;
    min?: number;
    max?: number;
    value: unknown;
    message: string | null;
  };
  const { cases } = contract<{ cases: LimitCase[] }>("limits.json");

  function ruleFor(c: LimitCase): { safeParse: (value: unknown) => z.ZodSafeParseResult<unknown> } {
    if (c.kind === "text") {
      let rule = c.max === undefined ? text() : text().max(c.max);
      if (c.min !== undefined) rule = rule.min(c.min);
      return c.optional ? rule.optional() : rule;
    }
    if (c.kind === "list") {
      let rule = list(id());
      if (c.min !== undefined) rule = rule.min(c.min);
      if (c.max !== undefined) rule = rule.max(c.max);
      return rule;
    }
    let rule = c.kind === "integer" ? integer() : number();
    if (c.min !== undefined) rule = rule.min(c.min);
    if (c.max !== undefined) rule = rule.max(c.max);
    return rule;
  }

  it.each(cases.map((c) => [c.name, c] as const))("%s", (_, c) => {
    const result = ruleFor(c).safeParse(c.value);
    if (c.message === null) {
      expect(result.success).toBe(true);
    } else {
      expect(messageOf(result)).toBe(c.message);
    }
  });

  it("makes blank optional text null", () => {
    expect(text().max(5).optional().safeParse("   ")).toEqual({ success: true, data: null });
  });
});

// Each kind's missing and malformed value (contracts/shapes.json): the generated Go answers the same
// (internal/contract/proof's TestShapeMessagesMatchTheFixture).
describe("rules match the shapes fixture", () => {
  type ShapeCase = { name: string; kind: string; value: string | null; message: string };
  const { cases } = contract<{ cases: ShapeCase[] }>("shapes.json");
  const rules: Record<string, () => { safeParse: (value: unknown) => z.ZodSafeParseResult<unknown> }> = {
    date: () => date(),
    time: () => time(),
    integer: () => integer(),
    number: () => number(),
    boolean: () => boolean(),
    id: () => id(),
    moment: () => moment(),
    choice: () => oneOf(["small", "large"] as const),
    text: () => text(),
    email: () => email(),
    phone: () => phone(),
  };
  // A form holds "" for an empty text-like field and undefined for an empty number or yes-or-no.
  const empty = (kind: string) => (["integer", "number", "boolean"].includes(kind) ? undefined : "");

  it.each(cases.map((c) => [c.name, c] as const))("%s", (_, c) => {
    expect(messageOf(rules[c.kind]().safeParse(c.value ?? empty(c.kind)))).toBe(c.message);
  });
});

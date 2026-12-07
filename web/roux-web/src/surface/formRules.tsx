// What a surface's fields know from their command: each field's rule (its input's schema in the contract), and the
// server's message for it after a refused submit. One store per <Surface>, keyed by the absolute path the field's value
// is bound to, which is how a2ui-chakra's A2uiFormProvider asks for them.
import type { FieldRules } from "@jwcarman/a2ui-chakra";
import { z } from "zod";
import type { SurfaceJson } from "../a2ui/surfaceTypes";
import { moneyInputOf, numberInputOf, timeInputOf } from "../form/values";
import { fieldRules, type FieldRule } from "../form/rules";
import type { Money } from "../money/money";
import type { Wiring } from "./bind";
import { fieldsOfSubmits } from "./forms";

/**
 * `value` as a field's rule reads it, by the rule's kind: an amount as its text, a number as it is, a time as `HH:mm`,
 * nothing as "" for text. Page forms hold their values this way, so a surface and a page share every rule and message.
 */
export function asText(kind: FieldRule["kind"], value: unknown): unknown {
  switch (kind) {
    case "money":
      return moneyInputOf((value ?? null) as Money | null);
    case "number":
      return numberInputOf((value ?? null) as number | null);
    case "time":
      return timeInputOf(typeof value === "string" ? value : null);
    case "boolean":
      return value === true;
    case "list":
      return value ?? [];
    case undefined:
      return value;
    default:
      return typeof value === "string" ? value : "";
  }
}

/** A surface's field rules and server errors; a change to the errors tells whoever subscribed. */
export class FormRules {
  private readonly rules = new Map<string, FieldRules>();
  private readonly checks = new Map<string, (value: unknown) => string | undefined>();
  private errors: Record<string, string> = {};
  private readonly listeners = new Set<() => void>();

  /** `rules`: each field's rule, by the path its value is bound to. */
  constructor(rules: ReadonlyMap<string, z.core.$ZodType> = new Map()) {
    for (const [path, rule] of rules) {
      // A schema that is not one of roux's rules shows as required, as checkForms reads it.
      const { required, maxLength, kind } = fieldRules.get(rule) ?? { required: true };
      const validate = (value: unknown) => z.safeParse(rule, asText(kind, value)).error?.issues[0].message;
      this.rules.set(path, { required, maxLength, validate });
      this.checks.set(path, validate);
    }
  }

  /** Each of `paths` whose value (by `read`) breaks its rule: its message, by its path. A path with no rule passes. */
  brokenOf(paths: Iterable<string>, read: (path: string) => unknown): Record<string, string> {
    const asked = new Set(paths);
    const broken: Record<string, string> = {};
    for (const [path, check] of this.checks) {
      if (!asked.has(path)) continue;
      const message = check(read(path));
      if (message !== undefined) broken[path] = message;
    }
    return broken;
  }

  /** The rules of the field bound to `path`; undefined for one with none (a filter). */
  readonly rulesFor = (path: string): FieldRules | undefined => this.rules.get(path);

  /** The server's messages from the last refused submit, by path, each until its field is edited. */
  readonly errorsNow = (): Readonly<Record<string, string>> => this.errors;

  /** The server's messages after a submit, by path: they replace the last submit's. */
  setErrors(errors: Record<string, string>): void {
    this.errors = errors;
    this.changed();
  }

  /** An edit clears the field's server message. */
  readonly clearError = (path: string): void => {
    if (!(path in this.errors)) return;
    this.errors = Object.fromEntries(Object.entries(this.errors).filter(([key]) => key !== path));
    this.changed();
  };

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private changed(): void {
    this.listeners.forEach((listener) => listener());
  }
}

/** Each field of a Form whose submit is bound to a command takes the rule of the input its path is sent as. */
export function formRulesOf(surface: Pick<SurfaceJson, "id" | "components">, wiring: Wiring): FormRules {
  const rules = new Map<string, z.core.$ZodType>();
  for (const [event, fields] of fieldsOfSubmits(surface)) {
    const wired = wiring.events[event];
    if (wired === undefined || !("command" in wired)) continue;
    const { shape } = wiring.contract.commands[wired.command].input;
    for (const [input, path] of fields) rules.set(path, shape[input]);
  }
  return new FormRules(rules);
}

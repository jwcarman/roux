// What a surface's fields know from their command: each field's rule (its input's schema in the contract), and the
// server's message for it after a refused submit. One store per <Surface>, keyed by the field's component id.
import { createContext, useContext, useSyncExternalStore } from "react";
import { z } from "zod";
import type { SurfaceJson } from "../a2ui/surfaceTypes";
import { fieldRules } from "../form/rules";
import type { Wiring } from "./bind";
import { fieldsOfSubmits } from "./forms";

/** A field's rule: the input's schema, and what it says for the field to show (an asterisk, a `maxLength`). */
export type FieldRuleOf = { rule: z.core.$ZodType; required: boolean; maxLength?: number; maxItems?: number };

/** A surface's field rules and server errors; a change to the errors tells the fields that read them. */
export class FormRules {
  private readonly rules = new Map<string, FieldRuleOf>();
  private errors = new Map<string, string>();
  private readonly listeners = new Set<() => void>();

  /** `rules`: each field's rule, by component id. */
  constructor(rules: ReadonlyMap<string, z.core.$ZodType> = new Map()) {
    for (const [componentId, rule] of rules) {
      // A schema that is not one of roux's rules shows as required, as checkForms reads it.
      const { required, maxLength, maxItems } = fieldRules.get(rule) ?? { required: true };
      this.rules.set(componentId, { rule, required, maxLength, maxItems });
    }
  }

  /** The rule of the field `componentId`, if it has one (a filter's field has none). */
  ruleOf(componentId: string): FieldRuleOf | undefined {
    return this.rules.get(componentId);
  }

  /** The first problem with `value` under the field's rule, or undefined. */
  problemOf(componentId: string, value: unknown): string | undefined {
    const rule = this.rules.get(componentId)?.rule;
    return rule && z.safeParse(rule, value).error?.issues[0].message;
  }

  /** The server's message for the field, from the last refused submit, until the field is edited. */
  errorOf(componentId: string): string | undefined {
    return this.errors.get(componentId);
  }

  /** The server's messages after a submit, by field: they replace the last submit's. */
  setErrors(errors: Map<string, string>): void {
    this.errors = errors;
    this.changed();
  }

  /** An edit clears the field's server message. */
  clearError(componentId: string): void {
    if (this.errors.delete(componentId)) this.changed();
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private changed(): void {
    this.listeners.forEach((listener) => listener());
  }
}

/** Each field of a Form whose submit is bound to a command takes the rule of the input its path is sent as. */
export function formRulesOf(surface: SurfaceJson, wiring: Wiring): FormRules {
  const rules = new Map<string, z.core.$ZodType>();
  for (const [event, fields] of fieldsOfSubmits(surface)) {
    const wired = wiring.events[event];
    if (wired === undefined || !("command" in wired)) continue;
    const { shape } = wiring.contract.commands[wired.command].input;
    for (const [input, componentId] of fields) rules.set(componentId, shape[input]);
  }
  return new FormRules(rules);
}

/** The surface's FormRules; outside a <Surface>, none: a field there has no rule. */
export const FormRulesContext = createContext<FormRules>(new FormRules());

/** The surface's rules, and the server's message for `componentId`, kept current. */
export function useFormRules(componentId: string): { rules: FormRules; serverError: string | undefined } {
  const rules = useContext(FormRulesContext);
  const serverError = useSyncExternalStore(rules.subscribe, () => rules.errorOf(componentId));
  return { rules, serverError };
}

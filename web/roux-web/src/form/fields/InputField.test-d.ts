// The type check (`npm run typecheck`) is this file's test; nothing here is run.
import { expectTypeOf } from "vitest";
import type { InputFieldProps } from "./InputField";

// InputField takes the kinds of text it is right for: a moment is a DateTimeField (the organization's time zone), a
// number a NumberField.
expectTypeOf<NonNullable<InputFieldProps["type"]>>().toEqualTypeOf<
  "text" | "email" | "tel" | "url" | "password" | "search" | "date" | "time"
>();

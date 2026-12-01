import { Input } from "@chakra-ui/react";
import { instantOf, wallTimeOf } from "../../dates/zoned";
import { organization } from "../../organization/organization";
import { useFieldContext } from "../formContext";
import { FormField, type FormFieldProps } from "./FormField";

/** What DateTimeField takes: its label, hint and required mark. */
export type DateTimeFieldProps = Omit<FormFieldProps, "children">;

/**
 * A date and time, typed and shown as the organization's (its time zone, not the browser's). The field holds the
 * instant, ISO (`2026-11-30T14:30:00.000Z`), or `""` while empty: what `moment()` reads.
 */
export function DateTimeField({ label, helperText, required }: Readonly<DateTimeFieldProps>) {
  const field = useFieldContext<string>();
  const { timeZone } = organization();
  return (
    <FormField label={label} helperText={helperText} required={required}>
      <Input
        type="datetime-local"
        name={field.name}
        value={field.state.value && wallTimeOf(field.state.value, timeZone)}
        onChange={(event) =>
          field.handleChange(event.target.value === "" ? "" : instantOf(event.target.value, timeZone))
        }
        onBlur={field.handleBlur}
      />
    </FormField>
  );
}

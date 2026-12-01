import { Input, type InputProps } from "@chakra-ui/react";
import { useFieldContext } from "../formContext";
import { rulesOfField } from "./fieldRules";
import { FormField, type FormFieldProps } from "./FormField";

/**
 * The kinds of text an InputField takes. A moment is a DateTimeField (typed in the organization's time zone, not the
 * browser's), a number a NumberField, an amount a MoneyField.
 */
export type InputFieldType = "text" | "email" | "tel" | "url" | "password" | "search" | "date" | "time";

/** What InputField takes: the field's label and hint, its `type`, and any Chakra `Input` props but its value's. */
export type InputFieldProps = Omit<InputProps, "value" | "onChange" | "onBlur" | "name" | "required" | "type"> &
  Omit<FormFieldProps, "children"> & { type?: InputFieldType };

/** A text input (or email, password, search, a date, a time) for a string field. */
export function InputField({ label, helperText, required, ...props }: InputFieldProps) {
  const field = useFieldContext<string>();
  return (
    <FormField label={label} helperText={helperText} required={required}>
      <Input
        name={field.name}
        value={field.state.value}
        onChange={(event) => field.handleChange(event.target.value)}
        onBlur={field.handleBlur}
        maxLength={rulesOfField(field.form, field.name).maxLength}
        {...props}
      />
    </FormField>
  );
}

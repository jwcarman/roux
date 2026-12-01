import { Checkbox } from "@chakra-ui/react";
import { useFieldContext } from "../formContext";
import { FormField, type FormFieldProps } from "./FormField";

/** What CheckboxField takes: the field's label, hint and required indicator. */
export type CheckboxFieldProps = Omit<FormFieldProps, "children" | "controlLabelled">;

/** A checkbox for a boolean field, named by its own label. */
export function CheckboxField({ label, helperText, required }: Readonly<CheckboxFieldProps>) {
  const field = useFieldContext<boolean>();
  return (
    <FormField label={label} helperText={helperText} required={required} controlLabelled>
      {/* As tall as an input, so the box sits level with the inputs beside it in a row. */}
      <Checkbox.Root
        minH="10"
        name={field.name}
        checked={field.state.value}
        onCheckedChange={({ checked }) => field.handleChange(checked === true)}
      >
        <Checkbox.HiddenInput onBlur={field.handleBlur} />
        <Checkbox.Control />
        <Checkbox.Label>{label}</Checkbox.Label>
      </Checkbox.Root>
    </FormField>
  );
}

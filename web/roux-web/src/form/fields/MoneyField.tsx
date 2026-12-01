import { Input, InputGroup } from "@chakra-ui/react";
import { currencyPlacement, organizationCurrency } from "../../money/money";
import { useFieldContext } from "../formContext";
import { FormField, type FormFieldProps } from "./FormField";

/** A money field's props: its label, hint and required mark; the currency is the organization's. */
export type MoneyFieldProps = Omit<FormFieldProps, "children">;

/**
 * An amount, typed as the organization's locale writes it (`150.50`, `150,50` in de-DE), beside its currency's
 * symbol on the locale's side; `money()` reads it.
 */
export function MoneyField({ label, helperText, required }: Readonly<MoneyFieldProps>) {
  const field = useFieldContext<string>();
  // The symbol is a panel joined to the input, on the side the organization's locale writes it.
  const { symbol, side } = currencyPlacement(organizationCurrency().currency);
  return (
    <FormField label={label} helperText={helperText} required={required}>
      <InputGroup startAddon={side === "before" ? symbol : undefined} endAddon={side === "after" ? symbol : undefined}>
        <Input
          name={field.name}
          inputMode="decimal"
          value={field.state.value}
          onChange={(event) => field.handleChange(event.target.value)}
          onBlur={field.handleBlur}
        />
      </InputGroup>
    </FormField>
  );
}

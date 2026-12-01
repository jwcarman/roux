import { Combobox, createListCollection, Tag, Wrap } from "@chakra-ui/react";
import { useMemo, useState } from "react";
import { useFieldContext } from "../formContext";
import { rulesOfField } from "./fieldRules";
import { FormField, type FormFieldProps } from "./FormField";

/** A choice: the value it adds, the label its chip and the list show, and whether it may still be chosen. */
export interface MultiSelectOption {
  value: string;
  label: string;
  /** Shown as a chip when already chosen (`Ann Lee (deactivated)`), and removable, but never offered again. */
  inactive?: boolean;
}

/** What MultiSelectField takes: the field's label and hint, its options, a placeholder and the most choices. */
export type MultiSelectFieldProps = Omit<FormFieldProps, "children"> & {
  /** Every choice, loaded once: the search filters them in the browser. */
  options: readonly MultiSelectOption[];
  /** Shown in the search box. */
  placeholder?: string;
  /** The most choices; defaults to the list rule's max (`list(id()).max(50)`). At it, nothing more is offered. */
  maxItems?: number;
};

/** What a chosen value's chip says: its option's label, marked when inactive, or the value itself when none names it. */
function chipLabel(value: string, options: readonly MultiSelectOption[]): string {
  const option = options.find((candidate) => candidate.value === value);
  if (option === undefined) return value;
  return option.inactive ? `${option.label} (deactivated)` : option.label;
}

/**
 * Picks several: a search box over `options`, each choice a chip with its own remove button. The field's value is
 * the chosen values, in the order chosen. Text typed and not chosen is dropped when the field is left.
 */
export function MultiSelectField({
  label,
  helperText,
  required,
  options,
  placeholder,
  maxItems,
}: Readonly<MultiSelectFieldProps>) {
  const field = useFieldContext<string[]>();
  const chosen = field.state.value;
  const most = maxItems ?? rulesOfField(field.form, field.name).maxItems ?? Infinity;
  const [text, setText] = useState("");
  const offered = useMemo(() => {
    if (chosen.length >= most) return [];
    const typed = text.toLowerCase();
    return options.filter(
      (option) => !option.inactive && !chosen.includes(option.value) && option.label.toLowerCase().includes(typed),
    );
  }, [options, chosen, most, text]);
  const collection = useMemo(() => createListCollection({ items: offered }), [offered]);

  return (
    <FormField label={label} helperText={helperText} required={required}>
      <Wrap gap="1.5">
        {chosen.map((value) => {
          const name = chipLabel(value, options);
          return (
            <Tag.Root key={value} size="lg">
              <Tag.Label>{name}</Tag.Label>
              <Tag.EndElement>
                <Tag.CloseTrigger
                  aria-label={`Remove ${name}`}
                  onClick={() => field.handleChange(chosen.filter((other) => other !== value))}
                />
              </Tag.EndElement>
            </Tag.Root>
          );
        })}
      </Wrap>
      <Combobox.Root
        collection={collection}
        inputValue={text}
        onInputValueChange={(details) => setText(details.inputValue)}
        // Every pick adds, whatever the combobox thinks it holds: it holds no value of its own (the chips are the value).
        onSelect={(details) => field.handleChange([...chosen, details.itemValue])}
        openOnClick
        inputBehavior="autohighlight"
        selectionBehavior="clear"
      >
        <Combobox.Control>
          <Combobox.Input
            name={field.name}
            placeholder={placeholder}
            onBlur={() => {
              setText("");
              field.handleBlur();
            }}
          />
        </Combobox.Control>
        <Combobox.Positioner>
          <Combobox.Content>
            <Combobox.Empty>No matches</Combobox.Empty>
            {offered.map((option) => (
              <Combobox.Item item={option} key={option.value}>
                <Combobox.ItemText>{option.label}</Combobox.ItemText>
              </Combobox.Item>
            ))}
          </Combobox.Content>
        </Combobox.Positioner>
      </Combobox.Root>
    </FormField>
  );
}

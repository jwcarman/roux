// The bridge between A2UI's data model and roux's TanStack Form fields. The A2UI data model owns the values; the
// TanStack form gives roux's fields their context, touched/blurred state and messages, and submits the Form as
// roux's forms submit: every field checked first, then the Form's solid Button's action (layout.tsx), only if all pass.
import { type AnyFieldApi } from "@tanstack/react-form";
import { Flex, Text, VStack } from "@chakra-ui/react";
import { FilterChips as RouxFilterChips } from "../../table";
import {
  InputField as RouxInputField,
  MultiSelectField as RouxMultiSelectField,
  SelectField as RouxSelectField,
  useAppForm,
} from "../../form";
import { createContext, useContext, useEffect, useEffectEvent, useState, type ReactNode } from "react";
import { rouxCatalog } from "../../a2ui";
import { useFormRules } from "../formRules";
import {
  buildChildren,
  defineComponent,
  FormSubmitContext,
  formatValue,
  newFormSubmit,
  useComponentId,
  type FormSubmit,
} from "./layout";

const {
  Form: FormApi,
  InputField: InputFieldApi,
  SelectField: SelectFieldApi,
  MultiSelectField: MultiSelectFieldApi,
  FilterChips: FilterChipsApi,
} = rouxCatalog.apis;

function useBridgeForm(formSubmit: FormSubmit) {
  return useAppForm({ onSubmit: () => formSubmit.submit() });
}
type BridgeForm = ReturnType<typeof useBridgeForm>;

const FormBridge = createContext<BridgeForm | null>(null);

// roux's own form.Form: Enter in a field or the solid Button submits it, through validateAllFields and handleSubmit.
function FormHost({ id, children }: { id: string; children: ReactNode }) {
  const [formSubmit] = useState(newFormSubmit);
  const form = useBridgeForm(formSubmit);
  return (
    <FormBridge.Provider value={form}>
      <FormSubmitContext.Provider value={formSubmit}>
        <form.AppForm>
          <form.Form>
            <VStack data-component-id={id} align="stretch" gap="1">
              {children}
            </VStack>
          </form.Form>
        </form.AppForm>
      </FormSubmitContext.Provider>
    </FormBridge.Provider>
  );
}

const Form = defineComponent(FormApi, ({ props, buildChild }) => (
  <FormHost id={useComponentId()}>{buildChildren(props.children, buildChild)}</FormHost>
));

/** What a field holds in the data model: text, or a MultiSelectField's list. */
type FieldValue = string | string[];

type Sync = {
  value: FieldValue;
  setValue: (value: FieldValue) => void;
};

/** Two field values are the same when they hold the same text, or the same list in the same order. */
const sameValue = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** The field's new value to the data model, unless the data model already holds it (it was written from there). */
export function writeBack(value: unknown, sync: Pick<Sync, "value" | "setValue">): void {
  const next = Array.isArray(value) ? (value as string[]) : formatValue(value);
  if (!sameValue(next, sync.value)) sync.setValue(next);
}

/** What the bridge does to a TanStack field. */
export function opsOf(field: AnyFieldApi): FieldOps {
  return {
    value: (): unknown => field.state.value,
    // A value from the data model is not the person's edit: the field stays untouched and clean.
    fill: (value) => field.setValue(value, { dontUpdateMeta: true }),
    // The default is the data model's value by then, and the field starts fresh: not touched, not "left empty".
    restart: () => field.form.resetField(field.name),
    recheck: () => void field.validate("blur"),
    showServerError: (message) =>
      field.setMeta((meta) => ({ ...meta, errorMap: { ...meta.errorMap, onServer: message } })),
  };
}

/**
 * One field of the bridge form, named by its component id, kept in step with the data model. Its rule is its
 * command input's (formRules.tsx), checked on blur and on submit; the server's message for it shows until it is edited.
 */
function BridgeField({ kind, sync, children }: { kind: string; sync: Sync; children: ReactNode }) {
  const form = useContext(FormBridge);
  const id = useComponentId();
  const { rules, serverError } = useFormRules(id);
  if (!form) {
    return (
      <Text data-component-id={id} color="red.500">
        {kind} must be inside a Form
      </Text>
    );
  }
  return (
    <form.AppField
      name={id}
      defaultValue={sync.value}
      validators={{ onBlur: ({ value }) => rules.problemOf(id, value) }}
      listeners={{
        onChange: ({ value }) => {
          rules.clearError(id);
          writeBack(value, sync);
        },
      }}
    >
      {(field) => (
        <FieldSync value={sync.value} serverError={serverError} field={opsOf(field)}>
          <div data-component-id={id}>{children}</div>
        </FieldSync>
      )}
    </form.AppField>
  );
}

/** What FieldSync does to the TanStack field. */
type FieldOps = {
  value: () => unknown;
  fill: (value: FieldValue) => void;
  restart: () => void;
  recheck: () => void;
  showServerError: (message: string | undefined) => void;
};

function FieldSync({
  field,
  value,
  serverError,
  children,
}: {
  field: FieldOps;
  value: FieldValue;
  serverError: string | undefined;
  children: ReactNode;
}) {
  // Effect events read the field as of the render that ran the effect, so the effects key on values only: the
  // field object changes on every render, so depending on it loops.
  const fillWith = useEffectEvent((next: FieldValue) => {
    // Typing wrote the data model, which already holds what the field does.
    if (sameValue(field.value(), next)) return;
    // Emptied from outside (a reset after a save, "" or []): the field starts fresh, not "left empty".
    if (next.length === 0) {
      field.restart();
      return;
    }
    field.fill(next);
    // A message already shown follows the new value: it goes once the value passes.
    field.recheck();
  });
  const showServerError = useEffectEvent((message: string | undefined) => field.showServerError(message));

  // Data model → field: the data model is the truth. A list is keyed by what it holds, not by which array it is.
  const key = JSON.stringify(value);
  useEffect(() => fillWith(JSON.parse(key) as FieldValue), [key]);

  // The server's message for the field shows at once, and goes when the field is edited.
  useEffect(() => showServerError(serverError), [serverError]);

  return <>{children}</>;
}

/** What the field shows of its rule: an asterisk when required, and its longest text. */
function useFieldRule(): { required: boolean; maxLength?: number } {
  const id = useComponentId();
  const rule = useFormRules(id).rules.ruleOf(id);
  return { required: rule?.required ?? false, ...(rule?.maxLength !== undefined && { maxLength: rule.maxLength }) };
}

/** A bound text as the component reads it: the binder resolves it to a string, or leaves it out. */
const textOf = (value: unknown): string => (typeof value === "string" ? value : "");

const InputField = defineComponent(InputFieldApi, ({ props }) => (
  <BridgeField kind="An input field" sync={{ value: textOf(props.value), setValue: props.setValue }}>
    <RouxInputField
      label={textOf(props.label)}
      type={props.type ?? "text"}
      {...useFieldRule()}
      helperText={textOf(props.helperText) || undefined}
    />
  </BridgeField>
));

type Choices = readonly string[] | readonly { value: string; label: string }[];

/** The options as the drop-down takes them: plain strings or {value, label}; none until the list is there. */
const optionsOf = (options: unknown): Choices => (Array.isArray(options) ? (options as Choices) : []);

const SelectField = defineComponent(SelectFieldApi, ({ props }) => (
  <BridgeField kind="A drop-down" sync={{ value: textOf(props.value), setValue: props.setValue }}>
    <RouxSelectField
      label={textOf(props.label)}
      options={optionsOf(props.options)}
      placeholder={props.placeholder}
      required={useFieldRule().required}
      helperText={textOf(props.helperText) || undefined}
    />
  </BridgeField>
));

/** A bound list as the component reads it: the chosen values, or none when the path holds no list. */
const listOf = (value: unknown): string[] => (Array.isArray(value) ? (value as string[]) : []);

const MultiSelectField = defineComponent(MultiSelectFieldApi, ({ props }) => {
  const id = useComponentId();
  const rule = useFormRules(id).rules.ruleOf(id);
  return (
    <BridgeField kind="A pick-several field" sync={{ value: listOf(props.value), setValue: props.setValue }}>
      <RouxMultiSelectField
        label={textOf(props.label)}
        options={optionsOf(props.options) as readonly { value: string; label: string }[]}
        placeholder={props.placeholder}
        required={rule?.required ?? false}
        maxItems={rule?.maxItems}
        helperText={textOf(props.helperText) || undefined}
      />
    </BridgeField>
  );
});

/**
 * One filter: the chosen chip's value is written to the data model; no Form is involved. Its label shows above the
 * chips as a field's does, and the chips centre in the height of an input, so a Row lines it up with the fields beside it.
 */
const FilterChips = defineComponent(FilterChipsApi, ({ props }) => (
  <Flex data-component-id={useComponentId()} direction="column" gap="1.5">
    <Text as="span" aria-hidden fontWeight="medium" fontSize="sm">
      {textOf(props.label)}
    </Text>
    <Flex minH="10" align="center">
      <RouxFilterChips
        label={textOf(props.label)}
        options={optionsOf(props.options) as readonly { value: string; label: string }[]}
        value={props.value as string | undefined}
        onChange={props.setValue}
      />
    </Flex>
  </Flex>
));

export const formComponents = [Form, InputField, SelectField, MultiSelectField, FilterChips];

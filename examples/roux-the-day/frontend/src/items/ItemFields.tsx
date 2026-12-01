import type { MultiSelectOption, SchemaForm } from "@jwcarman/roux-web/form";
import type { itemSchema } from "./items";

/** An item's fields, as its page changes them. */
export function ItemFields({
  form,
  people,
}: Readonly<{
  form: SchemaForm<typeof itemSchema>;
  people: MultiSelectOption[];
}>) {
  return (
    <>
      <form.AppField name="title">{(f) => <f.InputField label="Title" />}</form.AppField>
      <form.AppField name="day">{(f) => <f.InputField label="Day" type="date" />}</form.AppField>
      <form.AppField name="at">{(f) => <f.InputField label="Time" type="time" />}</form.AppField>
      <form.AppField name="assigneeIds">
        {(f) => <f.MultiSelectField label="Assigned to" options={people} placeholder="Search people" />}
      </form.AppField>
      <form.AppField name="estimate">{(f) => <f.NumberField label="Estimate (minutes)" min={0} />}</form.AppField>
      <form.AppField name="cost">{(f) => <f.MoneyField label="Cost" />}</form.AppField>
      <form.AppField name="finishedAt">{(f) => <f.DateTimeField label="Finished at" />}</form.AppField>
      <form.AppField name="notes">{(f) => <f.TextAreaField label="Notes" />}</form.AppField>
      <form.AppField name="done">{(f) => <f.CheckboxField label="Done" />}</form.AppField>
    </>
  );
}

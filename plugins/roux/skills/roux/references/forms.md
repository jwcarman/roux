# Forms: fields on a surface, rules in the contract

A form is part of a surface (`feature.md` step 7): a `Form` holding `InputField`s, `SelectField`s and
`MultiSelectField`s bound to a `local` draft, and a solid `Button` whose event runs a command. The rules are the
command's input in the contract (`cqrs.md`): the generated Go checks them on the server, and the
generated `commandSchemas` are the same rules, in the same words, for the browser. A field takes its
rule from the input it is sent as. This card is the fields, the rules on both sides, and the names
of the React form layer the catalog is built on.

## Rules

- A rule about one input (required, length, a number's range, a list's size, a choice's words) is
  the contract's: `{ "type": "text", "max": 120 }`. Never a field's prop, never `Validate`.
- A form's values live in a `local` (`/draft`); the submit Button's event `context` sends each
  field's path as one of the command's inputs (`"title": { "@path": "/draft/title" }`), and the
  binding's `command(name, build, { onSuccess: [{ reset: d.draft }] })` clears the draft after a
  save.
- Each field shows its input's rule: an asterisk when required, the longest text it takes, its
  message on blur in the server's words. The submit waits until every field passes.
- The server's message for an input shows under the field that sends it (`assigneeIds.0` under the
  field sending `assigneeIds`); one no field sends is roux's `Could not save` toast. An edit clears
  the field's message; the next submit replaces them all.
- Each value goes as its rule reads it: text trimmed, an optional one left blank as `null` (`nil` in
  Go).
- `Validate` (the command's `cqrs.Input`) is for rules the contract can't say: two fields in
  order, an input checked against another. A rule about stored data (a unique name, a state) is the
  domain service's, raised as `problem.InvalidField(field, message)`; both show under the field.
- Messages are roux's words: in Go the `problem` constants and functions, never retyped text.

## Fields

```json
{
  "id": "draftDay",
  "component": "InputField",
  "label": "Day",
  "type": "date",
  "helperText": "The day it is due",
  "value": { "@path": "/draft/day" }
}
```

- `InputField`: `type` `text` (default), `email`, `tel`, `date` (`yyyy-mm-dd` in the draft), `time`
  (`HH:mm`). `SelectField`: `options` `[{ value, label }]` (values spelled as the contract's
  `choice`), `placeholder`. `MultiSelectField` (pick several: a search box, a chip per choice) fills
  a list input (`{ "type": "id[]", "max": 50 }`): `value` a path holding a list (`local` starts it
  `[]`), `options` `[{ value, label }]` literal or bound to a lookup (`{ "@path": "/assignable/people" }`),
  `placeholder`. `NumberField` fills an `integer` or `number` input (`local` starts it `null`; empty is
  sent as `null`); `CheckboxField` fills a `boolean` input (`local` starts it `false`); `MoneyField` fills a
  `money` input (`local` starts it `""`; typed as the organization's locale writes amounts, `1,234.50` or
  `1.234,50`; sent as `{ minorUnits, currency }`); `DateTimeField` fills a `moment` input (`local` starts it
  `""`; holds the ISO instant, typed in the organization's time zone). All: `label`,
  `value`, `helperText`.
- Every field is inside a `Form`, and the Form's solid Button's `context` sends its path. `<Surface>`
  refuses, naming the fix: `required`, `@checks` or `serverError` on a field; a field its submit
  doesn't send; two fields on one path; a context entry the command doesn't take; a required input
  neither the context nor the binding's `build` gives; a submit bound to a page instead of a command;
  an `InputField` or `SelectField` sent as a list, a number or a yes or no (`draw a MultiSelectField`,
  `a NumberField`, `a CheckboxField`, `a MoneyField`, `a DateTimeField for it`); a `MultiSelectField`,
  `NumberField`, `CheckboxField`, `MoneyField` or `DateTimeField` sent as anything but its own kind.
- A Form with no solid Button (a filter) has no submit: its fields have no rules.

## The rules on both sides

| The contract | The browser and the server say |
| --- | --- |
| `text` left blank | `Must not be blank` |
| `{ "type": "text", "max": n }` over it (`"min": m` too) | `Must be between 1 and n characters` (`m and n`; `0 and n` when optional) |
| any other kind missing (`date`, `id`, `integer`, a choice...) | `Must not be empty` |
| `date`, `time` that isn't one | `Is not in the expected format` |
| `id`, `moment` that isn't one | `Invalid value` |
| `money` | `Must be an amount` (not one; in Go `money.MustBeAnAmount`), `Must not be negative`, `Must be in USD` (another currency); the browser also `Must have at most 2 decimal places` |
| `{ "choice": [...] }` outside its words | `Must be one of a, b` |
| `integer`, `number` with `min`, `max` | `Must be at least n`, `Must be at most n` |
| `{ "type": "id[]", "min": 1, "max": n }` | `Must not be empty`, `Must be at least n`, `Must be at most n` |
| two fields in order, in `Validate` → `problem.MustBeAfter("the start date")` | `Must be after the start date` (the server's) |

Two fields in order, in `Validate`, when both are present and valid (an empty field is left to its
own rule):

```go
if !in.endsOn.IsZero() && !in.startsOn.IsZero() && !in.endsOn.After(in.startsOn) {
	v = append(v, problem.Violation{Field: "endsOn", Message: problem.MustBeAfter("the start date")})
}
```

## Editing a record

On a surface: a Dialog whose Form edits `draft(query(...))`, a copy of the record, and whose Button
sends `version` from the draft (`surfaces.md`, "Editing a record"). The command's input takes the
`version` and the service answers `problem.StaleVersion()` (`409`) when it no longer matches
(`cqrs.md`, "Stale writes").

## The React form layer

`@jwcarman/roux-web/form` is what the catalog's `Form`, `InputField` and `SelectField` and roux's
built-in pages (sign-in, users, appearance) are built with. A feature's screen does not use it:
it matters when adding a primitive (`surfaces.md`).

- Rule helpers, each in the server's words (`commandSchemas` is built from them): `text()`,
  `email()`, `url()`, `phone()`, `date()`, `time()`, `moment()`, `number()`, `integer()`,
  `boolean()`, `oneOf(values)`, `id()`, `list(rule)`, `money()` (`money.md`), with `.max(n)`,
  `.min(n)`, `.notInFuture()`, `.optional()`; `after(schema, { field, other, otherLabel })` for two
  in order. Rule types: `TextRule`, `DateRule`, `TimeRule`, `MomentRule`, `ChoiceRule`,
  `NumberRule`, `BooleanRule`, `ListRule`, `AfterRule`; `fieldRules` holds each schema's
  `FieldRule` (`{ required, maxLength?, maxItems?, kind? }`; `maxItems` is a list's `.max(n)`; `kind` is what the rule reads: `text`, `date`, `time`,
  `choice`, `number`, `list`, `boolean`, `moment`, `money`).
- A form outside a surface (roux's own pages) takes a command's rules the same way:
  `commandSchemas.updateItem.omit({ id: true, version: true })` is a page's schema.
- `useSchemaForm({ schema, defaultValues, mutation, onSuccess?, failure? })` (`SchemaFormOptions`)
  returns a `SchemaForm<S>` (`restart()`, `onSaved(listener)`); `FormDialog` (`FormDialogProps`)
  takes a `DialogForm`; `useAppForm` for a form that doesn't save; `fieldErrorsOf(problem)`. A
  long form's sections take a `SchemaForm<typeof schema>`, not `withForm` (which takes only
  `useAppForm` forms).
- Fields: `InputField`, `TextAreaField`, `NumberField`, `SelectField` (values are `SelectValue`,
  options `Option`), `MultiSelectField` (a `list(...)` field's `string[]`; options
  `MultiSelectOption` `{ value, label, inactive? }`, an inactive one shown when chosen, never offered;
  `maxItems` from the rule), `RadioGroupField`, `CheckboxField`, `MoneyField`, `DateTimeField` (an ISO instant
  as a `datetime-local` input in the organization's time zone; `DateTimeFieldProps`), with `InputFieldProps`,
  `TextAreaFieldProps`, `NumberFieldProps`, `SelectFieldProps`, `MultiSelectFieldProps`, `RadioGroupFieldProps`,
  `CheckboxFieldProps`, `FormFieldProps`; `Form`, `SubmitButton`, `ResetButton`,
  `SubmittingIndicator`.
- A custom control: `FormField` with `useFieldContext<T>()`; `useFormContext()`;
  `errorMessages(errors)`; `fieldContext` and `formContext`.
- Inputs from records: `inputOf(v)`, `numberInputOf(v)`, `timeInputOf(iso)`, `moneyInputOf(m)`; a moment's
  `DateTimeField` takes the record's instant as it is (`item.finishedAt ?? ""`). `InputField`'s `type` is an
  `InputFieldType` (`text`, `email`, `tel`, `url`, `password`, `search`, `date`, `time`): never a moment
  (`datetime-local` does not compile; the browser's zone is not the organization's).
- Dates on the wire: `parseIsoDate`, `formatIsoDate`, `parseIsoTime`, `formatIsoTime` (`/dates`).

## Check

Go: a test per limit you added (`400` naming the field), per rule of `Validate`, and per service
rule. Vitest, through the route: the command's body (`added`: trimmed, `null` for a blank optional),
a server field error under its field (`invalidFields`), the draft cleared and the toast after a
success (extend the route test `roux new surface` wrote, `feature.md` step 7).

## Pitfalls

- A limit written in `Validate` or a field instead of the contract: the browser doesn't know it, and
  the person learns it only from the server.
- A violation's `Field` that differs from the input's JSON member (`Name` for `name`): the message
  is a toast instead of showing under the field.
- A draft member the event's `context` doesn't send: `<Surface>` refuses the field.
- A `SelectField` option spelled differently from the contract's `choice`: every save is a `400`.
- A checkbox per person for a list input: use `MultiSelectField`; a page loads its options once
  (`f.MultiSelectField label="Assigned to" options={people}`).

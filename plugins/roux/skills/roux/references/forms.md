# Forms: fields on a surface, rules in the contract

Purpose: each kind of form field, the contract rule it takes, and the message both sides show. A
record's edit form: `surfaces.md`.

## Rules

- Put a one-input rule (required, length, range, a list's size, a choice's words) in the contract
  (`{ "type": "text", "max": 120 }`), never on a field or in `Validate`: the browser checks the
  contract's rules before sending, the server after.
- Bind fields to the draft (`/draft`) and send each field's path in the submit Button's `context`
  (`"title": { "@path": "/draft/title" }`): a field takes its rule from the input it is sent as.
- Clear the draft after a save with `onSuccess: [{ reset: d.draft }]`.
- Use `Validate` only for what the contract can't say (two fields in order, one input against
  another); raise a rule about stored data (a unique name, a state) in the domain service as
  `problem.InvalidField(field, message)`. Both show under the field.
- Use roux's messages (`problem` constants and functions in Go), never retyped text: the browser
  matches them.
- Pick the field by the input's kind (below): `<Surface>` refuses a mismatch, naming the field to draw.

## Names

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

### The messages on both sides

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

## Example

Two fields in order, in `Validate`, only when both are present and valid (an empty field is left to
its own rule):

```go
if !in.endsOn.IsZero() && !in.startsOn.IsZero() && !in.endsOn.After(in.startsOn) {
	v = append(v, problem.Violation{Field: "endsOn", Message: problem.MustBeAfter("the start date")})
}
```

## Check

Go: a test per limit you added (`400` naming the field), per rule of `Validate`, and per service
rule. Vitest, through the route: the command's body (`added`: trimmed, `null` for a blank optional),
a server field error under its field (`invalidFields`), the draft cleared and the toast after a
success (extend the route test `roux new surface` wrote, `screen-tests.md`).

## Pitfalls

- A limit written in `Validate` or a field instead of the contract: the browser doesn't know it, and
  the person learns it only from the server.
- A violation's `Field` that differs from the input's JSON member (`Name` for `name`): the message
  is a toast instead of showing under the field.
- A draft member the event's `context` doesn't send: `<Surface>` refuses the field.
- A `SelectField` option spelled differently from the contract's `choice`: every save is a `400`.
- A checkbox per person for a list input: use `MultiSelectField`; a page loads its options once
  (`f.MultiSelectField label="Assigned to" options={people}`).

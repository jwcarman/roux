# Forms: fields on a surface, rules in the contract

Purpose: each kind of form field, the contract rule it takes, and the message both sides show. A
record's edit form: `surfaces.md`.

## Contents

- Rules — a field's rules come from its command's input
- Names — the field for each input kind, the Form, the refusals and the messages
- Example — a Form in a Dialog
- Check — how to know it is done
- Pitfalls — what goes wrong, and the fix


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

A `Form` names its submit Button by `submit` (the Button's id), holds that Button in `actions` and
all its fields in one `child` (a `Column` or `Row`):

```json
{ "id": "addForm", "component": "Form", "child": "addFields", "submit": "add", "actions": ["add"] },
{ "id": "addFields", "component": "Column", "children": ["draftTitle", "draftDay"] },
{
  "id": "draftDay",
  "component": "DateTimeInput",
  "label": "Day",
  "type": "date",
  "description": "The day it is due",
  "value": { "@path": "/draft/day" }
},
{
  "id": "add",
  "component": "Button",
  "label": "Add item",
  "variant": "solid",
  "action": { "event": { "name": "addItem", "context": { "day": { "@path": "/draft/day" } } } }
}
```

Every field takes `label`, `value` (a path) and `description` (the helper text under it; there is no
`helperText`). Pick the field by the input's kind; `local` starts its draft member as shown:

| Input in the contract | Field | Draft starts | Notes |
| --- | --- | --- | --- |
| `text`, `email`, `phone`, `url`... | `TextField` | `""` | `type`: `text` (default), `email`, `password`, `multiline`, `tel` (sent as E.164: `+16145550142`), `url`; `placeholder` |
| `{ "choice": [...] }` | `Select` | `""` | searchable; `options` `[{ value, label, inactive? }]` (values spelled as the contract's `choice`), literal or bound to a lookup; `placeholder`. `inactive: true`: not offered, shown `(inactive)` where already chosen |
| a list (`id[]`), short fixed list | `CheckboxGroup` | `[]` | `options` as `Select`'s, literal or bound (`{ "@path": "/assignable/people" }`); `variant` `list` (default) or `chips`. A box per option, no search |
| a list (`id[]`), long or growing (people) | `MultiSelect` | `[]` | `options` as `Select`'s; chips with `Remove <label>` above a search box; `max` |
| `integer`, `number` | `NumberInput` | `null` (empty is sent as `null`) | `min`, `max`, `step`, `format` |
| `boolean` | `Checkbox` | `false` | |
| `money` | `MoneyInput` | `null` | holds `{ minorUnits, currency }` or `null`, sent as it is; `min` (minor units: `0` refuses a negative one), `max`; typed as the organization's locale writes amounts, in its currency |
| `date`, `time`, `moment` | `DateTimeInput` | `""` | `type` `date` (default, `yyyy-mm-dd`), `time` (`HH:mm`) or `datetime` (a UTC instant, typed in the organization's time zone); `min`, `max` |

- `<Surface>` refuses, naming the fix, when the surface mounts:
  - `required` or `serverError` on a field (`TextField "draftTitle": "required" is gone: ...`);
  - a Form whose `submit` names no Button inside it (put the Button in the Form's `actions`);
  - a submit bound to a page instead of a command;
  - a field whose value is not a path, a field its submit doesn't send, two fields on one path;
  - a context entry the command doesn't take; a required input neither the context nor the
    binding's `build` gives;
  - a field that can't fill the input it is sent as (`draw a CheckboxGroup for it`, `a NumberInput`,
    `a Checkbox`, `a MoneyInput`, `DateTimeInput with "type": "date"` (`"time"`, `"datetime"`));
    a `CheckboxGroup`, `MultiSelect`, `NumberInput`, `Checkbox`, `MoneyInput` or `DateTimeInput` sent as anything
    but its own kind.
- A filter or search field takes no `Form`: a field outside a Form has no submit and no rules.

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
- A `Select` option spelled differently from the contract's `choice`: every save is a `400`.
- A list input drawn as anything but a `CheckboxGroup` or `MultiSelect` is refused. Options load
  whole (searched in the browser): not for thousands.
- A deactivated person labelled `"Name (deactivated)"`: send `inactive: true` with the plain name.
- A `Form` with no `submit`, or whose submit Button is outside its `actions`: refused. A Form that
  submits nothing (a filter) is not a Form: draw its fields alone.

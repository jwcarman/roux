# Forms driven by the contract's rules

Status: draft for review (2026-11-30). Tier 1's foundation in the catalog's roadmap
(`2026-11-30-catalog-roadmap-design.md`).

## Why

Every input in the catalog should "just work" inside a Form (James: "the magic sauce"): it takes its value from the
form, checks what it must, shows its own error and the server's, and goes with the submit, with nothing for the
builder to wire. Today the same rule is written three or four times and can drift:

- Go, by hand: `internal/items/input.go` has `MaxTitle = 120` and checks that return roux's messages.
- The browser, by hand: `items.ts` builds a Zod schema with roux-web's rules (`text().max(MAX_TITLE)`), the limit
  copied.
- A surface's fields carry `required`, `@checks` and a `serverError` path in the surface JSON, and the binding passes
  an `errors` path to the command.
- The database checks the length too (that one stays: it is the last line of defence).

The contract already knows each command's fields and types, and the generated Go already checks their shape
(required, format, choice) before the builder's `Validate` runs. roux-web's rules already speak the server's words,
pinned by `rules.contract.test.ts`. What is missing is the limits in the contract, and generating the browser's side.

## Goals

- A command input's rule is written once, in the contract: its type, whether it is optional, and its limits.
- The generator writes both sides from it:
  - **Go:** the generated `Validate` checks the limits too (and trims text, as roux's rules do), every field at
    once, before the builder's `Validate`. A blank or overlong title never reaches the builder's code.
  - **TypeScript:** `contract.gen.ts` gains a Zod schema per command input, built from roux-web's rules, so a
    mistake reads the same whichever side caught it.
- **A surface Form needs no rules and no error paths.** A field in a Form takes the rule of the command input it
  feeds, worked out from the Form's submit Button; the server's violation for that input lands under that field.
- The builder's Go `Validate` keeps only the business rules ("a deactivated person can't be assigned"; a rule
  spanning fields), and its violations land under their fields the same way.

## Non-goals

- New contract kinds (email, url, phone, money): limits only, on the kinds there are. Each new kind is its own
  change, since the Go side must learn it too.
- Rules spanning fields in the contract. They stay in the builder's Go `Validate`.
- The Item page's form (a form editing a lookup's answer), CheckBox, pick-several and the rest of tier 1: they build
  on this.
- Queries' args: limits apply to command inputs. (Args are checked for shape as today.)

## Anti-goals

- Two places to write a rule. Once this lands, `@checks` and `required` on a surface field, a surface field's
  `serverError`, and a command binding's `errors` are gone, not optional.
- The browser and the server disagreeing about a message, or one accepting what the other refuses.

## Constraints

- roux's rules: one way, the wrong way fails loudly, errors say what to do, every exported name in the guides and
  the skill.
- The messages are `contracts/messages.json`'s, the Go problem package's; the Zod side uses roux-web's rules, never
  Zod's own messages.
- Roux The Day and the template move in this work; guides and skill change together; gates at 100% mutation.

## Approaches considered

1. **The contract drives both sides (picked by James).** Limits in the contract; Go checks and Zod schemas
   generated from it.
2. The browser only: generate Zod, keep Go hand-written. The limit still lives twice.
3. Surface forms only, rules in the surface JSON (`@checks`). The "two ways" this ends.

## The design

### The contract

A command input field may be written as an object, as a choice already is:

```json
"input": {
  "id": "id",
  "title": { "type": "text", "max": 120 },
  "notes": { "type": "text", "max": 2000, "optional": true },
  "day": "date",
  "at": "time?",
  "assigneeIds": { "type": "id[]", "min": 1, "max": 50 },
  "version": "integer"
}
```

- `type` is any type the short form takes (`"text"`, `"id[]"`, ...); `optional: true` is the `?`.
- `max` and `min`: on `text`, its length in characters after trimming (`min` defaults to 1 when required, as
  "Must not be blank" does today); on `integer` and `number`, the value; on a list, its length. On any other type
  they are refused at load, naming the field and what it may carry.
- A choice keeps its form (`{"choice": [...], "optional": true}`).
- The short form stays: `"title": "text"` is a field with no limit.

### Go

The generated `Validate` adds, per field: text trimmed, then its length; a number's range; a list's length. The
messages are the problem package's (`MustNotBeBlank`, `MustBeBetween(min, max)`, `MustNotBeEmpty`, ...), the same
the builder's code uses today. All shape and limit violations are reported together; the builder's `Validate` runs
only when they pass, as today.

### TypeScript

`contract.gen.ts` exports a schema per command, under the contract's command names:

```ts
export const commandSchemas = {
  updateItem: z.object({ id: id(), title: text().max(120), notes: text().max(2000).optional(), day: date(),
                         at: time().optional(), assigneeIds: list(id()).min(1).max(50), version: integer() }),
  ...
};
```

roux-web's rules gain what the contract needs and they lack (`list(rule)` with `min`/`max`, and whatever else the
mapping shows). A test in roux generates every contract kind and limit and checks the Go message and the Zod
message match for each failing value, extending `rules.contract.test.ts`.

A hand-written `useSchemaForm` form uses the same schema (`commandSchemas.updateItem`, picked or extended where the
form's values differ from the input), so the template's hand-written forms stop copying limits.

### Surface forms

- The binding already knows each command's name, so the runtime has the command's schema.
- A Form's solid Button sends a command with a context mapping input names to data-model paths (`"title":
  {"@path": "/draft/title"}`). A field in that Form bound to the same path takes that input's rule: required (the
  asterisk), `maxLength`, the input type where the kind fixes it (date, time, number), and the check on blur and on
  submit, with roux's message.
- A server violation for input `title` shows under the field bound to the path `title` was sent from. A violation
  for an input no field feeds shows as the failure toast, as an unplaced error does today.
- `required`, `@checks` and `serverError` leave InputField and SelectField; `errors` leaves the binding's `command`.
  `helperText`, `label` and `type` (for a text kind's look: `email`, `tel`) stay.
- `<Surface>` refuses, naming the field and the fix: a field in a Form that no submit sends; a submit context naming
  an input the command doesn't have, or missing a required one.

### Roux The Day and the template

- `items.contract.json` carries the limits; `input.go` loses `MaxTitle`, `MaxNotes`, `MaxAssignees` and the checks
  they drove, keeping the de-duplication of assignees; the migration keeps its length checks, now matching the
  contract's numbers by a test or a comment.
- `items.ts` loses its hand-written schema for one built on `commandSchemas.updateItem`.
- `items.surface.json` loses `required`, `@checks` and `serverError`; `items.binding.ts` loses `errors` and the
  `errors` local.
- The template's contract example shows a limit.

### Docs and skill

The contract guide documents the object form and the limits; the surfaces guide and the catalog guide drop
`required`, `@checks`, `serverError` and `errors` and say where rules come from; the forms guide says to use
`commandSchemas`; the upgrading guide lists what was removed and what replaces it. The skill's references change
with them.

## Calls made after the builder check

- **Where the runtime gets the schemas:** the app's `surfaces.ts` already makes its binder from the generated
  contract (`surfaces<Queries, Commands>(contract)`); `contract.gen.ts`'s `contract` gains the schemas, so
  `command("addItem", ...)` carries its command's schema and no app file or `<Surface>` prop changes.
- **Matching a field to an input is by exact path.** Only the Form's submit (its one solid Button) sets rules; a
  context entry given as a literal or a transform feeds no field. A Form field whose path no submit entry names is
  refused, as are two fields on one path. An outline or ghost Button's command sets no rules on the Form's fields.
- **Server errors are kept by the runtime per Form**, not in the data model. A violation shows under its field until
  that field changes, as `onServer` errors do today; the next submit replaces them all.
- **Text:** trimmed on both sides, and the builder receives the trimmed text (Zod transforms, Go assigns). An
  optional text blank after trimming is `null` in the browser and nil in Go. Length counts Unicode code points on
  both sides (`utf8.RuneCountInString`; in TypeScript the string's code points, not `.length`), with an emoji in
  the parity test. A text's length message is `MustBeBetween(min, max)`, its `min` 1 when required and 0 when
  optional, as `input.go` writes it today.
- **Numbers and lists:** under `min` is `MustBeAtLeast(min)`, over `max` is `MustBeAtMost(max)`
  (`MustBeBetween` says "characters", so it is text's alone). A list may be empty unless it has a `min`; an empty
  one with a `min` is `MustNotBeEmpty`. Text's `min` needs a `max` (its one message names both).
- **Every kind's missing and malformed message matches too**, not only the limits: the parity fixture covers each
  kind a command input may have, and where the browser's rule says something else today, it changes to the server's
  words (the server is the authority). Today's known mismatch: the browser's `text().max(n)` says "between 0 and n"
  for required text, where the server says 1.
- **No rules on a list's items** in this work; the items are checked for shape as today.
- **The removed props are refused, not ignored:** a surface carrying `required`, `@checks` or `serverError`, or a
  binding passing `errors`, fails the surface check and the type check, saying the rule now comes from the
  contract's command input.

## Left to the builder

- How `commandSchemas` is typed so `z.output` matches the generated input types.
- The Go code's layout inside the generated `Validate`.
- Where in roux-web the field-to-input matching lives.

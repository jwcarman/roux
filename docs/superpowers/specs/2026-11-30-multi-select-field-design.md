# MultiSelectField: pick several, with chips and search

## Intent

roux's goal is small-business clients delighted by what they build and use every day
([catalog roadmap](2026-11-30-catalog-roadmap-design.md)). The catalog's inputs should "just work" when
placed in a Form: the field takes its rule from the command's input in the contract
([contract rules](2026-11-30-contract-rules-design.md)). Today that stops at text: a surface field
holds text, and `<Surface>` refuses a field sent as a list. Choosing several people, tags or products
is one of the most common business inputs, and Roux The Day hand-writes it (`AssigneesField.tsx`, a
checkbox per person) because roux has nothing for it.

`MultiSelectField` is that input: a box you type into to search, each choice a chip you can remove.

```
Assigned to *
┌──────────────────────────────────────────────┐
│ [Ann Lee ×] [Bo Park ×]  Search people…       │
└──────────────────────────────────────────────┘
  ┌───────────────────────┐
  │ Cara Diaz             │   ← the options, filtered as you type
  │ Dev Shah              │      (chosen ones are not listed)
  └───────────────────────┘
  Must not be empty
```

## Goals

- A roux-web form field, `MultiSelectField`, for React pages (`@jwcarman/roux-web/form`), the
  many-choice sibling of `SelectField`, with the same `options` shape: `[{ value, label }]`.
- A catalog primitive of the same name for surfaces: `label`, `value` (a path holding the chosen
  values, a list of text), `options` (literal or bound), `placeholder`, `helperText`. It is a Form
  field like InputField and SelectField: `checkForms` accepts it for a `list` input (and only a list:
  a MultiSelectField sent as text is refused, naming the fix), and it takes that input's rule.
- The rule shows as the text fields' does: an asterisk when the list's `min` is 1 or more, the
  message on blur and on submit in the server's words (`Must not be empty`, `Must be at most 50`),
  and the server's message for the input under the field. Once `max` choices are made it offers no
  more.
- An option may be `inactive: true`: shown as a chip when already chosen (`Ann Lee (deactivated)`),
  removable, never offered by the search. That keeps Roux The Day's rule for deactivated people.
- Built on Chakra's `Combobox` with `multiple` (Chakra 3.38): keyboard, screen-reader and filtering
  behaviour come from Chakra, not from us. Accessible name from the label; each chip's remove button
  names the person (`Remove Ann Lee`).
- Proof in Roux The Day: the Item page's assignees use the roux-web field (`AssigneesField.tsx` is
  deleted), and a surface uses the catalog primitive (below).

## Non-goals

- Searching on the server, and paging the choices (Cable SPA's `InfiniteSelect`). The options are
  the whole list, loaded once, filtered in the browser: fine for a team of 5 to 200. A larger list
  (customers, products) needs a server-searched variant later; the props are chosen so it can be
  added beside this one, not instead of it.
- Creating a new option from what was typed (free tags).
- Reordering chips; a single-choice combobox (SelectField stays the native select).

## Anti-goals

- A second way to pick several: the checkbox-per-person pattern is not kept as an alternative.
- Rules written on the field: like the text fields, it carries none (`required`, `@checks` are refused).

## Constraints

- roux-web's gates: 100% coverage and 100% mutation, format, lint, typecheck, build.
- Every exported name in the guides and the skill (`check-guides.mjs`); guides and skill change
  together; the catalog version rises (0.6.0) and the upgrading section says so.
- The list input's rule (`list(id()).min(1).max(50)`) already exists, with its messages shared with Go.

## Approaches

1. **Chakra Combobox, `multiple`, options filtered in the browser** (chosen). Little code of our own,
   accessible, matches SelectField's `options`, good to a few hundred options.
2. **Server-searched, paged choices** (Cable SPA's `InfiniteSelect`). Needed for thousands of options,
   but more work: the field reads a query with `search`, and chips must remember labels of choices
   not on the current page. Deferred; this design leaves room for it.
3. **Checkbox per option** (today's `AssigneesField`). Simple but unusable past a dozen options and
   not a catalog idea worth teaching. Rejected.

James chose approach 1: load the whole list once and filter as you type.

## The surface proof

A surface's options must come from a contract query or lookup (a surface binds only those). Roux The
Day's team today comes from roux's users endpoint, which no contract declares, and `addItem` has no
assignees: adding an item assigns it to whoever adds it.

Decided (James approved the design with this proposal): `addItem` takes `assigneeIds` (`{ "type": "id[]", "max": 50 }`, empty meaning "me", as
today), Roux The Day gains a lookup `assignable` answering `{ people: [{ value, label }] }` (the active
team), and the items list's Add form gains "Assigned to", its options bound to `/assignable/people`.

## Left to the builder

- Prop and type names beyond `MultiSelectField`, `options`, `inactive` (follow SelectField's).
- How the chosen values reach the field when an option is missing from `options` (show the raw value
  as the chip's label, so nothing chosen is hidden).
- Chakra composition details, the empty-search text ("No matches"), and the exact chip styling within
  the theme.

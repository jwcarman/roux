# Conditional text: emptyText as a rule list, formatString and and/or/not in the catalog

Status: approved in conversation (James, 2026-12-06). Fabio's ask 4 ("text from data on surfaces: a bindable page
total, and rule lists or templates for `text` and `emptyText`").

## Why

A list's empty message should fit the state the list is in: "No customers match "bob"" while a search is typed, "No
customers yet" when there are none. Today `emptyText` is fixed text, so an agent can't say that without hand-written
code. Two things are missing:

- a way to choose text by the data's state;
- a way to put data in text.

## Approaches

- **A `choose` function** (`{"@call": "choose", "args": {"cases": [{"when", "then"}], "otherwise"}}`), generic in its
  return type. Rejected:
  - a2ui-chakra already rejected it for the same job (nested calls are harder for a model to write, and the result is
    untyped);
  - it would be a second way to do conditional values in a stack that already has one.
- **A separate roux library of A2UI functions**, with bindings per renderer. Rejected for now. roux has one renderer,
  and something general belongs upstream in A2UI's basic catalog.
- **Chosen: a2ui-chakra's conditional value, a rule list**, the shape `tone` already has and roux apps already use. It
  matches the spec's own `@checks` pattern (a list of a condition and what it yields). Every value inside it is a
  standard A2UI value (a literal, a binding or a function call), resolved by web_core.

## What the spike showed (2026-12-06, throwaway test against web_core 0.17)

- **The binder resolves inside rules.** A prop typed `z.union([z.string(), z.array(rule)])` is scraped as an array of
  `{if: dynamic boolean, then: dynamic value}`, so web_core resolves both the `if` and the `then`:
  - `then` as a path or a formatString works, and follows data updates;
  - `if` built from `and` and `not` works.
- **A bindable prop can't take rules.** A prop typed `z.union([DynamicString, z.array(rule)])` is scraped as a single
  binding, so its rules would arrive unresolved. A prop is either plain text or a rule list, never "bindable text or a
  rule list".
- **Text is never true.** An `if` bound to non-empty text (`"bob"`) is false. web_core treats only `true`, a non-zero
  number and the text `"true"` as true. "The search has text" is `{"@call": "required", "args": {"value": {"@path":
  "/customersArgs/q"}}}`.
- **The functions already run.** roux's surfaces already run every basic-catalog function: a2ui-chakra builds the
  rendering catalog from `basicCatalog.functions`. What's missing is in roux's catalog document (what agents are told)
  and in roux's checks.

## Design

### The rule list

- **Props that take it:** `emptyText` on DataTable, CardList and Calendar becomes `conditional(text)`: fixed text, or a
  list of rules.
- **The shape:** `[{"if": <DynamicBoolean>, "then": <DynamicString>}, ..., {"then": <DynamicString>}]`. The first rule
  whose `if` is true wins.
- **The otherwise is required.** The last rule has only `then`, and only the last rule may lack an `if`. roux's check
  refuses either mistake and names the fix, e.g. *the DataTable's emptyText needs a last rule with only a "then": the
  text shown when no "if" matches*.
- **Wrong keys get the right form named.** `when`, `else` or `otherwise` is refused with: *a rule is {"if", "then"}, and
  the last is {"then"} alone*.
- **Every `then` is held to the prop's type** (the type parameter). The generated `surface.gen.ts` types it, and the Go
  side checks it wherever it reads a surface (`roux new surface` today, `roux check surface` when ask 2 lands).
- **A text path is refused as an `if`.** roux's check refuses an `if` bound straight to a text field, and names the
  `required` form.
- **The components resolve it.** Table, CardList and Calendar call a2ui-chakra's `resolveChoice` on `emptyText`. A plain
  string works exactly as today.

### Functions in roux's catalog document

- **Which functions:** formatString, and, or, not, plus the five form checks already there (required, regex, length,
  numeric, email).
- **Taken from the standard, not re-declared.** Their definitions and implementations come from web_core. The catalog
  document and roux's checks read their argument and return types from those definitions.
- **What stays out:** pluralize, formatNumber, formatCurrency, formatDate and openUrl. roux's column formats already
  cover formatting, and a second way would be a choice an agent has to make.
- **No comparison functions.** The server answers yes-or-no questions (`anyOverdue`), as it already does for `tone`.

### Scaffolding

- **Search lists start right.** When `roux new surface` makes a list page whose query has a search arg, it writes the
  two-rule `emptyText` ("No customers match ${...}" / "No customers yet") instead of fixed text. (My call: the right way
  as the easy way.)

### Docs

- **Guides and skill together:** the surfaces guide, the a2ui-catalog guide and the skill's surfaces card each get the
  rule list, its required otherwise, the text-is-never-true rule, and a formatString example.
- **CHANGELOG** entry.

## Non-goals

- **A rule list on a2ui-chakra's Text `text`.** It is a bindable DynamicString, and the spike shows a prop can't be both
  bindable and a rule list. Text built from data uses formatString. Different text by state uses two Text components with
  `visible`, as A2UI intends.
- **Per-column or per-item `emptyText`** (a column's missing value). It stays fixed text.
- **"A bindable page total"** gets no new prop. PageHeader's `title` is already bindable, and formatString now makes a
  total in text sayable. Revisit if Fabio needs a dedicated place.
- **Proposing anything upstream to A2UI.** Not now.

## Left to the builder

- **Where the Go check lives** while `roux check surface` doesn't exist: `roux new surface`'s reading of kept surfaces,
  or the TypeScript generator alone.
- **How `conditional(T)` enters roux's type language.** Either a new type kind or a2ui-chakra's helper, as long as the
  catalog document carries it and the generator types it.
- **The exact wording of each refusal**, following "errors say what to do".

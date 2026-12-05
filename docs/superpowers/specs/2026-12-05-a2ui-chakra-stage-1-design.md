# Adopting a2ui-chakra and a2ui-surface-schema, stage 1

Status: draft for James's approval. Built on a2ui-chakra 0.4.0 (on npm; installs beside zod 4.6.7, checked): zod as a regular dependency (so it installs beside an
app's zod 4), conditional tones, Card header actions and `dateTime: "instant"` with a provider `timeZone`.

## Why

roux's catalog, its inputs, its money and phone handling and its surface type generator are roux's own today. James
builds two libraries that do the same jobs for any A2UI app: `@jwcarman/a2ui-chakra` (a Chakra catalog with inputs,
money, phone, email and URL, charts) and `@jwcarman/a2ui-surface-schema` (a surface's data model as JSON Schema, typed
by catalog annotations). roux should stand on them: less code in roux, one implementation of each rule, and fixes made
once for every A2UI app. Success is the same 16 example surfaces rendering and typing as they do now, with roux's own
code for those jobs gone.

## Goals

- roux renders the components of its 22 that a2ui-chakra covers with a2ui-chakra's (table below).
- `roux-surface-types` derives types with `surfaceSchema`, from annotations generated from roux's component
  definitions for the components roux keeps, and a2ui-chakra's own annotations for the rest.
- roux's form rules (from the contract) reach a2ui-chakra's inputs through `A2uiFormProvider`.
- Both examples, the template, the guides and the skill use the new names. Every gate green.

## Non-goals (stage 2 and later)

- DataList and Dialog stay roux's. DataList waits for a2ui-chakra's date, dateTime, time, badge, list and boolean
  formats and emptyText, hideWhenEmpty and detail; Dialog waits for a design of close-on-success.
- The paged DataTable, CardList, FilterChips and Calendar stay roux's (no a2ui-chakra equivalent).
- The Go server checking event contexts against surface-schema's `events` schemas.

## Anti-goals

- Two ways to do one thing: no surface may use both `InputField` and `TextField`; roux's old names are removed, not
  aliased.
- A look regression: roux's conventions (buttons sized to their content, a Form's solid Button at the bottom right, a
  Dialog's Cancel) must hold. Visuals are reviewed by James before gates.

## Approaches

1. **All at once** (every component, DataList and Dialog included): blocked on a2ui-chakra formats not yet built.
2. **Two stages** (chosen by James): the components a2ui-chakra already covers now, the rest when it covers them. The
   16 surfaces are checked before and after each stage.
3. **surface-schema only, catalog later**: annotations written for all 23 roux components, most thrown away when
   a2ui-chakra takes them over.

## The mapping

| roux today | Stage 1 | Notes |
| --- | --- | --- |
| Column, Row, Heading, Text | a2ui-chakra's, same names | |
| Card | Card | title bound as today; `tone` → conditional tone; header `actions` → the header placement option (`actionsPlacement: "header"`, name final in 0.4.0) |
| Button | Button | `when` → the shared `visible` |
| Stat | Stat | roux's "a zero stays plain" becomes an explicit rule on a boolean the query answers: `"tone": [{"if": {"@path": "/overdue/any"}, "then": "error"}]` (an `if` path is typed boolean, so it is never the Stat's number); `accent` has no equivalent and becomes `info` or no tone |
| BarChart | BarChart (`@jwcarman/a2ui-chakra-charts`) | money series as today |
| Form | Form | `submit` names the solid Button's id |
| InputField | TextField | `type` text, tel, email, url; date and time move to DateTimeInput |
| NumberField | NumberInput | |
| MoneyField | MoneyInput | `min: 0` wherever the contract's money is non-negative |
| CheckboxField | Checkbox | |
| SelectField | Select | options bound, as today |
| MultiSelectField | CheckboxGroup | |
| DateTimeField | DateTimeInput | `type` date, time or datetime; roux's catalog is built with `dateTime: "instant"` (UTC instants, as roux's moments are) and the provider gets `timeZone` = `ORG_TIME_ZONE` |
| DataTable, CardList, FilterChips, Calendar, DataList, Dialog | roux's, as an extension collection | a2ui-chakra's DataTable, DataList and Dialog are excluded (`excludeComponents`) so the names stay roux's |

## Design

### Catalog

- `createChakraCatalog` builds roux's catalog: the a2ui-chakra families roux uses, minus excluded components, plus one
  extension collection, `roux`, holding roux's kept components and their implementations.
- roux's kept components are still defined with roux's typed builder (`component(...)`). `toA2ui` turns them into the
  extension's `ComponentApi`s and now also writes each one's `com_jwcarman_valueSchema` annotation, generated from its
  definition: `bindable(money)` → the `money` type; a generic's `fieldOf` fields → `fields` with `select` on the
  format; `list(T)` → a `page` container (`{data, pagination}`); row actions → `templates`. Annotations are never
  written by hand.
- The catalog id stays `CATALOG_ID`; `CATALOG_VERSION` moves to 0.15.0.

### Surface types

- `roux-surface-types` keeps its name, its `*.surface.gen.ts` output and `--check`. Its inside becomes:
  `surfaceSchema(catalog.document, surface.components)`, then JSON Schema → TypeScript.
- The TypeScript step is roux's own small renderer (the schemas it meets are a narrow subset: objects, arrays,
  nullable leaves, the named `Money`, `IsoDate` and `Pagination` types by `title`). No new dependency.
- What a binding supplies is surface-schema's `populate`; each event's context is its `events` entry. A path only an
  input edits becomes optional in the data the server sends. Bindings that relied on it being required fail to compile,
  naming the path.
- A draft's `version` (typed today by a special rule): typed by an annotation on the drafts roux writes, not by a rule.
- A query whose answer feeds a conditional tone answers the boolean it needs (`any`, `overdue`), so the dashboard's
  summaries gain those fields on the Go side.
- Any `unresolved` path or surface-schema `problem` fails generation, naming the path and the component, so a surface
  is never typed `unknown` silently.
- `surfaceTypes.test.ts`'s 69 cases are kept, pointed at the new path: they are the parity proof.

### Forms

- roux's `FormRules` (rules from the contract) are served through `A2uiFormProvider`: `rulesFor(path)` gives each
  field's `required`, `maxLength` and `validate`; the server's field errors go in `errors`, dropped by `clearError`.
- a2ui-chakra's inputs write typed values (Money, numbers, E.164 phones, ISO dates), so the draft holds what the
  command sends. roux's text-to-value rules (`money()` reading "150.50") become checks on values, and `HELD` in
  `drafts.ts` (record value → the text a field holds) goes.
- `checkForms` (a Form's fields line up with its command's input) stays, reading the new component names.
- Message order is a2ui-chakra's: host error, parse error, host `validate`, built-in message, `@checks`.

### Scaffolding, template and docs

- `roux new surface` (Go, `internal/scaffold`) writes the new names, `MoneyInput` with `min: 0`, and Form `submit`.
- The template, both examples' 16 surfaces, the guides (`a2ui-catalog.md`, `forms.md`, `money.md`, `surfaces.md`,
  `adding-a-primitive.md`) and the skill's cards change together; `check-guides.mjs` and `check-recipe.sh` prove them.
- The upgrading guide and card list each rename (the release's upgrading section).

## Calls made in writing this (for James to check)

- **Dialog hosting an a2ui-chakra Form.** `A2uiFormProvider` wraps the whole surface, fed by roux's `FormRules`, so
  a Form inside roux's Dialog gets its rules and the server's errors like any other. roux's Dialog keeps adding its
  Cancel and closing on success, outside the Form; the Form's `submit` names its solid Button.
- **A draft's `version`.** surface-schema annotates bindings, not data paths, so the generator keeps one roux rule
  after `surfaceSchema`: `version` beside a draft's fields is a number. No change to surface-schema.
- **What counts as parity.** The 16 example surfaces' `*.surface.gen.ts` are diffed before and after. The one
  intended difference is a path only an input edits becoming optional; every other difference is a regression to fix.
  Test cases change only for that difference. James reviews the diff.
- **The wire to Go is unchanged.** Today roux turns field text into typed values before sending; with a2ui-chakra the
  draft already holds them. Commands and `contracts/messages.json` do not change (only the booleans conditional tones
  read, under Surface types). Phones arrive as E.164,
  which the server already accepts. roux's rule `kind` metadata stays for `checkForms`; parse messages become
  a2ui-chakra's (the same words: "Must be an amount").
- **Tones.** roux takes a2ui-chakra's vocabulary everywhere, its kept components included: `danger` becomes `error`.
  One word per idea. A tone that depends on a value is a2ui-chakra's conditional tone, never a roux rule.
- **roux's extension schemas** are built with the `zod3` alias, as a2ui-chakra 0.4.0 asks.
- **Component count.** `PRIMITIVES` has 22, not 23.
- **Catalog version.** Nothing outside roux-web reads `CATALOG_VERSION`; it moves to 0.15.0 with the skill's mention.
- **a2ui-chakra 0.4.0 is out** and resolves beside the app's zod 4.6.7, with zod 3.25.76 nested under it and A2UI. surface-schema 0.4.0 is on npm (its package.json
  reads 0.0.0 because releases are versioned by tag).

## Constraints

- a2ui-chakra ^0.4.0, a2ui-chakra-charts to match, a2ui-surface-schema ^0.4.0, A2UI 0.17.
- roux keeps zod 4 for forms and the `zod3` alias for catalog code.
- Gates: `make check`, roux-web's six (mutation 100%), the template's and examples' front ends, both e2e suites,
  `check-guides`, `check-recipe`.

## Left to the builder

- The order of the work, provided the 16 surfaces' generated types are compared before and after the type generator
  changes, before the components change.
- How the JSON Schema → TypeScript renderer is structured.

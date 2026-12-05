# a2ui-chakra stage 1 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** roux-web renders 16 of its 22 components with a2ui-chakra 0.4.0's and types every surface with
a2ui-surface-schema 0.4.0, the examples, template, scaffold, guides and skill following.

**Architecture:** Types first, components second. `roux-surface-types` moves onto `surfaceSchema` over roux's
current catalog (annotations generated from roux's component definitions) and must reproduce today's 16 generated
files bar one intended difference. Then the catalog is built by `defineChakraCatalog` with roux's six kept components
as an extension collection, forms reach a2ui-chakra's inputs through `A2uiFormProvider`, and the surfaces, scaffold
and docs follow.

**Tech Stack:** TypeScript, React 19, Chakra UI 3, `@a2ui/react`/`@a2ui/web_core` 0.17, `@jwcarman/a2ui-chakra`
0.4.0, `@jwcarman/a2ui-chakra-charts` 0.4.0, `@jwcarman/a2ui-surface-schema` 0.4.0, zod 4 (forms) and the `zod3`
alias (catalog), Vitest, Stryker, Playwright; Go for the scaffold and the dashboard queries.

**Spec:** `docs/superpowers/specs/2026-12-05-a2ui-chakra-stage-1-design.md`

## Global Constraints

- a2ui-chakra ^0.4.0, a2ui-chakra-charts ^0.4.0, a2ui-surface-schema ^0.4.0, A2UI 0.17.
- roux keeps zod 4 for forms and the `zod3` alias for catalog code; roux's extension schemas are built with `zod3`.
- Old component names are removed, not aliased: `InputField`, `NumberField`, `MoneyField`, `CheckboxField`,
  `SelectField`, `MultiSelectField`, `DateTimeField` do not exist in any surface, scaffold, guide or card afterwards.
- Tones use a2ui-chakra's vocabulary everywhere (`neutral`, `info`, `success`, `warning`, `error`); `danger` and
  `accent` are gone. A tone that depends on data is a2ui-chakra's conditional tone on a boolean path.
- `CATALOG_ID` unchanged; `CATALOG_VERSION` = `"0.15.0"`.
- Annotations are generated from component definitions, never written by hand.
- Any `unresolved` path or surface-schema `problem` fails `roux-surface-types`, naming the path and component.
- No `//nolint`, `eslint-disable`, star imports or license headers. Tests deterministic.
- Gates: `make check`; roux-web `format:check`, `lint`, `typecheck`, `coverage`, `build`, `mutate` (100%); the
  template's and both examples' front ends; both e2e suites; `check-guides.mjs`; `check-recipe.sh` (never while
  mutation runs).
- Visual tweaks: screenshots to James and wait, before gates (Task 8).

## Review Focus

1. A new record's MoneyInput (bound value null): it must take the organization's currency from the provider, so its
   first typed amount is `{minorUnits, currency: ORG_CURRENCY}`. Test in Task 6.
2. A server field error after a refused submit inside a roux Dialog: it must show under the input whose `value` is
   bound to that input's path, and clear when that input is edited. Test in Task 6.
3. A surface using an a2ui-chakra component roux leaves out (`Accordion`): `roux-surface-types` must fail naming the
   component and the catalog, not type it `{}`. Test in Task 4.
4. A DateTimeInput when the organization's zone differs from the browser's (org `America/New_York`, browser UTC):
   it shows and reads the org's wall time and writes the UTC instant. Test in Task 6.
5. A phone typed `614-555-0142` in a draft: the command receives `+16145550142`, and roux's `phone()` rule accepts
   the E.164 value. Test in Task 6.

---

## File Structure

- `web/roux-web/src/a2ui/annotations.ts` (new): a component definition → its `com_jwcarman_valueSchema` extension;
  the catalog-level value types (`money`, `page`).
- `web/roux-web/src/a2ui/schemaTypes.ts` (new): JSON Schema (the subset surface-schema emits) → TypeScript text.
- `web/roux-web/src/a2ui/surfaceTypes.ts` (rewritten): surface → `surfaceSchema` → TypeScript, plus the draft
  `version` rule.
- `web/roux-web/src/a2ui/translate.ts`: writes annotations into each API's metadata and the document's types.
- `web/roux-web/src/a2ui/primitives.ts`: the six kept components; the catalog built with `defineChakraCatalog`.
- `web/roux-web/src/surface/components/*`: moved components' implementations deleted; the renderer catalog from
  `createChakraCatalog`.
- `web/roux-web/src/surface/Surface.tsx`, `formRules.tsx`, `forms.ts`, `drafts.ts`: providers, rules by path, the new
  field names, drafts holding typed values.
- `examples/*/frontend/src/**/*.surface.json`, bindings, `template/`, `internal/scaffold/*.go`, dashboard queries in
  `examples/plumbing/internal/`, docs and skill cards.

---

### Task 1: Dependencies

**Files:**
- Modify: `web/roux-web/package.json`, `web/package-lock.json`, `template/frontend/package.json`,
  `examples/roux-the-day/frontend/package.json`, `examples/plumbing/frontend/package.json` and their lockfiles

**Interfaces:**
- Produces: `@jwcarman/a2ui-chakra`, `@jwcarman/a2ui-chakra-charts`, `@jwcarman/a2ui-surface-schema` importable from
  roux-web.

- [ ] **Step 1:** In roux-web add `@jwcarman/a2ui-chakra` `^0.4.0` and `@jwcarman/a2ui-chakra-charts` `^0.4.0` as
  `dependencies` (apps reach them through roux-web) and `@jwcarman/a2ui-surface-schema` `^0.4.0` as a dependency
  (the `roux-surface-types` bin uses it). Pin exact versions in `devDependencies` as roux-web does for its others.
- [ ] **Step 2:** `npm install` in `web/`, then in the template and both examples.
  Expected: no ERESOLVE; `npm ls zod` shows 4.6.7 at the root and 3.25.76 nested under a2ui-chakra, charts and
  `@a2ui/*`.
- [ ] **Step 3:** roux-web `npm run typecheck && npm run build`. Expected: PASS (nothing imports them yet).
- [ ] **Step 4: Commit** `Add a2ui-chakra, its charts and a2ui-surface-schema to roux-web`.

### Task 2: Annotations generated from component definitions

**Files:**
- Create: `web/roux-web/src/a2ui/annotations.ts`, `web/roux-web/src/a2ui/annotations.test.ts`
- Modify: `web/roux-web/src/a2ui/translate.ts` (metadata on each API; the document's value types),
  `web/roux-web/src/a2ui/translate.test.ts`

**Interfaces:**
- Produces:
  - `valueSchemaOf(def: ComponentDef): ComponentExtension | undefined` (type from `@jwcarman/a2ui-surface-schema`):
    `binds` for every `bindable` prop, `templates` where a component repeats children over another prop's records.
  - `ROUX_VALUE_TYPES: Record<string, JsonSchema>`: `money` (`title: "Money"`, `{minorUnits: integer, currency:
    string}`, both required), `page` (`{data: {type: "array", items: {"$record": true}}, pagination: {title:
    "Pagination", ...}}`, both required), `date` with `title: "IsoDate"`.
  - `toA2ui` output: each `ComponentApi.metadata.extensions.com_jwcarman_valueSchema` = `valueSchemaOf(def)`;
    `document.metadata.extensions.com_jwcarman_valueSchema = {version: "1", types: ROUX_VALUE_TYPES}` beside the
    existing `roux` extension.

Mapping from roux's builder to the extension (one test each):

| roux definition | annotation |
| --- | --- |
| `bindable(text)` / `email` / `url` / `phone` / `id` / `time` | `{type: "text"}` etc., by the scalar's name |
| `bindable(date)` | `{type: "date"}` (titled `IsoDate`) |
| `bindable(money)` | `{type: "money"}` |
| `nullable(x)` | `nullable: true` |
| an input's `value` (component takes `checks()`) | `mode: "readWrite"` |
| `bindable(param)` with a sibling literal `format` (Stat) | `select: "/format"`, `cases` from the format's types, `default` |
| `bindable(list(T))` with `fieldOf(T)` in literal arrays | `container: "page"`, `fields` from each `fieldOf` pointer (`/columns/*/field`), `select` on the sibling `format` pointer, `nullable: true` |
| `bindable(array(T))` / `bindable(T)` (record) | `container: "array"` / `"one"` with the same `fields` |
| `fieldOf(T, boolean)` (`when`) | field with `type: "boolean"` |
| `map(fieldOf(T))` (an action's `context`, a link's `params`) | field `"/actions/*/context/*"` with no type |
| `bindable(options(...))` | `{type: {array: {object: value, label}}}` as a JSON Schema fragment |

- [ ] **Step 1: Write the failing tests** in `annotations.test.ts`, one per row above, on the real definitions:
  `valueSchemaOf(DataTable)` deep-equals the annotation with `rows: {container: "page", fields: [{name:
  "/columns/*/field", select: "/columns/*/format", cases: {money: "money", date: "date", number: "number", list:
  "textList", boolean: "boolean"}, default: "text", nullable: true}, {name: "/actions/*/when", type: "boolean"},
  {name: "/actions/*/context/*"}]}` and `pageIndex: {type: "integer", mode: "readWrite"}`; `valueSchemaOf(MoneyField)`
  has `value: {type: "money", mode: "readWrite"}`; `valueSchemaOf(Column)` is `undefined`.
- [ ] **Step 2:** Run `npx vitest run src/a2ui/annotations.test.ts`. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement `annotations.ts`; wire it into `toA2ui`.
- [ ] **Step 4:** Add to `translate.test.ts`: every API of `rouxCatalog` whose def has a bindable prop carries
  metadata that validates against surface-schema's `schema/value-schema.schema.json` (import the JSON from the
  package). Run the a2ui tests. Expected: PASS.
- [ ] **Step 5: Commit** `Generate each roux component's valueSchema annotation from its definition`.

### Task 3: JSON Schema to TypeScript

**Files:**
- Create: `web/roux-web/src/a2ui/schemaTypes.ts`, `web/roux-web/src/a2ui/schemaTypes.test.ts`

**Interfaces:**
- Produces: `typeOf(schema: JsonSchema, indent: string): string` and `declaration(name: string, schema: JsonSchema):
  string` (`export type <name> = ...;`). Reads only: `type` (string, number, integer → `number`, boolean, object,
  array, `null` and type arrays → unions), `properties` + `required` (missing → `?:`), `items`, `enum` (string
  literal union), `const`, `anyOf`/`oneOf` (union), `{}` → `unknown`, and `title` in `{Money, IsoDate, Pagination}`
  → that name. Anything else throws `Error("roux-surface-types can't write <keyword> as TypeScript")`.

- [ ] **Step 1: Write the failing tests:** `{type: ["string", "null"]}` → `string | null`; an object with
  `required: ["a"]` → `{ a: string; b?: number }`, keys in schema order; `{title: "Money", ...}` → `Money`; a nested
  array of objects; `{enum: ["ASC", "DESC"]}` → `"ASC" | "DESC"`; `{not: {}}` throws naming `not`; output matches
  today's `render` indentation (two spaces, `;` after each field).
- [ ] **Step 2:** Run `npx vitest run src/a2ui/schemaTypes.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5: Commit** `Write a surface schema's JSON Schema as TypeScript`.

### Task 4: `roux-surface-types` on surface-schema

**Files:**
- Modify: `web/roux-web/src/a2ui/surfaceTypes.ts` (rewrite), `web/roux-web/src/a2ui/surfaceTypes.test.ts`,
  `web/roux-web/src/a2ui/surfaceTypesCli.ts`
- Regenerate: `examples/*/frontend/src/**/*.surface.gen.ts`

**Interfaces:**
- Consumes: Task 2's annotated `rouxCatalog.document`; Task 3's `declaration`.
- Produces: `surfaceTypes(surface: SurfaceJson, catalog: CatalogDocument): string`, same output names as today
  (the data type and one type per event, as the bindings import them). The CLI passes `rouxCatalog.document`.

Rules the rewrite keeps or adds:
- Data = `populate`; each event's context = `events[name]`.
- A key `version` beside a draft's fields whose path surface-schema leaves unresolved is `number` (today's
  `versionBeside`), applied before the unresolved check.
- Any other `unresolved` path throws `Error("<surface id>: <path> has no type: nothing in the catalog says what it
  holds (bound by <component id>)")`; any problem throws its `code` and message. `SurfaceSchemaError` is caught and
  rethrown in that form.
- Output stays deterministic (schema property order is first use).

- [ ] **Step 1: Record the before:** copy the 16 current `*.surface.gen.ts` into
  `/private/tmp/.../scratchpad/gen-before/` (the scratchpad; not committed).
- [ ] **Step 2:** Point `surfaceTypes.test.ts`'s 69 cases at the new signature (`rouxCatalog.document` instead of
  `PRIMITIVES`); add the Review Focus 3 test: a surface with `{"component": "Accordion"}` throws naming `Accordion`;
  and a test that an unresolved path throws naming path and component. Run. Expected: FAIL.
- [ ] **Step 3:** Rewrite `surfaceTypes.ts` on `surfaceSchema` + `declaration`.
- [ ] **Step 4:** Run the a2ui tests. Expected: PASS, except cases whose only difference is a path only an input
  edits becoming optional: update those expectations, each with a one-line comment naming that reason. Any other
  difference is a bug in Steps 3 or in Task 2, not an expectation to change.
- [ ] **Step 5:** `npm run surfaces` in both examples; `diff -r` against `gen-before`; write the diff to the
  scratchpad and send it to James (SendUserFile). **Checkpoint: wait for James's yes before Task 5.** Then the
  examples' `typecheck`; fix bindings only for the intended difference.
- [ ] **Step 6: Commit** `Type surfaces with a2ui-surface-schema`.

### Task 5: The catalog on a2ui-chakra

**Files:**
- Modify: `web/roux-web/src/a2ui/primitives.ts`, `translate.ts`, their tests; `web/roux-web/src/a2ui/index.ts`
- Modify: `web/roux-web/src/surface/components/index.ts`, `layout.tsx`, `form.tsx`, `chart.tsx` and tests (delete
  the moved components' implementations and tests); `data.tsx`, `calendar.tsx`, `dialog.tsx` (tones)

**Interfaces:**
- Produces:
  - `PRIMITIVES`: `DataTable`, `CardList`, `DataList`, `FilterChips`, `Calendar`, `Dialog` only; every `tone`
    `oneOf` is `["neutral", "info", "success", "warning", "error"]`.
  - `rouxCatalog.definition: ChakraCatalogDefinition` = `defineChakraCatalog({id: CATALOG_ID, dateTime: "instant",
    excludeComponents: [<every a2ui-chakra component not in the mapping, plus DataTable, DataList, Dialog>],
    extensions: [charts limited to BarChart, {name: "roux", apis: <toA2ui(PRIMITIVES).componentApis>, instructions:
    <roux's component descriptions>}]})`. Families whose every component is excluded drop out by themselves.
  - `rouxCatalog.document`: `definition.catalog.toJson()` plus the `com_jwcarman_valueSchema` types and the `roux`
    extension, as Task 2 wrote them.
  - `surfaceComponents` = `createChakraCatalog(rouxCatalog.definition, [{name: "roux", implementations: [...roux's
    six]}, chartsUi])`.
  - `CATALOG_VERSION = "0.15.0"`.
- The a2ui-chakra components roux includes: Column, Row, Heading, Text, Card, Button, Stat, Form, TextField,
  NumberInput, MoneyInput, Checkbox, Select, CheckboxGroup, DateTimeInput (and BarChart from charts).

- [ ] **Step 1: Write the failing tests** in `primitives.test.ts`: the catalog document's component names are exactly
  the 16 above plus the six kept (sorted list); `CATALOG_VERSION` is `"0.15.0"`; no component schema in the document
  accepts `"danger"` as a tone; `defineChakraCatalog` is called with `dateTime: "instant"` (the DateTimeInput API in
  the document describes a date-time instant).
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3:** Implement; delete the moved implementations and their tests; keep `CloseDialogContext`,
  `defineComponent`, `formatValue` for the six kept components.
- [ ] **Step 4:** roux-web `typecheck`, `lint`, a2ui and surface component tests. Expected: PASS. `Surface.test.tsx`
  failures that name moved components are Task 6's and Task 7's; note them, don't fix them here.
- [ ] **Step 5: Commit** `Build roux's catalog with a2ui-chakra, keeping roux's six components as an extension`.

### Task 6: Providers and forms

**Files:**
- Modify: `web/roux-web/src/surface/Surface.tsx`, `formRules.tsx`, `forms.ts`, `drafts.ts`, `values.ts` and their
  tests; `web/roux-web/src/surface/testSurface.tsx`

**Interfaces:**
- Consumes: Task 5's catalog.
- Produces:
  - `<Surface>` renders `<A2uiChakraProvider system={roux's system} locale={org.locale} timeZone={org.timeZone}
    currency={org.currency ?? "USD"}>` and `<A2uiFormProvider rulesFor errors clearError>` around `A2uiSurface`.
  - `FormRules` keyed by absolute path (was component id): `rulesFor(path): FieldRules | undefined`,
    `errors: Record<string, string>`, `clearError(path)`. `formRulesOf` maps each Form field's bound path to its
    input's rule.
  - `validate(value)`: the field's roux rule run on the value as text, through one adapter
    `asText(kind, value)` (Money → `moneyInputOf`, number → `numberInputOf`, time → `timeInputOf`, others as they
    are), so page forms and surfaces share every rule and message.
  - `forms.ts` `FIELDS`: `TextField`, `Select` (text kinds), `CheckboxGroup` (list), `NumberInput` (number),
    `Checkbox` (boolean), `MoneyInput` (money), `DateTimeInput` (moment, and date/time by its `type`). A Form's
    submit is the Button its `submit` prop names; `checkForms` refuses a Form without one, naming the Form.
  - `drafts.ts`: `HELD` deleted; a draft copies its record's values as they are.

- [ ] **Step 1: Write the failing tests** (`Surface.draft.test.tsx`, `formRules.test.ts`, `forms.test.ts`), one per
  Review Focus line 1, 2, 4, 5:
  - a new-record Form's MoneyInput, typed `150`, submits `{minorUnits: 15000, currency: "USD"}` with org currency USD;
  - a refused submit's field error for input `email` shows under the TextField bound to `/draft/email` inside a
    Dialog, and is gone after one keystroke;
  - with org `America/New_York` and `TZ=UTC`, a DateTimeInput bound to `2026-11-30T14:30:00.000Z` shows `09:30`,
    and typing `10:00` writes `2026-11-30T15:00:00.000Z`;
  - a TextField `type: "tel"` typed `614-555-0142` submits `+16145550142`;
  - `checkForms` refuses a Form whose `submit` names no Button inside it, with the Form's id in the message.
- [ ] **Step 2:** Run the surface tests. Expected: FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run all roux-web tests. Expected: PASS.
- [ ] **Step 5: Commit** `Give a2ui-chakra's inputs roux's rules and the server's errors, by path`.

### Task 7: Surfaces, bindings, dashboard booleans, template and scaffold

**Files:**
- Modify: all 16 `examples/*/frontend/src/**/*.surface.json` and their bindings and tests; the template's surfaces
  if any; `examples/plumbing/internal/<dashboard summary queries>` (+ Go tests);
  `internal/scaffold/{kinds,list,record,scaffold,forms}.go` and tests; e2e specs that name old components

**Interfaces:**
- Consumes: Tasks 4–6.
- Produces: surfaces in the new vocabulary; `roux new surface` writing it.

Per surface: old name → new name and props per the spec's mapping table; Form gets `submit`; Button and Dialog
`when` → `visible` (Button) / unchanged (roux's Dialog keeps `when`); every `danger` → `error`; Stat `tone` on a count
→ `[{"if": {"@path": "<summary>/<boolean>"}, "then": "error"}]`; `accent` → `info`; MoneyInput `min: 0` where the
command's money input is non-negative (all four in Plumbing); Card actions beside the title → `actionsPlacement:
"header"`.

- [ ] **Step 1:** Go first (TDD): dashboard summary query tests assert the new booleans (e.g. `overdue.any` is
  `true` with one overdue invoice, `false` with none); scaffold golden tests expect `TextField`, `MoneyInput` with
  `min: 0`, Form `submit`. Run `go test ./...` (with `pool_max_conns=4`). Expected: FAIL.
- [ ] **Step 2:** Implement the Go side. Run. Expected: PASS.
- [ ] **Step 3:** Rewrite the surfaces; `npm run surfaces`; fix bindings.
- [ ] **Step 4:** Each example: `format:check`, `lint`, `typecheck`, `coverage`, `build`; `make check`. Expected:
  PASS.
- [ ] **Step 5: Commit** `Move the examples, template and scaffold to roux's new catalog`.

### Task 8: Visual review

- [ ] **Step 1:** Run Plumbing (`make dev`, roux-web built, `.vite/deps` cleared) and screenshot at 1280×720 and
  375×812: dashboard, customers list, customer (with its Properties Card and New property Dialog), estimate, invoice
  (payment Dialog with MoneyInput), job (schedule Dialog with DateTimeInput). Roux The Day: items and week.
- [ ] **Step 2:** Send them to James (SendUserFile) naming what to check: buttons sized to content, Form's solid
  Button bottom right, Dialog Cancel, Card header actions, Stat tones, money and phone display. **Checkpoint: wait for
  James.** Apply his changes; repeat.

### Task 9: Docs, skill, changelog, gates

**Files:**
- Modify: `docs/guides/{a2ui-catalog,forms,money,surfaces,adding-a-primitive,upgrading}.md`;
  `plugins/roux/skills/roux/references/{a2ui-catalog,forms,money,upgrading,surfaces}.md` and any card naming old
  components; `CHANGELOG.md` (Unreleased); `plugins/roux/scripts/check-recipe*` fixtures

- [ ] **Step 1:** Guides and cards together: the new names, the conditional tone, `actionsPlacement`, MoneyInput
  `min`, the provider's zone and currency, which components are roux's and which a2ui-chakra's. The upgrading
  section lists every rename (old → new) and the tone change.
- [ ] **Step 2:** `node plugins/roux/scripts/check-guides.mjs` then `bash plugins/roux/scripts/check-recipe.sh`.
  Expected: ok.
- [ ] **Step 3:** All gates from Global Constraints, then both e2e suites (Plumbing's Postgres stopped before Roux
  The Day's, as they share 5432). Expected: all green; mutation 100%.
- [ ] **Step 4: Commit** `Document roux's catalog on a2ui-chakra`; push to main.

# MultiSelectField Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A pick-several input (chips and search) that works by being placed in a Form, as a roux-web form field and a catalog primitive, proven on Roux The Day's Item page and its Add form.

**Architecture:** One React control, `MultiSelectField`, on Chakra's `Combobox` with `multiple`, in roux-web's form layer (TanStack field context, `FormField` frame, rule from `rulesOfField`). The catalog primitive of the same name renders that control through the surface bridge, which learns to carry a list value; `checkForms` matches each field kind to the input kinds it can fill. Roux The Day replaces its hand-written `AssigneesField` with it and adds assignees to `addItem`, its options from a new `assignable` lookup.

**Tech Stack:** TypeScript, React 19, Chakra UI 3.38 (`Combobox`, `createListCollection`), TanStack Form, Zod 4, Vitest, Stryker; Go (roux-the-day's contract, `users.ActiveMembers`).

**Spec:** `docs/superpowers/specs/2026-11-30-multi-select-field-design.md`

## Global Constraints

- roux-web gates: `format:check`, `lint`, `typecheck`, `coverage` (100%), `build`, `mutate` (100%; `npx stryker run --incremental --mutate <files>`, never a fresh full run).
- Roux The Day gates: front end `format:check`, `lint`, `coverage`, `build`; `make check` in its directory; e2e (`make e2e`).
- Never suppress a warning (no `eslint-disable`, no `//nolint`); no star imports; no license headers.
- Every exported name is in the guides and the skill (`node plugins/roux/scripts/check-guides.mjs`); guides and skill change together; `bash plugins/roux/scripts/check-recipe.sh` passes.
- Names: `MultiSelectField` (React field and catalog primitive), `MultiSelectOption` (`{ value: string; label: string; inactive?: boolean }`), `MultiSelectFieldProps`. `CATALOG_VERSION` becomes `0.6.0`.
- Messages are the rules' own (`Must not be empty`, `Must be at most 50`); the field writes none of its own except the empty-search text `No matches`.
- Options are the whole list, filtered in the browser; no server search, no free-typed options.
- Push to `main`; no PRs. Commit trailer:
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_014GnzDLUTbVCwzDEDXEay5A`.

## Review Focus

1. Text typed into the search and left (blur, or a submit) without choosing: the value is unchanged and the typed text is cleared, never added as a choice (Task 1 test `typedTextThatIsNotChosenIsDropped`).
2. A chosen value missing from `options` (a person removed from the team after the page loaded): its chip shows the raw value and can be removed; nothing chosen is hidden or dropped (Task 1 test `aChosenValueWithNoOptionShowsItsValue`).
3. At `max` choices the list offers no more, and removing a chip offers them again (Task 1 test `atItsMaxItOffersNoMore`).
4. A surface's Add form after a successful save: `{ reset: d.draft }` empties the list, and the field shows no chips and no "Must not be empty" (Task 2 test `aResetEmptiesTheChipsWithoutAMessage`).
5. Keyboard only: Tab to the field, type, arrow down, Enter chooses; each chip's remove button is reachable and named `Remove <label>` (Task 1 test `choosesAndRemovesByKeyboard`).

---

### Task 1: The roux-web field

**Files:**
- Create: `web/roux-web/src/form/fields/MultiSelectField.tsx`, `web/roux-web/src/form/fields/MultiSelectField.test.tsx`
- Modify: `web/roux-web/src/form/rules.ts` (`FieldRule.maxItems`, set by `listOf`), `web/roux-web/src/form/rules.test.ts`, `web/roux-web/src/form/form.ts` (`fieldComponents`), `web/roux-web/src/form/index.ts` (exports)

**Interfaces:**
- Produces: `MultiSelectField(props: MultiSelectFieldProps)`, a TanStack field component used as `<form.AppField name="assigneeIds">{(f) => <f.MultiSelectField label="Assigned to" options={...} />}</form.AppField>`; its field value is `string[]`.
- Produces: `type MultiSelectOption = { value: string; label: string; inactive?: boolean }`; `type MultiSelectFieldProps = Omit<FormFieldProps, "children"> & { options: readonly MultiSelectOption[]; placeholder?: string; maxItems?: number }`.
- Produces: `FieldRule.maxItems?: number`, the list's `max` (`list(id()).max(50)` → `{ kind: "list", required: false, maxItems: 50 }`). `required` and `maxItems` default from `rulesOfField(field.form, field.name)` when the props leave them out, as `FormField` does for `required`.

- [ ] **Step 1: Write the failing tests** in `MultiSelectField.test.tsx`, rendering it in a `useSchemaForm` whose schema is `z.object({ assigneeIds: list(id()).min(1).max(2) })`, options `Ann Lee`, `Bo Park`, `Cara Diaz`, and `{ value: "d", label: "Dev Shah", inactive: true }`:
  - `showsEachChoiceAsAChip`: starting value `["a"]` shows a chip `Ann Lee` with a button `Remove Ann Lee`.
  - `filtersAsYouType`: typing `bo` lists `Bo Park` only; choosing it adds the chip and the value is `["a", "b"]`.
  - `doesNotOfferWhatIsChosenOrInactive`: open the list: `Ann Lee` (chosen) and `Dev Shah` (inactive) are not options.
  - `anInactiveChoiceShowsAndCanBeRemoved`: value `["d"]` shows the chip `Dev Shah (deactivated)`; removing it gives `[]`.
  - `atItsMaxItOffersNoMore` (Review Focus 3): with two chosen (the max), opening lists no options; removing one lists them again.
  - `typedTextThatIsNotChosenIsDropped` (Review Focus 1): type `zz`, Tab away: value unchanged, the input is empty.
  - `aChosenValueWithNoOptionShowsItsValue` (Review Focus 2): value `["gone"]` shows the chip `gone`, removable.
  - `choosesAndRemovesByKeyboard` (Review Focus 5): Tab in, type `ca`, ArrowDown, Enter → `Cara Diaz` chosen; Tab to `Remove Cara Diaz`, Enter → removed.
  - `showsTheRuleAndItsMessage`: the label has the required indicator (min 1); removing every chip and blurring shows `Must not be empty`.
  - In `rules.test.ts`: `fieldRules.get(list(id()).max(50))` equals `{ kind: "list", required: false, maxItems: 50 }`, and `list(id()).min(1)` has no `maxItems`.
- [ ] **Step 2: Run them to watch them fail.** Run: `cd web/roux-web && npx vitest run src/form/fields/MultiSelectField.test.tsx src/form/rules.test.ts`. Expected: FAIL (module not found; `maxItems` missing).
- [ ] **Step 3: Implement.** `maxItems` in `listOf`'s meta (only when `max` is set). `MultiSelectField` in a `FormField` frame (label, required indicator, message line), Chakra `Combobox.Root` with `multiple`, `collection` from `createListCollection` over the options that are neither chosen nor inactive and match the typed text (case-insensitive `includes` on the label), none once `value.length >= maxItems`; chips (`Tag` or `Combobox`'s own) for each chosen value, labelled from its option (`<label> (deactivated)` when inactive, the raw value when there is none), each with a remove button `aria-label="Remove <label>"`; `inputValue` cleared on choose and on blur; `onBlur` calls `field.handleBlur`. Add it to `fieldComponents` and export it and its types from `form/index.ts`.
- [ ] **Step 4: Run the tests to watch them pass,** then the roux-web gates (Global Constraints) with `--mutate src/form/fields/MultiSelectField.tsx,src/form/rules.ts`. Expected: all PASS, mutation 100%.
- [ ] **Step 5: Commit** `Form: MultiSelectField, pick several with chips and search`.

### Task 2: The catalog primitive

**Files:**
- Modify: `web/roux-web/src/a2ui/primitives.ts` (the `MultiSelectField` definition, `CATALOG_VERSION` `0.6.0`), `web/roux-web/src/surface/components/form.tsx` (the bridge carries a list; the component), `web/roux-web/src/surface/forms.ts` (field kinds), and their tests: `a2ui/primitives.test.ts`, `surface/components/form.test.tsx`, `surface/forms.test.ts`, `surface/Surface.test.tsx`; the testdata surface and contract if a test needs a list input (`surface/testdata/items.contract.ts`: `addItem` gains `assigneeIds: list(id()).max(50)`, optional by its `min` of 0).

**Interfaces:**
- Consumes: Task 1's `MultiSelectField` and `MultiSelectOption`.
- Produces: catalog component `MultiSelectField` with props `label` (bindable text), `value` (bindable `array(text)`: the data model holds `string[]`), `options` (bindable `options(text)`), `placeholder` (optional literal text), `helperText` (optional bindable text). Description: "A labelled pick-several field: a search box, each choice a chip, bound to a data-model path holding a list. options is a list of {value, label} (literal, or bound to a list in the data). Must be inside a Form; its rules are its command input's, a list's."
- Decided: the catalog's `options` stay `{value, label}` (`options(text)`, as SelectField's): `inactive` is the React field's only, since a surface fills options from a lookup of choosable people and has no saved record whose departed people must stay visible. A surface value no option names shows as its raw value (Task 1).
- Produces: in `forms.ts`, `FIELDS` becomes a map from component to the rule kinds it fills: `InputField` and `SelectField` → `text`, `date`, `time`, `choice`; `MultiSelectField` → `list`. Refusals (exact):
  - `InputField "x": addItem's "assigneeIds" is a list, which a field's text can't fill; draw a MultiSelectField for it`
  - `MultiSelectField "x": addItem's "title" is text, which a MultiSelectField can't fill; it sends a list (id[] in the contract)` (`a date`, `a time`, `a choice` for the others)
  - other kinds keep today's message.
- Produces: the bridge (`BridgeField`, `FieldSync`, `writeBack`) carries `string` or `string[]`: values compare by content (`JSON.stringify`), and an empty value is `""` or `[]` (a reset from outside restarts the field fresh).

- [ ] **Step 1: Write the failing tests.**
  - `forms.test.ts`: a `MultiSelectField` sent as `assigneeIds` passes; the two refusals above, word for word.
  - `form.test.tsx`: a `MultiSelectField` bound to `/draft/assigneeIds` with literal options shows the chips the data model holds; choosing writes `["a","b"]` to the data model; the data model changing to `["c"]` shows `Cara Diaz` only.
  - `Surface.test.tsx`: `aResetEmptiesTheChipsWithoutAMessage` (Review Focus 4): after a successful submit with `{ reset: d.draft }`, no chips and no `Must not be empty`; and a submit with `assigneeIds` empty while the rule's `min` is 1 sends nothing and shows `Must not be empty` under the field.
  - `primitives.test.ts`: the catalog lists `MultiSelectField` with those props; `CATALOG_VERSION` is `0.6.0`; the generated surface types give its value path `string[]`.
- [ ] **Step 2: Run them to watch them fail.** Run: `cd web/roux-web && npx vitest run src/surface src/a2ui`. Expected: FAIL on each new test.
- [ ] **Step 3: Implement** the definition (beside `SelectField`, added to `PRIMITIVES`), the component in `form.tsx` (added to `formComponents`, rendering Task 1's field through `BridgeField`, its options read as `SelectField`'s are), the bridge's list values, and `forms.ts`'s kinds and refusals.
- [ ] **Step 4: Run the tests to watch them pass,** then the roux-web gates with `--mutate src/a2ui/primitives.ts,src/surface/components/form.tsx,src/surface/forms.ts`. Expected: all PASS, mutation 100%.
- [ ] **Step 5: Commit** `Catalog: MultiSelectField; a surface Form sends a list from it`.

### Task 3: Roux The Day's Item page

**Files:**
- Delete: `examples/roux-the-day/frontend/src/items/AssigneesField.tsx` (and its test, if any)
- Modify: `examples/roux-the-day/frontend/src/items/ItemFields.tsx`, `ItemPage.tsx`, `items.ts` (`choicesOf` → `assigneeOptions(team, current): MultiSelectOption[]`, deactivated people on the item as `inactive: true`), their tests, and the e2e spec that ticks assignee checkboxes.

**Interfaces:**
- Consumes: Task 1's `MultiSelectField`, `MultiSelectOption`.
- Produces: `assigneeOptions(team: { id: string; displayName: string }[], current: { id: string; name: string; active: boolean }[]): MultiSelectOption[]` in `items.ts`.

- [ ] **Step 1: Write the failing tests:** the Item page shows the item's assignees as chips; choosing a second person and saving sends both ids; a deactivated assignee shows `<name> (deactivated)` and can be removed; `assigneeOptions` lists the active team plus the item's deactivated people as inactive.
- [ ] **Step 2: Run them to watch them fail.** Run: `cd examples/roux-the-day/frontend && npx vitest run src/items`. Expected: FAIL.
- [ ] **Step 3: Implement:** `ItemFields` renders `f.MultiSelectField label="Assigned to" options={...}`; delete `AssigneesField.tsx`; rewrite the e2e step to choose by typing and picking.
- [ ] **Step 4: Run** Roux The Day's front-end gates and `make e2e`. Expected: PASS, coverage 100%.
- [ ] **Step 5: Commit** `Roux The Day: the Item page picks assignees with MultiSelectField`.

### Task 4: Roux The Day's Add form takes assignees

**Files:**
- Modify: `examples/roux-the-day/internal/items/items.contract.json`, `input.go` (`AddItem.Validate`: each person once, as `UpdateItem`'s), `handlers.go` (`AddItem`: no assignees is the caller; `Assignable`), their tests; regenerate (`make generate`); `frontend/src/items/items.surface.json`, `items.binding.ts`, their tests and the e2e add-item spec.

**Interfaces:**
- Consumes: Task 2's catalog `MultiSelectField`.
- Produces (contract): types `Choice { "value": "id", "label": "text" }` and `Assignable { "people": "Choice[]" }`; lookup `assignable` (`"permission": "items.write"`, `"dependsOn": []`, `"result": "Assignable"`): the active team, by name, from `users.ActiveMembers`; `addItem`'s input gains `"assigneeIds": { "type": "id[]", "max": 50 }`.
- Produces (surface): `addForm` gains `draftAssignees` (`MultiSelectField`, label `Assigned to`, value `/draft/assigneeIds`, options `/assignable/people`, placeholder `Me`), and the submit's context sends `assigneeIds`; the binding adds `assignable: query("assignable")` and `draft.assigneeIds: []`.

- [ ] **Step 1: Write the failing tests:** Go: `AddItem` with no assignees assigns the caller; with two, assigns those two (each once); a deactivated id is refused under `assigneeIds`; `Assignable` answers the active team by name. Front end: the Add form lists the team, sends the chosen ids, and after `Item added` the chips are gone.
- [ ] **Step 2: Run them to watch them fail.** Run: `cd examples/roux-the-day && go test ./internal/items/` and `cd frontend && npx vitest run src/items`. Expected: FAIL.
- [ ] **Step 3: Implement** the contract, `make generate`, the Go, `npm run surfaces`, the surface and binding.
- [ ] **Step 4: Run** `make check`, the front-end gates, `make e2e`. Expected: PASS.
- [ ] **Step 5: Commit** `Roux The Day: the Add form assigns people`.

### Task 5: Docs and skill

**Files:**
- Modify: `docs/guides/forms.md`, `docs/guides/surfaces.md` (catalog list; Forms: `MultiSelectField` fills a list input, the new refusals; Known limits: a field for numbers and yes-or-no still missing), `docs/guides/a2ui-catalog.md` (`CATALOG_VERSION` `0.6.0`), `docs/guides/upgrading.md` (0.12.0 to 0.13.0: the catalog is 0.6.0, `MultiSelectField` is new, nothing to change); the skill's `references/forms.md`, `references/surfaces.md`, `references/a2ui-catalog.md` if present, `references/upgrading.md`.

- [ ] **Step 1: Write** each, with `MultiSelectField`, `MultiSelectFieldProps`, `MultiSelectOption` and `FieldRule.maxItems` named, and an example of each use (the React field in a form; the surface field with options bound to a lookup).
- [ ] **Step 2: Run** `node plugins/roux/scripts/check-guides.mjs`, `bash plugins/roux/scripts/check-recipe.sh` and `make docs` (or `mkdocs build --strict`). Expected: `ok`, `check-recipe: ok`, the site builds.
- [ ] **Step 3: Commit** `Docs: MultiSelectField`.

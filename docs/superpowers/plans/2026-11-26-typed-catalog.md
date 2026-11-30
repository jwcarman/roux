# Typed A2UI Catalog (part 1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A plain-TypeScript typed catalog format in roux-web, today's 12 primitives in it, and a translator to what
`@a2ui/web_core` consumes — with tasting switched over and validating exactly as before.

**Architecture:** `src/a2ui/` in roux-web: `types.ts` (the type model), `builder.ts` (`component(...)` and the type
constructors), `primitives.ts` (the 12), `translate.ts` (`toA2ui`: Zod 3 `ComponentApi`s, the catalog document,
prompt entries), `index.ts` (subpath `./a2ui`). tasting's `src/shared/catalog-api.ts` becomes a thin re-export.

**Tech Stack:** TypeScript 7, Vitest, `@a2ui/web_core` 0.16.1, zod 3.25.76 (SDK output only).

**Spec:** `docs/superpowers/specs/2026-11-26-typed-catalog-design.md`

## Global Constraints

- The type model is plain TypeScript; no Zod in `types.ts`/`builder.ts`/`primitives.ts`. Zod 3 only in
  `translate.ts`, built on web_core's v1.0 `CommonSchemas` exactly as tasting's `catalog-api.ts` does today.
- Catalog id `https://jwcarman.github.io/roux/a2ui/catalog-v1.json`, version `0.1.0` (unchanged from tasting).
- Each generated `ComponentApi`'s schema keeps a precise inferred props type (tasting's renderers use
  `createComponentImplementation(RowApi, …)` and read typed props); a loose `Record<string, any>` is not acceptable.
- roux gates: `format:check`, `lint`, `typecheck`, `coverage` (100%), `build`, `mutate` (100%) in `web/roux-web`;
  `node plugins/roux/scripts/check-guides.mjs`. Every export of `./a2ui` is named in a guide and a skill reference.
- No warning suppression, no star imports, no license headers. Stage by explicit path; never commit `.env`.
- Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Work on branch `typed-catalog` in roux and in tasting.

## Review Focus

1. Equivalence: a fixture today's catalog rejects (wrong prop type, unknown prop — schemas are strict) must still be
   rejected; only Row/Column's new props may newly pass.
2. `weight` is accepted on a child of Row/Column in A2UI terms — it must be allowed on every component's schema
   (A2UI schemas are per component), and documented as meaningful only inside Row/Column.
3. Template children (`{path, componentId}`) still validate for Row, Column and every other ChildList prop.
4. A builder misuse (`fieldOf` naming a type parameter the component doesn't declare; a duplicate prop or component
   name) fails loudly at definition time with a message naming the fix.
5. Prompt text: `catalogForPrompt()` output is unchanged except the Row/Column additions.

---

### Task 1: Type model and builder

**Files:** Create `web/roux-web/src/a2ui/types.ts`, `builder.ts`, `builder.test.ts`.

**Interfaces (Produces):**
- Types: scalars `text, email, url, phone, date, time, number, integer, money, id, boolean`; `oneOf(values)`,
  `record(fields, name?)`, `list(T)`, `options(T)`, `array(T)`, `.optional()`; type params via
  `component(name).generic("T")` returning a handle usable as a type; `fieldOf(T)`.
- Prop kinds: `bindable(type)`, `literal(type)`, `event()`, `children()` (ids or template), `child()` (one id).
- `component(name)` → chain: `.generic(n)`, `.prop(name, kind)`, `.childProp(name, kind)` (a prop the component's
  *children* may carry, e.g. `weight`), `.rule(text)`, `.describe(text)`, `.build()` → `ComponentDef`.
- `ComponentDef` is plain data: `{name, description, generics, props, childProps, rules}`; it also carries, at the
  TypeScript level only, the props type a renderer receives (phantom type), which `translate.ts` uses to type its
  Zod 3 schema.

- [ ] Step 1: failing tests — a DataTable-like def with `generic("T")`, `rows: bindable(list(T))`, a column
  `field: fieldOf(T)` produces data naming `T` in both places; `fieldOf` of an undeclared parameter throws
  `fieldOf(U): DataTable declares no type parameter "U"; add .generic("U")`; a duplicate prop throws naming it;
  `childProp("weight", literal(number).optional())` is recorded in `childProps`; a type-level test
  (`expectTypeOf`) that a def's phantom props type has `gap?: number` for `prop("gap", literal(number).optional())`
  and `text: string | {"@path": string} | FunctionCall` shape for a bindable text (mirroring A2UI `DynamicString`).
- [ ] Step 2: run `npx vitest run src/a2ui/builder.test.ts` — FAIL (module missing).
- [ ] Step 3: implement.
- [ ] Step 4: run — PASS; `npm run typecheck`.
- [ ] Step 5: commit `types.ts builder.ts builder.test.ts` — "feat(a2ui): a typed catalog format".

### Task 2: Translator

**Files:** Create `web/roux-web/src/a2ui/translate.ts`, `translate.test.ts`; modify `web/roux-web/package.json`
(`@a2ui/web_core` 0.16.1 as peer + dev dependency; zod 3 via `"zod3": "npm:zod@3.25.76"`, kept external in the build
like peers — Ruling recorded in the ledger on how).

**Interfaces:**
- Consumes: `ComponentDef` (Task 1).
- Produces: `toA2ui(defs: ComponentDef[], opts: {catalogId: string, version: string})` →
  `{componentApis, apis, catalog, document, promptEntries}`:
  - `apis`: object keyed by component name → typed `ComponentApi` (`{name, description, schema}`);
  - `componentApis`: the same, as an array in definition order;
  - `catalog()`: `new Catalog(catalogId, "1.0", componentApis, V10_VALIDATION_FUNCTION_IMPLEMENTATIONS)`;
  - `document`: `catalog().toJson()` plus `extensions.roux` carrying the defs (generics, fieldOf, childProps, rules);
  - `promptEntries`: `{name, description, schema}` per component (the JSON the drawing prompt prints).
- Lowering (spec): bindable `text|email|url|phone|date|time|id` → `CommonSchemas.DynamicString`; `number|integer` →
  `DynamicNumber`; `boolean` → `DynamicBoolean`; other bindable → `DynamicValue`; literal → the plain zod 3 type
  (`oneOf` → `z.enum`, record → `z.object`, array → `z.array`, `fieldOf` → `z.string()`); `event` →
  `CommonSchemas.Action`; `children` → `CommonSchemas.ChildList`; `child` → `CommonSchemas.Child`; `@checks` via a
  `checkable()` kind → `CommonSchemas.Checkable.shape["@checks"]`. Every component's schema also gets each childProp
  declared by any component, as optional. Schemas are `z.object(...)` (strict, as today's).

- [ ] Step 1: failing tests — a small def set translates; `apis.X.schema.safeParse` accepts `{text: {"@path": "/a"}}`
  for bindable text and rejects `{text: 1}`; an unknown prop is rejected; `weight` accepted on every component when
  any declares `childProp("weight")`; `catalog()` constructs; `document.extensions.roux` contains the generics.
- [ ] Step 2: FAIL. Step 3: implement. Step 4: PASS + typecheck.
- [ ] Step 5: commit — "feat(a2ui): translate the typed catalog to A2UI".

### Task 3: The 12 primitives, equivalent to today

**Files:** Create `web/roux-web/src/a2ui/primitives.ts`, `primitives.test.ts`,
`web/roux-web/src/a2ui/testdata/tasting-catalog.json` (golden: tasting's current `schemaCatalog().toJson()`),
`web/roux-web/src/a2ui/index.ts`; modify `package.json` exports (`./a2ui`).

**Interfaces (Produces):** `rouxCatalog = toA2ui(PRIMITIVES, {catalogId: CATALOG_ID, version: CATALOG_VERSION})`;
exports `CATALOG_ID`, `CATALOG_VERSION`, `PRIMITIVES`, `rouxCatalog`, `toA2ui`, `component` and the type
constructors from `./a2ui`.

Primitives: Column, Row, Heading, Text, Card, Stat, Button, DataTable, CardList, Form, InputField, SelectField, with
today's props, enums and descriptions verbatim (copy from tasting `src/shared/catalog-api.ts`), typed per the spec
(DataTable/CardList generic `T`, `rows: bindable(list(T))`, columns/lines/badge/title `fieldOf(T)`; SelectField
`options: bindable(options(…))`). Row and Column add `justify`
(`start, center, end, spaceBetween, spaceAround, spaceEvenly, stretch`) and `align` (`start, center, end, stretch`),
both optional literals, and `childProp("weight", literal(number).optional())`; descriptions gain one sentence each
on justify/align/weight.

- [ ] Step 1: capture the golden: in tasting, write `schemaCatalog().toJson()` to the testdata file (one-off script in
  the scratchpad, not committed to tasting).
- [ ] Step 2: failing test — `rouxCatalog.document` minus `extensions`, with Row/Column's `justify`, `align` and every
  component's `weight` removed, deep-equals the golden; Row/Column schemas accept `justify: "spaceBetween"`,
  `align: "center"`, and a child with `weight: 1`; each primitive accepts template children where it has children.
- [ ] Step 3: FAIL. Step 4: implement. Step 5: PASS; full `npm run coverage`, `lint`, `format:check`, `build`.
- [ ] Step 6: commit — "feat(a2ui): roux's 12 primitives in the typed catalog".

### Task 4: Guides and skill

**Files:** Create `docs/guides/a2ui-catalog.md`; create `plugins/roux/skills/roux/references/a2ui-catalog.md`;
modify `plugins/roux/skills/roux/SKILL.md` (index line with `(~N tokens)`), `docs/guides/README.md` and
`mkdocs.yml` nav if guides are listed there.

Content: what the format is for (one canonical, typed definition per primitive; A2UI generated), the type
constructors and prop kinds, how to add a primitive, what the translator lowers and why, every export in backticks.

- [ ] Step 1: run `node plugins/roux/scripts/check-guides.mjs` — FAIL naming the `./a2ui` exports.
- [ ] Step 2: write both. Step 3: PASS. `npm run mutate` in `web/roux-web` — 100%.
- [ ] Step 4: commit — "docs(a2ui): the typed catalog guide and skill reference".

### Task 5: tasting uses the generated catalog

**Files (tasting):** modify `src/shared/catalog-api.ts` (re-export: `CATALOG_ID`, `CATALOG_VERSION`,
`COMPONENT_APIS = rouxCatalog.componentApis`, `ColumnApi = rouxCatalog.apis.Column`, … for all 12,
`schemaCatalog = rouxCatalog.catalog`); `src/client/catalog/layout.tsx` (Row/Column honour `justify`, `align`; a
child's `weight` becomes `flexGrow` on its wrapper); tests beside them.

- [ ] Step 1: failing tests — a Row with `justify: "spaceBetween"` renders with that justification; a child with
  `weight: 2` grows; the existing `catalog-api.test.ts` still passes.
- [ ] Step 2: FAIL. Step 3: implement (roux-web is a `file:` dependency; rebuild roux-web first).
- [ ] Step 4: `npm test`, `npm run lint`, `npm run e2e` — all pass; `catalogForPrompt()` output diffed against the
  output before this task: only Row/Column (and `weight`) lines differ.
- [ ] Step 5: commit (tasting) — "feat: draw with roux-web's typed catalog".

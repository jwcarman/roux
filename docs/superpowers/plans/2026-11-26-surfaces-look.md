# Surfaces Look Nicer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Roux The Day's `/items` surface matches mockup B, earned through roux's theme (depth, app default look),
layout (wide pages, buttons in Rows) and catalog (Stat tone, column `emptyText`, `FilterChips`).

**Architecture:** The theme gains a `depth` (flat | raised) stored, validated and chosen like `shape`, and apps
name a default look in Go. `AppShell` widens while a `<Surface>` is mounted. The typed catalog gains three
props and one primitive, implemented in roux-web's surface components; Roux The Day only picks Friendly and
redraws its surface JSON.

**Tech Stack:** Go (roux `spa`, `theme`, `app`), Postgres migration, React 19 + Chakra v3 (roux-web), A2UI
catalog builder, Playwright (Roux The Day e2e).

**Spec:** `docs/superpowers/specs/2026-11-26-surfaces-look-design.md` (approved 2026-11-26). Mockup:
`docs/superpowers/specs/assets/2026-11-26-items-mockup-b.png`.

## Global Constraints

- Gates: roux `make check`; roux-web 100% coverage and 100% mutation score; Roux The Day's gates and e2e;
  `check-guides.mjs`; `check-recipe.sh`.
- Mutation: run Stryker scoped to the files the task changed (`npm run mutate -- --force --mutate a,b`).
  Never delete `.mutation-history` (it is the incremental history).
- Errors say what to do; one way; exact names alike in Go, roux-web and docs (`depth`, `flat`, `raised`,
  `tone`, `accent`, `danger`, `emptyText`, `FilterChips`); pre-1.0, no shims.
- No style props in surface JSON; no app-specific CSS or theme override in Roux The Day.
- Contrast: coloured stat numbers and badges meet WCAG AA (4.5:1) in light and dark mode, for every built-in
  palette and for brand colours.
- Every new prop/primitive is in the typed catalog with a description an agent can draw from; tasting still
  builds and its drawings still validate (`~/IdeaProjects/tasting`, `npm run check` or its equivalent).
- No warning suppression; no star imports; stage files by path (never `git add -A`); don't touch ports 5173,
  8787, 5432, 8025 (run e2e and DB tests on other ports, commit no port changes).
- Commit trailers: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` and
  `Claude-Session: https://claude.ai/code/session_014GnzDGe9trpCeSU7CQ74rB`.

## Review Focus

1. A theme row saved before `depth` existed (null depth) answers the app's default depth, and an owner's
   saved palette/shape/fonts stay theirs when the app's default look changes. (Task 1 and Task 2 tests.)
2. A Stat whose value is zero, `null` or not yet loaded is plain, for number and money formats. (Task 4.)
3. A column with `emptyText` and format `badge` or `list` shows the muted text, not an empty badge or "".
   (Task 4.)
4. `FilterChips` whose bound value matches no option shows no chip pressed and does not throw; chips work
   from the keyboard (Tab, Space/Enter). (Task 5.)
5. Leaving a surface for a built-in page (Users, Appearance) gives the narrow column back. (Task 3.)

---

### Task 1: The theme's depth (flat | raised)

**Files:**
- Modify: `spa/theme.go` (+ `spa/theme_test.go`), `theme/theme.go` (+ `theme/theme_test.go`)
- Create: `theme/migrations/002_depth.sql`
- Modify: `web/roux-web/src/theme/{theme.ts, pageTheme.ts, themeApi.ts, looks.ts, AppearanceSettings.tsx}` and
  their tests
- Modify: `docs/guides/shell.md` (the appearance section), CHANGELOG

**Interfaces:**
- Produces (Go): `spa.Theme.Depth string` (`json:"depth"`), allowed `"flat"`, `"raised"`; `StockTheme` has
  `Depth: "flat"`; `Validate` and `Violations` cover `depth` like `shape`. `theme.Response.Depth`,
  `theme.Request.Depth *string` (required like shape).
- Produces (TS): `DEPTHS = ["flat", "raised"] as const`, `type Depth`, `ShellTheme.depth: Depth`,
  `DEFAULT_THEME.depth = "flat"`; `Look.settings` includes `depth`.

- [ ] **Step 1: Failing Go tests.** `spa`: `TestThemeValidateRefusesUnknownDepth` (`Depth: "deep"` → error
  naming `depth "deep"`), `TestStockThemeIsFlat`, `Violations` lists `{Field: "depth", Message: BadFormat}`.
  `theme`: `TestCurrentAnswersDefaultDepthWhenUnchosen` (row with null depth, `Defaults.Depth = "raised"` →
  `Response.Depth == "raised"`), `TestUpdateStoresDepth`, `TestUpdateRequiresDepth` (missing → violation
  `depth` `MustNotBeEmpty`). Run `go test ./spa/ ./theme/` → FAIL (no field).
- [ ] **Step 2: Implement.** Migration `002_depth.sql`: `alter table roux_theme add column depth varchar(16);`
  (null = unchosen). Thread depth through `row`, `response`, `Current`'s select, `Shell`, `validate`, `Update`.
  Run → PASS.
- [ ] **Step 3: Failing TS tests.** `pageTheme.test.ts`: a page theme with `depth: "deep"` is refused naming
  `depth`; `themeApi` schema accepts `flat`/`raised` only; `theme.test.ts`: `createThemeSystem({...depth:
  "raised"})` gives Card root a box shadow and the page a tinted background, `flat` gives neither (assert on
  the system's resolved card recipe / globalCss, not on pixels); `looks.test.ts`: Friendly and Calm are
  `raised`, Clean, Bold, Classic `flat`. Appearance: a "Depth" part with two pressed-state buttons, each
  showing a small sample card (flat: bordered; raised: shadowed on a tinted swatch), labelled in plain words
  ("Flat", "Raised"), and choosing a look sets depth. Run `npm test` in `web/roux-web` → FAIL.
- [ ] **Step 4: Implement.** `createThemeSystem` adds, for `raised` only: page background a subtle tint
  (light and dark values; e.g. `bg.subtle`-like but distinct from the sidebar's `bg.subtle`, builder's
  values), Card root `boxShadow` soft in both modes, border lighter. Values are the builder's; both modes
  must read. Run → PASS; coverage 100%; scoped mutation 100%.
- [ ] **Step 5: Docs** (`shell.md`: depth beside shape; what raised does) and CHANGELOG. `make check` → exit 0.
- [ ] **Step 6: Commit** `feat: the theme's depth, flat or raised`.

### Task 2: An app's default look

**Files:**
- Modify: `spa/theme.go` (+ test) — the looks; `app/run.go`, `app/app.go`, `app/modules.go` (+ tests)
- Create: `contracts/looks.json` (the five looks, name → palette, shape, depth, headingFont, bodyFont)
- Modify: `web/roux-web/src/theme/looks.test.ts` (checks `LOOKS` against `contracts/looks.json`)
- Modify: `examples/roux-the-day/cmd/server/main.go`
- Modify: `docs/guides/shell.md`, `docs/guides/getting-started.md`,
  `plugins/roux/skills/roux/references/app-setup.md`, CHANGELOG

**Interfaces:**
- Consumes: Task 1's `Depth`.
- Produces: `spa.Look struct{ Palette, Shape, Depth, HeadingFont, BodyFont string }`; vars `spa.Clean`,
  `spa.Friendly`, `spa.Bold`, `spa.Calm`, `spa.Classic` (values = `contracts/looks.json`);
  `func (l Look) Theme(appName string) Theme` (BrandColor stays `#3b82f6`; the zero Look is `Clean`).
  `app.Config.Look spa.Look` (zero = Clean); `Kit.DefaultTheme spa.Theme`, set by `Run` from
  `cfg.Look.Theme(kit.AppName)`, used by `Kit.defaults()` and `Users.Mount` (`theme.Service.Defaults`) in
  place of `spa.StockTheme(...)`. `StockTheme(name)` becomes `Clean.Theme(name)` (keep the function; it is
  used by `spa`).
- An explicit `spa.Look{...}` is the "explicit settings" way; `Run` refuses an invalid one at start-up with
  `Theme.Validate`'s error prefixed `app: Config.Look: `.

- [ ] **Step 1: Failing tests.** `spa`: `TestLooksMatchContract` (reads `../contracts/looks.json`; each var
  equals its entry); `TestZeroLookIsClean`. `app`: `TestDefaultThemeIsConfigLook` (Config.Look = Friendly →
  `Kit.ShellTheme` without the theme module answers teal/round/raised); `TestRunRefusesInvalidLook`
  (`Look{Palette: "mauve"}` → error mentioning `Config.Look` and `palette`); with the theme module, an owner
  who saved shape `square` keeps it while unchosen depth follows the look. roux-web: `LOOKS` equals the
  contract. Run → FAIL.
- [ ] **Step 2: Implement.** Run → PASS.
- [ ] **Step 3: Roux The Day** `app.Config{..., Look: spa.Friendly}`; its Go tests pass.
- [ ] **Step 4: Docs** (one documented way: `Config.Look`), CHANGELOG. `make check` → exit 0.
- [ ] **Step 5: Commit** `feat: an app names its default look`.

### Task 3: Wide pages for surfaces

**Files:**
- Modify: `web/roux-web/src/navigation/AppShell.tsx` (+ test), `navigation/index.ts`
- Modify: `web/roux-web/src/surface/Surface.tsx` (+ test)
- Modify: `docs/guides/shell.md`, `docs/guides/surfaces.md`, CHANGELOG

**Interfaces:**
- Produces: `useWidePage(): void` exported from roux-web's navigation. While any mounted component calls it,
  `AppShell`'s `<Container as="main">` is `maxW="6xl"`; otherwise `3xl`. Outside an `AppShell` it does
  nothing (no throw). `<Surface>` calls it.

- [ ] **Step 1: Failing tests.** `AppShell`: main is `3xl` by default; `6xl` while a child calls
  `useWidePage()`; back to `3xl` after that child unmounts (Review Focus 5); two callers, one unmounts →
  still `6xl`. `useWidePage` outside AppShell renders fine. `Surface`: rendered inside AppShell, main is
  `6xl`. Run → FAIL.
- [ ] **Step 2: Implement** with a context holding a counter (increment in an effect, decrement in cleanup).
  Run → PASS; coverage; scoped mutation.
- [ ] **Step 3: Docs** ("surfaces get the wide column; built-in pages keep the narrow one"), CHANGELOG.
- [ ] **Step 4: Commit** `feat: surfaces get the wide column`.

### Task 4: Stat tone, column emptyText, buttons in Rows

**Files:**
- Modify: `web/roux-web/src/a2ui/primitives.ts` (+ `primitives.test.ts`), `a2ui/testdata/tasting-catalog.json`,
  `a2ui/testdata/tasting-descriptions.json` (regenerated goldens), `CATALOG_VERSION` → `"0.2.0"`
- Modify: `web/roux-web/src/surface/components/{layout.tsx, data.tsx}` (+ tests)
- Modify: `web/roux-web/src/theme/brandPalette.ts` (+ test) only if the AA test below fails for brand `fg`
- Modify: `docs/guides/a2ui-catalog.md`, `docs/guides/surfaces.md`, CHANGELOG

**Interfaces:**
- Produces (catalog): `Stat.tone: optional(literal(oneOf(["accent", "danger"])))`; DataTable column
  `emptyText: optional(text)`; Row's description gains: "A Button in a Row takes its own width and lines up
  with the bottom of the fields beside it."
- Rendering: Stat number colour `colorPalette.fg` (accent) or `red.fg` (danger) when the value is non-zero;
  zero (number 0, money `minorUnits` 0), null and undefined stay plain. A cell is empty when its value is
  `null`, `undefined`, `""` or `[]`; with `emptyText` it shows that text muted (`fg.muted`) in any format,
  badge and list included. A Button's RowSlot: `flex="0 0 auto"`, `alignSelf="flex-end"`, regardless of
  justify/weight.

- [ ] **Step 1: Failing tests.**
  - `primitives.test.ts`: Stat accepts tone `accent`/`danger`, refuses `info`; a column accepts `emptyText`.
  - `layout.test.tsx`: `Stat tone danger, value 1` → number has `red.fg` colour; `value 0` → no tone colour;
    `value null` → no tone colour; `format money, {minorUnits: 0}` → plain; `tone accent, 3` → palette fg.
    A Form holding a Row of two InputFields and a Button: typing in each field still writes its path (the
    Form's context reaches them) and their checks still run; the Button's slot does not grow and aligns to
    the end; same with `justify` set and with a weight on a field.
  - `data.test.tsx`: Time column `format: "time"`, `emptyText: "All day"`, value `null` → "All day" muted;
    `""` → "All day"; `"10:00"` → "10:00"; badge column empty → the emptyText, muted, and no Badge element;
    list column `[]` → emptyText; without `emptyText`, today's output unchanged.
  - AA test (`theme` tests): for every built-in palette and brand colours `#fde047`, `#3b82f6`, `#111827`,
    `#f97316`, the `fg` token against the card background (light: white; dark: Chakra's dark `bg.panel`)
    is ≥ 4.5:1 in both modes; `red.fg` too; badge `info`/`success` text against their subtle backgrounds too.
  - `surfaceTypes` test: the generator still types a column field with `emptyText` nullable as before.
  Run `npm test` → FAIL.
- [ ] **Step 2: Implement.** If brand `fg` fails AA, pick the shade nearest 700 (light) / 300 (dark) that
  meets 4.5:1, as `brandPalette` already does for non-text contrast. Run → PASS.
- [ ] **Step 3:** Regenerate the tasting goldens the way their tests say; descriptions read for an agent.
  Coverage 100%, scoped mutation 100%.
- [ ] **Step 4: Tasting** (`~/IdeaProjects/tasting`, branch `typed-catalog`): builds and its tests pass
  against this roux-web (link as it does today); commit there only if a golden/test must change.
- [ ] **Step 5: Docs** (catalog guide lists the new props with an example), CHANGELOG; `make check` → 0.
- [ ] **Step 6: Commit** `feat: Stat tone, column emptyText, buttons in Rows`.

### Task 5: FilterChips in the catalog

**Files:**
- Modify: `web/roux-web/src/a2ui/primitives.ts` (+ test), goldens as in Task 4
- Modify or create: `web/roux-web/src/surface/components/` — the surface `FilterChips` (beside the other
  bound inputs; builder's file) and `components/index.ts` (+ tests)
- Modify: `web/roux-web/src/a2ui/surfaceTypes.ts` only if its test below fails
- Modify: `docs/guides/a2ui-catalog.md`, `docs/guides/surfaces.md`, CHANGELOG

**Interfaces:**
- Consumes: roux-web `table/FilterChips` (`FilterChipsProps`), unchanged.
- Produces (catalog): `FilterChips` with `label: bindable(text)`, `value: bindable(text)`,
  `options: literal(options(text))`. Description: "One filter as a row of chips, one chosen at a time,
  bound to a data-model path; options is a list of {value, label}. Use for a short fixed list (up to about
  five); use SelectField for longer or growing lists. Needs no Form." Choosing a chip writes its value; the
  pressed chip is the one whose value equals the bound value.

- [ ] **Step 1: Failing tests.** Renders a labelled group (`role=group`, name = label) with one button per
  option; the option equal to the bound value is `aria-pressed=true`; clicking another writes its value to
  the path; a bound value matching no option → none pressed, no throw (Review Focus 4); Space on a focused
  chip chooses it; works outside a Form. `surfaceTypes`: a surface with `FilterChips value @path /args/when`
  types `when: string`. Run → FAIL.
- [ ] **Step 2: Implement** (no `allLabel`/`defaultValue`: every choice is an option with its own value).
  Run → PASS; coverage; scoped mutation; goldens; tasting check as Task 4 Step 4.
- [ ] **Step 3: Docs**, CHANGELOG; `make check` → 0.
- [ ] **Step 4: Commit** `feat: FilterChips in the catalog`.

### Task 6: Items redrawn

**Files:**
- Modify: `examples/roux-the-day/frontend/src/items/items.surface.json`, regenerated `items.surface.gen.ts`
  (`npm run surfaces`), `items.binding.ts` only if a path changes (none should)
- Modify: `examples/roux-the-day/e2e/tests/items.spec.ts`
- Modify: any Roux The Day screenshot/e2e baseline that pins the flat look

**Interfaces:**
- Consumes: Tasks 1–5 (Friendly look, wide column, `tone`, `emptyText`, Row button rule, `FilterChips`).

The surface (ids are the builder's; values and copy are fixed):
- Heading "Items" (xl); Text muted "Everything the team has on."
- Row of three Cards with Stats: "Open" (plain), "Overdue" `tone: "danger"`, "Today" `tone: "accent"`.
- Filter Card: a Column of two Rows. Row 1: Form holding InputField "Search" (`weight: 2`), FilterChips
  "Assigned to" (`anyone` Anyone, `me` Mine). Row 2: FilterChips "When" (`all` Any time, `overdue` Overdue,
  `today` Today, `week` This week), FilterChips "Status" (`""` Any status, `open` Open, `done` Done).
- Add Card (no title): Form with a Row of InputField "New item" (path `/draft/title`, required, same check
  and serverError; `weight: 2`), InputField "Day" (date, `/draft/day`, serverError, no helperText), Button
  "Add item"; under the Row a muted Text "Leave the day blank for today."
- DataTable as now, plus Time `emptyText: "All day"` and Status `tones: {"Open": "info", "Done": "success"}`.
- Order: title, subtitle, counts, filters, add card, table (as the mockup).

- [ ] **Step 1: Update e2e first.** Filters: click chips by role `button` and name within the group named
  "When"/"Status"/"Assigned to", assert `aria-pressed`; the add form's field is "New item"; add one item
  with no time and assert its Time cell reads "All day". Run e2e → FAIL.
- [ ] **Step 2: Redraw the JSON**, `npm run surfaces`, `npm run surfaces:check`, front-end gates.
- [ ] **Step 3: Run e2e** (on free ports) → PASS. Refresh baselines that pinned the flat look.
- [ ] **Step 4: Commit** `feat(roux-the-day): items drawn like mockup B`.

(After Task 6 the controller takes light and dark screenshots of `/items` and compares them with mockup B.)

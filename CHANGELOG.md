# Changelog

All notable changes to this project are documented in this file. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Breaking changes

- **`CATALOG_ID` is `https://jwcarman.org/roux/a2ui/catalog-v1.json`**, in place of `https://jwcarman.github.io/roux/a2ui/catalog-v1.json`, now that
  roux's docs are served from jwcarman.org. The old id is deprecated. roux names the id on both ends (the
  `createSurface` it sends and the catalog it renders with), so an app needs no change; code outside roux that
  compares a catalog id with the old string, or sends roux's catalog the old id, must use `CATALOG_ID` or the new
  string.

### Added

- A surface declares the route params it reads: `"customerId": {"param": "customerId"}`, the route's `$customerId`,
  read only. A `{"query"}` key names its own args by path (`"args": {"customerId": "/customerId"}`), and an event's
  context sends a param like any path. So a record's page says whose rows it lists, and `go tool roux requires`
  lists the param-fed args and command fields.
- `npm run surfaces` and `go tool roux check` refuse a param nothing reads (`paramUnused`), a field, table or calendar that writes a param
  (`paramWritten`), a route's `$param` the
  surface it renders doesn't declare (`paramNotDeclared`), a declared param the rendering route lacks
  (`paramNotInRoute`), an arg whose path `data` doesn't name (`argUnnamedPath`) and an arg the query's contract
  doesn't take (`unknownArg`). A surface's route is the route file that imports its `*.surface.json`.
- `go tool roux requires` marks a query or lookup that takes none of its page's params ("takes nothing from the
  page's $clientId"), and lists a surface no route file imports yet with the params its route must have; `--json` has
  `untakenParams` and `surfaces`.

### Changed

- `param(name)` fills the surface's `{"param"}` key (`customerId: param("customerId")`); a query's args read it as a
  path (`{ id: d.customerId }`). A binding whose arg isn't read from the path the surface declares is refused at
  render, naming the fix. `param()` is no longer an arg's value.
- A command's `build` takes only the event's context: `build(context, route)` is now `build(context)`. A record's id
  comes in the context from the `{"param"}` key.
- `go tool roux new surface --lookup` declares the record's param, the lookup's args and the edit command's `id` in
  the surface; a kept list surface's lookup reads its args from the `"args"` its data declares (no longer from the
  add form's field of the same name), and a `{"param"}` key on a list page is refused.

## [0.21.1] - 2026-12-07

### Fixed

- `go tool roux new surface` refused a kept list surface whose `data` names more than the list's query, its args and
  the add form, though `go tool roux check` passed it. It now binds every key its `data` block names: another
  `{"query"}` key as its lookup (each arg read from the add form's field of that name; an optional one no field gives
  left out), a `{"local": true}` key starting empty, a `{"url"}` key from the URL. The route test answers each lookup.
  What a list page can't fill (a path `data` doesn't name, another query, a draft, a second form, a required lookup
  arg no field gives) is refused, naming the fix.
- A generated route test expected a phone typed into the add form to be sent as typed; the field sends `+1` and the
  digits, and the test now expects that.
- A surface's JSON with a `{"local": true}` key failed the app's type check when imported (`true` reads as `boolean`);
  roux-web's `DataSource` takes it.

## [0.21.0] - 2026-12-06

### Changed

- `go tool roux check` reports contracts that don't load as findings, `contractInvalid`, each in its contract file
  with the message `go tool roux generate` prints, in place of an error on stderr; `--json` has them as data. In an
  app with a front end, two features with a type of one name is one of them. Nothing else is checked until they are
  fixed. `go tool roux requires` reports them the same way once the surfaces are right (a surface's own problems
  still come first), and lists no requirements.

## [0.20.1] - 2026-12-06

### Fixed

- A table column sorting by what its query doesn't sort by, and a search box on a query that doesn't search, did
  nothing and nothing said so. `go tool roux check` now refuses them (`unknownSort`, `noSearch`), naming the query's
  sorts and the fix, and `go tool roux requires` lists a query's `sorts` (`--json`: `sorts`, `missingSorts`).
  `contract.gen.json` gives each query's `sorts` and `search`.

## [0.20.0] - 2026-12-06

### Added

- A DataTable's, CardList's or Calendar's `emptyText` may be a rule list, as a `tone` is, so a list tells "nothing
  matches your search" from "nothing yet": `[{"if": ..., "then": ...}, ..., {"then": ...}]`. A `then` is text, a
  path to text, or `formatString` (`"No customers match \"${/customersArgs/search}\""`); an `if` is a yes-or-no
  path or `required`, `and`, `or`, `not` of them. `npm run surfaces` refuses a text rule list without a last
  `{"then"}`, a rule with another key, a `then` that is not text, and an `if` bound straight to text (never true),
  naming `required`. `conditional(type)` is the catalog type; `CATALOG_VERSION` is 0.20.0.
- `roux new surface` writes that rule list for a list whose query searches.
- A list's total binds: `/customers/pagination/totalElementCount` in a Stat's `value` or a `formatString`. A path
  into a page's `pagination` used to be refused as a type conflict.
- `go tool roux check` checks every surface under `frontend/src`, against roux's catalog and the app's contracts, with
  no build, binding, handler or database: a path no source fills, a field the contract's answer lacks or holds as
  another type, a query or command no contract declares, a prop the catalog refuses, a rule list it can't read. It
  runs the front end's `roux-surface-types --json` and folds its findings into its own report. Stale generated files
  are one finding naming `go tool roux generate`; a front end without roux-web installed, or with one too old to report, is one naming `npm ci`.
- `go tool roux requires [--json]`: a surface drawn before its contract says what the contract must supply. It
  checks every surface on its own terms (exit 1 with only the surfaces' own problems), then lists each query,
  lookup, query's args and command they read or send, with each field's path, kinds and whether it is `optional`,
  merged across surfaces; and what the contracts already declare for it and which fields they lack. `--json`
  (version 1) adds each declaration as written and app.json's roles and permissions. A query read as a page on one
  surface and as one record on another is a finding, `readTwoWays`; a draft copying a key that is not a
  `{"query"}` key is `draftOfNotQuery` (in `roux check` too). `roux-surface-types --requires` is the front
  end's half.
- `roux-surface-types --json` checks every surface without writing or comparing generated files, and prints every
  problem as data: `{"version": 1, "findings": [{"file", "code", "component", "prop", "path", "message"}]}`. A
  surface reports all its problems at once.
- `go tool roux generate` writes `frontend/src/contract.gen.json`: each query's `kind`, `args` and `answer` and each
  command's `input`, as JSON Schema.

### Changed

- **Breaking: every surface has a `data` block** naming what fills each top-level path its components bind, one of
  `{"query": "<name>"}`, `{"argsOf": "<key>"}`, `{"sends": "<command>"}`, `{"draft": "<key>"}`, `{"local": true}`,
  `{"url": "<param>"}`. A query's key is typed by the contract's answer. `roux new surface` writes it.
- **Breaking: `bind<XSurface>`** takes the surface's generated `XSurface` (`{ data, events, sources }`) in place of
  `bind<XSurfaceData, XSurfaceEvents>`; a binding that fills a key from another source than `data` names does not
  compile.
- **Breaking: `go tool roux check --json` is version 2.** Each finding has its `file`; an `app.json` finding's
  location is `field` (was `path`); codes are camelCase (`navUnknownRoute`, was `nav-unknown-route`); a surface's
  finding has `component`, `prop` and the bound data `path`.
- `surfaceTypes(surface, catalog, contracts)` takes the app's contracts, and refuses a surface with every problem at
  once (a `SurfaceRefusal` in place of the first problem's error).
- `roux new surface` refuses a field that sends an event on a list page by what it is ("the
  \"Search by name\" TextField sends searchCustomers"), and says to remove the action: a field
  bound to the query's args refetches the list by itself. It used to call it a button and ask for a
  command.
- The template's and the examples' Playwright tests find fields by role and exact name
  (`getByRole("textbox", { name: "Name", exact: true })`), as the testing guide now says: a required
  field's label holds its `*`, so `getByLabel` with `exact` finds nothing.

## [0.19.0] - 2026-12-06

### Changed

- **Breaking: roles and the sidebar are in `app.json`.** One file at the app's root declares the app's
  name, its roles (each one's `grants`, `includes` and `start`) and its sidebar. roux reads it at
  startup (`app.Config.AppJSON`, from the generated `app.gen.go`), refuses a wrong one naming each
  mistake, and keeps the roles in memory; the database holds only who holds which role
  (`roux_identity_role.role`). `roux_role` and `roux_role_permission` are gone, with every SQL grant.
  `go tool roux generate` writes `app.gen.go` and `frontend/src/app.gen.ts` (`APP`, `SUPERADMIN`).
  See the upgrading guide.
- **Breaking: `OWNER` is `superadmin`**, roux's role holding every permission the app declares:
  `OWNER_EMAIL`/`OWNER_NAME` are `SUPERADMIN_EMAIL`/`SUPERADMIN_NAME`, `users.owners` is
  `users.superadmins`, `MakeOwner` is `MakeSuperAdmin` (`POST /users/{id}/superadmin`),
  `authz.EnsureAdmin` is `authz.EnsureSuperAdmin`. Messages name roles by their `app.json` name ("The
  last Owner can't be removed").
- **Breaking (roux-web):** `AppShell` and `NavLinks` take `app` (`APP`); `navItemsFor`, `startFor`,
  `givableRoles` and `roleName` replace `defineNav`, `openingRedirect` and `startPathFor`; a person
  opens on their role's `start`. `Me` has `role`. `invitableRolesQuery` is gone. `signedInAs` takes an
  optional role.
- **Breaking (tests):** `rouxtest.New` reads `app.json`; `rouxtest.Roles` and `rouxtest.CheckGrants`
  are gone. `users.ActiveMembersWith` and `users.MustBeActiveWith` take `k.Roles`.
- **Breaking: `OIDC_SIGNUP_ROLE` is required** when a provider has a `signUp` rule, and startup
  refuses one `app.json` does not declare or `superadmin`; a sign-up never takes a role by its place.
- `go tool roux new surface` adds a list page's entry to `app.json`'s sidebar, and says to build the
  front end before generating, so the page is in `routeTree.gen.ts`.

### Added

- **`go tool roux check [--json]`** checks `app.json` against the contracts and the route tree, with
  no build and no database, and reports each role's permissions, who holds each permission, every
  page and the sidebar (`--json`: `"version": 1`). It exits 1 on a mistake.
- Removing a role people hold is refused at startup, naming them: move them first, then remove it.

### Removed

- `IsoDate` (roux-web): a surface's dates are `string`, as a contract's are; one path used as a
  date and as text is still refused.
- `INVITABLE_ROLES`, `authz.Invitable` and `GET /api/roux/roles/invitable`: the pickers offer every
  role but superadmin whose permissions the inviter holds. `authz.Admin` (`roux.admin`) and
  `authz.RoleOwner`.

## [0.18.0] - 2026-12-05

### Added

- **`MultiSelect`** picks several of many for a list input: the chosen ones as chips, each with a
  `Remove <label>` button, above a search box; `max` limits how many. Use it for a long or growing
  list (people), a `CheckboxGroup` for a short fixed one. Roux The Day's item page assigns people with it.
- **An option may be `inactive`**: never offered, but shown, marked `(inactive)`, where already chosen.
  Roux The Day's deactivated assignees are inactive options (`Choice` gains `inactive`), no longer
  labelled `(deactivated)`.

### Changed

- **Breaking (tests): a surface's `Select` is searchable.** It is a combobox, not the browser's
  `<select>`: typing filters its options. `userEvent.selectOptions` (Playwright's `selectOption`) fails
  on it; click the box, then the option. The box shows the chosen label. A hand-written form's
  `SelectField` is unchanged. `roux new surface` writes its route test that way.
- roux's `Dialog` opens a `Select`'s or `MultiSelect`'s list inside itself, so picking an option is not
  a click outside the dialog.
- roux is on a2ui-chakra and a2ui-chakra-charts 0.6.0; the catalog is version 0.16.0.

## [0.17.0] - 2026-12-05

### Changed

- **Breaking: every page gets one column, `6xl` wide.** `useWidePage()` is gone: built-in pages, your
  own pages and surfaces all start at the same edge, where built-in pages used to sit in a narrower,
  centred `3xl` column. Remove any call to `useWidePage()`.
- **`PageHeader`'s title is the size of a surface's title** (`3xl`), so a built-in page and a surface
  page head alike. The template's `Home` uses `PageHeader`.
- **A DataTable drops its actions column when no row on the page shows an action** (each action's
  `when` false on every row), instead of keeping an empty column.
- **A DataList sets its values flush right only when every item is money or a number** (a totals
  list); in a list that mixes amounts with other values, an amount stays beside its label.
- **Today's day number in the calendar sits in a low pill**, centred on its digits.
- **roux's test setup waits five seconds for what a test looks for** (`findBy...`, `waitFor`), not
  Testing Library's one: a file's first page draws cold, which on a CI runner can take longer.
- **A surface Dialog's Cancel sits in its Form's action row**, before the submit, on the right; the
  Dialog has no footer of its own.
- **a2ui-chakra 0.5.0**: roux-web, the template and the examples take `@jwcarman/a2ui-chakra` and
  `@jwcarman/a2ui-chakra-charts` `^0.5.0` (was `^0.4.0`). Surfaces now take the app's colour palette
  and charts start blue; inputs in a Row share it by weight; a series can take a `tone`.
- **Breaking: a surface's components are a2ui-chakra's.** roux's catalog is a2ui-chakra's
  components and roux's own seven (`PageHeader`, `FilterChips`, `CardList`, `DataList`, `Dialog`,
  `DataTable`, `Calendar`). The fields are renamed: `InputField` → `TextField`, `SelectField` →
  `Select`, `MultiSelectField` → `CheckboxGroup` (a checkbox per option, no search), `NumberField`
  → `NumberInput`, `CheckboxField` → `Checkbox`, `MoneyField` → `MoneyInput` (its draft starts
  `null`), `DateTimeField` → `DateTimeInput`; `helperText` is `description`. A `Form` names its
  submit Button (`submit`), holds its Buttons in `actions` and its fields in one `child`; a `Card`
  takes one `child`; tones are `neutral`, `info`, `success`, `warning`, `error` (`danger` is
  `error`), and a tone may be a list of `{if, then}` rules; a Button's and a Dialog's `when` is
  `visible`; Text `muted` is `size: "sm"`; BarChart takes `data` and series `key`, and a month is
  `YYYY-MM` text; a `tel` TextField sends E.164. The upgrading guide lists every change, old → new;
  run `npm run surfaces` after.
- **Breaking: a surface's title is a `PageHeader`.** roux's catalog has a `PageHeader` component
  (`title`, `back` `{to, label}`, `actions`) and no longer a `Heading`: replace each surface's title
  `Heading` (and the header `Row` around it) with one `PageHeader`, moving the Row's buttons and
  Dialogs into its `actions`, then run `npm run surfaces`. `roux new surface` writes one, and a
  record's page links back to its list.
- **`PageHeader` takes `back`** (`{ to, label }`): an arrow before the title to the list a record
  belongs to, so the title stays where every page has it. The template's user page uses it in place
  of its "All users" link.
- **A surface asks once for a record that a path shows and a draft edits** (the same query and
  args), where it asked twice and React Query warned of duplicate queries.
- **`renderWithProviders` includes the `ConfirmProvider`**, as the app does, so a test can answer a
  confirmation.

- **A2UI 0.17**: roux-web's peer range for `@a2ui/react` and `@a2ui/web_core` is now `^0.17.0`
  (was `^0.16.1`); the template's `frontend/package.json` asks for 0.17.0. Nothing roux uses
  changed: 0.17's breaking changes are to renderer function calls inside `callRendererFunction`,
  the removed `MAX_FUNC_CALL_DEPTH`, and deeply nested message batches.
- **Toasts appear at the top centre** (they were at the bottom right), where they no longer cover
  a dialog's or drawer's footer buttons, the page's main action, or (on a phone) a form's submit
  button.
- **Each database test gets a database of its own, copied from a template** migrated once per set
  of migrations (pgtestdb), in milliseconds rather than a migration run; a failed test keeps its
  database and logs its address. Without `TEST_DATABASE_URL`, one PostgreSQL container serves every
  package of a `go test` run (it was one per package). Northside Plumbing's test setup went from
  about 300ms to about 55ms.
- **Breaking**: `rouxtest.New(t, modules...)` takes the modules whose migrations the test needs, as
  the app lists them, in place of a schema name and migrations: `rouxtest.New(t,
  rouxtest.Roles("USER"), cqrs.Module{}, labels.Module{})`. **`rouxtest.Roles(names...)`** is the
  app's roles as its `app-roles` migration makes them, so a feature's grants land and the template
  holds everything. To upgrade, fold `a.Role("USER")` (without permissions) and each
  `a.Migrate(x.Module{}.Migrations()...)` that follows `New` into its arguments. `a.Migrate` stays
  for migrations known only once the kit exists (the permissions test).
- **Breaking**: `pgtest.Pool(t, migrations...)` replaces `pgtest.Pool(t, schema)`, and
  `authntest.New`, `NewWith` and `NewWithConfig` lose their schema argument.

- **A phone number is one a text can go to**, and the contract's `phone` kind, roux-web's
  `phone()` and `sms.Number` take the same numbers: a North American one with its area code
  (`614-555-0142`), or any other with `+` and its country code (`+44 20 7946 0958`). Seven digits
  with no area code, a national number without its country code, and `(0)` are refused, with
  `problem.ValidPhone`: `Must have its area code, or + and its country code` (was
  `Is not in the expected format`). The form and the server now agree with texting, so a number a
  form takes is never refused when a text is sent. `contracts/phone.json` holds the cases.

### Added

- **A surface command can ask first**: `command(name, build, { confirm: { title, message,
  confirmLabel, destructive } })` opens the app's confirmation dialog (`useConfirm`'s) and sends the
  command only once the person confirms.
- **`phone` format** for DataTable columns and DataList items: an E.164 number (`+16145550142`) shown
  as people write it, `(614) 555-0142`.

### Fixed

- **`Outbox.Wait`** (and so `rouxtest`'s `Emails` and `Texts`) judges a message due by the app's
  clock, as River does: compared with Postgres's, a database clock a moment behind the app's (a
  container's) made a message just queued look not yet due, and a test read what was sent too soon.

### Removed

- **Breaking**: `sms.Number(raw, region)` is `sms.Number(raw)`, and `sms.Config.Region` is gone:
  a number is no longer read in `ORG_LOCALE`'s country. An app that calls `sms.Number` drops the
  region. The `github.com/nyaruka/phonenumbers` dependency is gone with it.

## [0.16.0] - 2026-12-01

### Added

- **`roux new surface` keeps a list page's surface that exists** (a designer drew it first) and
  writes the binding, the route and the route's test from it, printing `kept <file>`. The binding
  reads what the surface binds: the table's rows (the query), its paging (`/<query>Args/...`), a
  search or filter arg, and the paths the Button's `context` sends (a `local` of the command's
  input). The test checks what that surface shows, finding the Dialog, fields and Button by their
  own labels. A name that doesn't line up with the contract (a column `sort` that isn't one of the
  query's sorts, an event that isn't the `--command`, a context member the command doesn't take, a
  field the Button doesn't send, a path it can't fill) is refused before anything is written, naming
  the fix. A drawn page goes through the same reading, so its files are unchanged.

## [0.15.0] - 2026-12-01

### Added

- **A list's default direction**: a contract query's `"defaultSortDirection": "DESC"` (beside its
  `defaultSort`) answers newest first when no `sortDirection` is asked for, and `roux new surface`
  opens the page and writes its route test that way. `ASC` when left out, so existing contracts
  generate and behave as before. `make generate` refuses any other value, and one on a query with no
  sorts, naming the fix. `page.Config` has the matching `DefaultSortDirection`.

## [0.14.0] - 2026-12-01

### Added

- **Editing a record on a surface**: `draft(query(name, args))` in a binding is a copy of the record a
  lookup answers, for a Form that edits it. It is copied when the record first comes, again each time a
  Dialog whose fields edit it opens (a cancelled edit is gone), and on `{ reset: d.xDraft }` from the
  record as the command left it; a refetch leaves what is typed alone. Each field holds the record's
  value as its input does (a missing text as `""`, money as its text, a time as `HH:mm`). The record must
  hold every field of the draft, or the binding doesn't compile.
- **`roux new surface`** starts a page from the contract: `go tool roux new surface /labels --query
  labels --command addLabel` writes a list (a DataTable over the query, a search, a New dialog with the
  add form), `go tool roux new surface '/labels/$labelId' --lookup label --command editLabel` one record
  (a Details card and an Edit dialog over a `draft` of the lookup). Each writes the surface's JSON, its
  binding, the route and its route test, formatted by the app's Prettier, and prints what is left (`npm
  run surfaces`, the nav entry). It refuses what it can't draw, naming the fix, and never overwrites a
  file. The recipe's labels pages are now written by it.
- `npm run surfaces` lets a context send `version` beside the fields it edits (`/xDraft/version`), typed
  a `number`.
- **A `date` reads into a string**: `pgdb.Connect` reads a Postgres `date` into a `string` as
  `"2026-11-17"`, what a contract's date field holds, so a lookup scans a date column straight into
  the contract's struct (pgx refused it, a 500). A list's view needs no `to_char` for a date.

### Changed

- **The skill follows Anthropic's authoring best practices, checked.** Every reference over 100
  lines opens with `## Contents` (each `##` heading and what it answers); SKILL.md says to read a
  reference's Contents, then only its section. The list test (`list.Check`) is in the recipe's step 5,
  so the common job needs no second file. `upgrading.md` lists releases newest first;
  `app-setup.md` no longer names an old version. `plugins/roux/scripts/check-structure.mjs` (from
  library-skill) runs in CI: frontmatter, SKILL.md under 500 lines, every reference linked, Contents
  matching the headings, size labels.
- **The skill is slimmer, and says how to read it.** SKILL.md opens with how to read the skill: one
  side at a time, its start file only, a reference opened at the step that needs it, and `go doc
  ./internal/<feature> Handlers` in place of reading generated files or `node_modules`. Each rule has
  one home: `feature.md` (the recipe) keeps its code and drops what `cqrs.md` and SKILL.md say;
  `cqrs.md` is the contract reference; `surfaces.md` keeps starting a page, binding, tables, dialogs
  and editing, and the catalog's props move to a new `components.md`. `money.md` gives the exact
  `ORG_CURRENCY` line for each file. Each card is in one order (purpose, rules with their
  reasons, names, steps, example, check, pitfalls), written for an agent. A server session's first
  read (SKILL.md and `feature.md`) is 28K bytes, from 37K; a pages session's (SKILL.md and
  `surfaces.md`) 16K, from 33K.
- **A row action sends each field as its row holds it**: `npm run surfaces` types a DataTable action's
  context from the row (a field a column shows has the column's type, `version` is a `number`, any other
  a text), where it typed every field a text. A row can send its record's version, so a versioned
  command (`completeJob {id, version}`) runs from the table, with no page of its own.

- **The skill is read by side.** A server session reads only server references, and a screens session
  only screen ones. The index in `SKILL.md` has a table for the server (`feature.md` first), the
  screens (`surfaces.md` first), both sides, and the app. `feature.md` ends at the server and hands
  over to `surfaces.md`, "Starting a page", which now holds the pages and the nav entry. A
  `DataTable`'s columns move from `lists.md` to `surfaces.md`. The Vitest and Playwright material
  moves from `tests.md` to a new `screen-tests.md`. An emailed link's endpoints move from
  `cqrs.md` to `email.md`. roux-web's React layer (lists, forms, problems in the browser) moves to
  `a2ui-catalog.md`, for adding a primitive. A server feature's reading drops by about 30%.

- A `local(...)` draft whose Button sends a path no field edits and its first value lacks is refused
  when the surface renders, naming the path and the fix (add it to the first value, or use `draft(...)`).
- A contract command or lookup with no `result` is refused naming it ("command add has no result: name
  the type it answers"), not "there is no type named".

### Fixed

- **A sign-in or address email accepted just before shutdown is no longer lost**: the email-link
  method counts a send before it answers 202, so `Method.Wait` waits for it. It counted the send after
  answering, so a `Wait` right after the answer could return first (and its tests failed under load).

## [0.13.0] - 2026-12-01

### Added

- **Texts** (package `sms`): an app's text is a file in the feature's `texts/` folder, `sms.Define` and
  `Send(ctx, tx, k.SMS, to, about, values)` from a command, queued in its transaction, as an app's own emails are. Twilio delivers them
  (`SMS_PROVIDER=twilio`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `SMS_FROM`), and reports each
  one's delivery; in development they go to the inbox. A number is read in the organization's country. STOP opts a number out
  (`sms.ErrOptedOut`), START back in, HELP is answered, through a signed Twilio webhook at
  `/api/roux/sms/twilio`. `app.SMSFromEnv(email)` is the module, `Kit.SMS` the texter, and
  `rouxtest`'s `a.Texts()` and `a.TextIn(from, body)` test them.
- **Contract files.** A feature declares its endpoints as data in
  `internal/<feature>/<feature>.contract.json`: its permissions, the types its endpoints answer
  (`text`, `integer`, `number`, `boolean`, `id`, `date`, `time`, `moment`, choices, named types,
  `users.Member`; `?` optional, `[]` a list), its queries, lookups and commands, and a command's
  activity line. The file is read strictly, and each problem names the file, the place and the fix.
- **`go tool roux generate`** (`make generate` in the template) writes each feature's
  `contract.gen.go` (permission and event constants, the types with `json` and snake_case `db`
  tags, args, sorts, each command's shape-checked input, the `Handlers` interface and `Endpoints`)
  and the front end's `contract.gen.ts` and `permissions.gen.ts`. `-check` only says what is stale.
  A service that doesn't implement `Handlers` as the contract says fails to compile.
- **`rouxtest.Generated(t, root)`** fails naming each stale generated file and `make generate`.
- **`Calendar` in the A2UI catalog** (catalog 0.4.0): a query's rows over time in day, work week,
  week, month and agenda views, stacked or on a time grid, with a switch when more than one is
  offered. It writes the range it shows to its `from` and `to` paths, which its query reads, and the
  runtime fetches every page of that range. A Calendar bound so it can't work (rows not a query,
  `from`/`to` not read, a switch with no path) is refused, naming the fix.
- **`url(param, initial)`** in a binding: a path kept in the URL's search parameter, so a refresh,
  Back and a shared link keep it.
- **A plumber's phone pages** (catalog 0.12.0): a `moment` format for an instant in the organization's zone, a
  CardList's `link` (each card opens its record), a Dialog's `adds: false` and `variant` for one that changes
  the record on the page, and a `start` place per role in the navigation (a caller opens on the first they
  may open). A BarChart's date axis is labelled short (`Nov 29`), every label shown.
- **`users.ActiveMembersWith` and `users.MustBeActiveWith`**: members whose role holds a permission, a
  picker's options and the check for work only some roles do.
- **`BarChart` in the A2UI catalog** (catalog 0.11.0): a few numbers per label as bars, from a lookup's list
  (money by month, won against lost), drawn by `@chakra-ui/charts` in the theme's colors, its value axis in round
  steps, exact amounts on hover and in a table a screen reader reads. The picture loads on first use, so a page with
  no chart never downloads Recharts. `@chakra-ui/charts` and `recharts` are new peer dependencies.
- **A detail page's record and commands.** `DataList` (catalog 0.10.0) shows one record's fields as
  labelled values, a dash for a missing one; a Button's or Dialog's `when` shows it only while a
  yes-or-no value (the record's `canSend`) is true; a Card's `actions` (an add Dialog) sit at the right
  of its title; a command's `build` takes the page's route params,
  `(property, route) => ({ ...property, customerId: route.customerId })`; a click anywhere on a
  DataTable's row opens its first link column's route (`TanstackTable`'s `onRowClick`).
- **Detail pages on a surface.** A binding's query arg may be `param(name)`, the route's `$name`; a
  command's `{ navigate }` may go to a route with `$params`, filled from its result.
- **`Dialog`, row actions and a count column in the catalog** (catalog 0.9.0): a button, a plus icon
  before its label, that opens an add Form, ends it with Cancel and its solid Button at the bottom right, and closes once its
  command succeeds; a DataTable's `actions`, buttons at the end of
  each row that send its fields (shown only where `when` is true); a `number` column format.
  `InputField` takes `search` and `url`.
- **`email` and `phone` contract kinds**, checked by the browser's `email()` and `phone()` and the
  server's `problem.Email` and `problem.Phone`, one rule each (`contracts/email.json`,
  `contracts/phone.json`).
- **`activity.Register[A]()`**: a registered activity type's sentence is rendered from its stored
  details when it is read, so a type's wording can change without rewriting the log. Contract
  files register theirs.

- **Emailed links.** A link in an email opens one record to whoever holds it, with no sign-in: a
  customer's estimate, which they accept by typing their name, or an invoice to read and print.
  `links.Issue` makes a record's link (a 256-bit token, stored hashed) and stops its earlier one;
  `links.Revoke` stops it; the first view is recorded (`roux_link.first_viewed_at`). A contract
  endpoint names `"link": "<kind>"` in place of a permission, and its handler gets the `links.Link`
  in place of the caller (`cqrs.LinkQuery`, `cqrs.LinkLookup`, `cqrs.LinkCommand`,
  `Description.Link`); the TypeScript adds `token: string`. A token that opens nothing is a `410`,
  which a surface shows as "This link no longer works", with no Retry.
- **The app's own emails** (`mail`): `mail.Define(emails, "estimate-sent", sample)` reads
  `emails/estimate-sent.txt` and `.html` (`.App`, `.BrandColor`, `.Values`) and renders the sample at
  start-up, panicking with the fix; `Send(ctx, tx, k.Mail, to, about, values)` renders at once and
  queues it in the command's transaction. `Kit.Mail` is the app's mailer, and `rouxtest`'s
  `a.Emails()` the emails sent.
- **The outbox** (package `outbox`): every email and text, sign-in's included, is queued in the
  command's transaction and delivered by River after it commits, tried again over about an hour.
  `roux_message` keeps each message's status (`outbox.Queued`, `Sent`, `Delivered`, `Bounced`,
  `Failed`), never its content, about the record it was sent for (`outbox.About{Kind, ID}`); the
  view `roux_delivery` rolls them up per record (`delivered`, `sent`, `sending`, `not_delivered`,
  with a `note` naming each channel that bounced or failed), for a record's view to join; the
  contract's `delivery` kind types its state. `Kit.Outbox` is the app's outbox.
- **`MAIL_PROVIDER`**: `resend` (Resend's API, `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`; its signed
  webhook at `/api/roux/mail/resend` moves statuses to delivered and bounced), `smtp` (`SMTP_ADDR`),
  or `inbox`. A hard bounce or a spam complaint suppresses the address: the next `Send` to it is
  `mail.ErrSuppressed`.
- **The inbox**, for development and test servers (`MAIL_PROVIDER=inbox`, `SMS_PROVIDER=inbox`, the
  default on an `http://` `PUBLIC_URL`): nothing is sent; every email and text is kept and shown at
  `/api/roux/inbox`, a list that opens each message whole, with buttons that mark it delivered,
  bounced or failed and reply to a text. `/api/roux/inbox/messages?to=` is the same as JSON, for the
  end-to-end tests. The startup log names it in a WARN.
- **`rouxtest`**: `a.EmailBounced(address)`, `a.EmailDelivered(address)`, `a.TextDelivered(number)`
  and `a.TextFailed(number)` play the provider's reports.
- **`pgdb.AfterCommit`**: work that runs once a command's transaction commits, never on rollback.
  cqrs gives every command's `Run` the context for it.
- **`app.PublicURL()`**, where browsers reach the app, for an email's links.
- **`PublicFrame`** (`@jwcarman/roux-web/navigation`): a customer's page, in the app's name, with a
  Print button, as a sheet that prints alone.
- **A DataList item's `hideWhenEmpty`** (catalog 0.13.0) leaves it out until its field has a value.
- **A DataList item's `detail`** (catalog 0.14.0): a text field that explains the value, behind a
  button after it (an alert icon when the value's tone is danger or warning), opening a popover
  headed by the label and value. A `delivery` format shows a contract `delivery` as Delivered,
  Sent, Sending or Not delivered, toned.

### Changed

- **`app.Assemble` stops what it started when a module fails to start**, in reverse, so a
  failed start leaves no outbox or server running.
- **Mail's delivery moved out of sign-in, into the outbox**: `emaillink.Message` is `mail.Message`
  and `emaillink.SMTPSender` is `mail.SMTP`, a provider the outbox hands each email to.
- **A deployed app names its mail provider.** Behind an `https://` `PUBLIC_URL`, `MAIL_PROVIDER`
  unset stops startup, listing `resend, smtp, inbox`; `SMTP_ADDR` has no default
  (`localhost:1025` was Mailpit's). An invitation's `linkSent` says the email was queued.
- **Mailpit is gone from the template**: `compose.yaml` runs Postgres alone, the dev server and the
  end-to-end suite use the inbox, and `e2e/tests/helpers.ts` reads it (`bounce(request, address)`
  reports a bounce).
- **The template needs Go 1.27.4** (`go 1.27.4` in its `go.mod`): Go 1.27.0's `net/http` and `crypto/x509` have
  known vulnerabilities (GO-2026-6859, GO-2026-6809, GO-2026-6617).
- **A DataList's values line up**: its labels share one column, as wide as the longest, and its `money` and
  `number` values sit flush right in even-width digits, as on a receipt.
- **`pgdb.Migrate` runs one migration given twice once** (two modules listing the same package's `Migration`),
  and refuses two different migrations of one name, naming it; the app and `rouxtest` kept the first of any
  name silently.
- **`cqrs.Module` brings the emailed links' table** (`roux-links`) beside the command log, and the
  email module mounts before every other module, so `k.Mail` is set for a feature's `Mount`.
- **`contract.gen.ts` is stricter.** A command input's required member is required, and a row's or
  an arg's choice is a union of its words (a command input's choice stays `string`, as a form sends
  it).
- **A malformed id in a read's args is a `400` naming the arg**, where a hand-written lookup
  answered `404`.
- **Amounts and counts line up at the end of a table's cells**: a DataTable's `money` and `number`
  columns, and a `TanstackTable` column with `meta: { align: "end" }`; a sortable one's arrow goes
  before its heading, so the words end over the values.
- **`roux-surface-types` finds the surfaces itself.** Given no file, it types every
  `*.surface.json` under `src/` at any depth, and an app with none yet passes, saying so; the
  template's scripts pass it no glob (the shell's reached one folder deep, and failed with `file
  not found` when nothing matched). A pattern left unexpanded is refused, naming the fix.
- **`npm run surfaces` refuses a component the catalog refuses**, naming each prop, where the page
  refused it when it rendered.

### Removed

- **`emaillink.Sender`, `emaillink.SenderFunc` and `emaillink.Config.Sender`**: the outbox delivers.
- **The `mailpit` service binding** and `E2E_MAILPIT_URL`.
- **`rouxtest.ContractFile`, `rouxtest.PermissionsFile` and `cqrs.TypeScript`.** The contract files
  are the source; see the upgrading guide's 0.12.0 to 0.13.0.

## [0.12.0] - 2026-11-28

### Changed

- **`formatDate`, and a `date` column, take either ISO form.** A day (`2026-03-01`) is written as
  before; a moment with its zone (`2026-11-28T22:11:49Z`) is written as the day it falls on where
  the organization is, in its locale. A screen's `format: "date"` column can show a stored
  timestamp, where it used to show the raw string. `formatInstantDate` is gone: use `formatDate`.
- **`make dev` no longer prints `child setpgid ... Operation not permitted`.** The template's
  `scripts/dev.sh` turns job control off once the server and Vite are started.
- **The guides and the skill show every app endpoint as a cqrs query or command.** The REST-style
  examples (`/api/labels`, `k.Handle` for a history, a feed or a picker's options) are rewritten as
  `queries/<name>` and `commands/<name>`. A handler is left only for what is not JSON, a file
  download.
- **`activityQuery(key, url, params?)`** takes the query's args beside the page, so a record's
  history is `activityQuery(key, "queries/planHistory", { id })`.
- **`activity.History` and `activity.Feed` read with a `page.Querier`**, the `db` a cqrs query's
  `Run` is given (a pool or a transaction still works).

## [0.11.0] - 2026-11-28

### Added

- **Every query and command names the page it came from.** roux-web's API client sends each request
  with the W3C `baggage` member `roux.page`: the route pattern on screen (`/customers/$customerId`),
  never the URL, which carries ids and searches. `AppShell` reads it from the app's router.
  `roux.operations` and the request's span record it as `roux.page`. The server reads only that
  member, records only a value shaped like a route pattern (anything else is `unknown`), and passes
  none of the baggage on.

## [0.10.0] - 2026-11-28

### Added

- **Every query and command is counted, and tagged with what people do.** `cqrs` mounts each
  endpoint with `app.Kit.HandleOperation`. It counts the `roux.operations` metric and tags the
  request's span with `roux.kind`, `roux.name`, `roux.outcome` (`done`, `refused`, `denied`,
  `failed`), `roux.role` and, when refused, `roux.refusal.fields`. A paged query's span also
  carries `roux.page.index` and `roux.sort.by`. Only names leave the app: never a value, an id, a
  search or a refusal's message. Nothing to write per feature. See the Telemetry guide.
- `authn.Principal.Roles`: the caller's role names, sorted.
- The template's `compose.yaml` passes `OTEL_EXPORTER_OTLP_ENDPOINT` and `OTEL_RESOURCE_ATTRIBUTES`
  to the app container, so `make up` can send to a collector and tag everything it sends
  (`solution.id=...`).

### Changed

- **`authn.Config.Permissions` is `authn.Config.Access`**: an `authn.AccessFunc` returning an
  `authn.Access` (roles and permissions), from one query, `authz.Service.AccessOf`.
  `authz.Service.PermissionsOf` and `authn.Host.PermissionsOf` are `AccessOf`. Apps built with
  `app.Run` set none of these.

## [0.9.0] - 2026-11-28

### Changed

- **A table can't be drawn with a pager that goes nowhere.** A `DataTable` whose `pageIndex` was not
  bound drew a pager, and Next page did nothing; the build passed. Now:
  - `pageIndex`, `sortBy` and `sortDirection` are required on every `DataTable` (the catalog is
    0.3.0), and `roux-surface-types` refuses any component missing a prop the catalog requires,
    naming it and showing the binding to add.
  - `<Surface>` refuses, when it renders, a table whose rows are not a query's answer or whose query
    doesn't read one of those three paths, naming the arg to pass. The route's test renders the
    surface, so the build's tests fail.

### Fixed

- **A paged query with `cqrs.NoArgs` takes its page from paths.** `query("customers", { pageIndex:
  d.customersArgs.pageIndex })` didn't compile when the query's args were `NoArgs`: NoArgs refused
  every key. Such a query now takes `pageIndex`, `pageSize`, `sortBy`, `sortDirection` and `search`,
  and no filters; a lookup with `NoArgs` still takes nothing.
- **A `CardList` shows its query's rows.** It read only a bare array, never the page a query answers
  (`{ data, pagination }`), so a CardList filled from a query always said "Nothing yet". It shows
  the page's records now.

## [0.8.0] - 2026-11-28

### Added

- **Navigation in a surface's binding.** `navigate(to)` binds an event to another page of the app,
  with no command (a list's "Add customer" button, a form's Cancel), and `{ navigate: to }` is the
  last `onSuccess` step of a command (Save, then back to the list). `to` is checked against the
  app's routes as a navigation entry's is: a route that doesn't exist, one with a `$param`, or a step
  after `navigate` doesn't compile. A refused command stays on its page.

### Changed

- **`make verify` does no work twice.** The front end installs only when its lock changed and builds
  only when a source did (it ran `npm ci` twice and built twice), and `e2e/run.sh` installs the
  Playwright suite's packages only when their lock changed. In a fresh app it went from 45s to 32s,
  28s on a repeat run.
- **golangci-lint is downloaded, once per machine.** `make lint` fetches the pinned release into
  Go's bin directory (`golangci-lint-v2.15.0`), checked against its SHA-256 in the Makefile, instead
  of building it from source into each app's `bin/`: about 1.5s instead of up to a minute, and every
  app on the machine shares it. A platform without a pinned sum, or a download that doesn't match,
  fails naming the fix.

## [0.7.0] - 2026-11-28

### Added

- **`rouxtest.ContractFile(t, path, endpoints...)`.** The contract test in one line: it writes
  `cqrs.TypeScript(endpoints)` to the front end's `contract.gen.ts` when the file differs and fails
  once so the change is committed, as `rouxtest.PermissionsFile` does for permissions.

### Changed

- **A new app ships the surfaces' setup.** The template has the A2UI SDK (`@a2ui/react`,
  `@a2ui/web_core`, `zod3`), the `surfaces` and `surfaces:check` scripts, Vite's `a2ui` and `zod3`
  chunks, the `.prettierignore` lines, `src/surfaces.ts`, an empty `src/contract.gen.ts` and
  `cmd/server/contract_test.go`, with `cqrs.Module{}` on. An app's first feature adds only its own
  files: the skill's recipe has no "once per app" step any more.
- **The app's endpoints are `endpoints()` in `cmd/server/modules.go`**, one argument per feature,
  as `permissions()` lists its permissions; the contract test reads it.
- **An empty contract has no empty interfaces.** With no queries or commands, `cqrs.TypeScript`
  writes `Queries` and `Commands` as `Record<never, never>`, which the app's lint accepts.

## [0.6.5] - 2026-11-28

### Changed

- **A new app carries roux's skill as files.** `create-roux-app` puts the skill in
  `.claude/skills/roux/`, at the app's roux version, copied as it is (the app's names are not put in
  it). Claude Code loads it with nothing to install, so a headless agent (`claude -p`) gets it too;
  it never installed the plugin the app's `.claude/settings.json` named, which the app no longer
  names.

## [0.6.4] - 2026-11-28

Not published: its release check failed (a test of the template export). 0.6.5 is the same
change.

## [0.6.3] - 2026-11-27

### Added

- **Service bindings: `bindings.Apply`.** A platform can mount its services as files
  ([servicebinding.io](https://servicebinding.io)) under `SERVICE_BINDING_ROOT`: `postgresql`, `smtp`
  (roux's own type) and `mailpit` set `DATABASE_URL` and `TEST_DATABASE_URL`, `SMTP_ADDR` (with
  `SMTP_USERNAME`, `SMTP_PASSWORD`, `MAIL_FROM`) and `E2E_MAILPIT_URL`. A variable already set wins;
  a binding that cannot be read, lacks an entry or shares its type with another stops startup,
  naming it. `pgtest` reads them too.
- **`.env`, and `app.LoadEnv`.** `app.Main` reads service bindings, then `.env` in the working
  directory, before anything reads the environment, never overwriting: a variable set wins, then a
  binding, then `.env`, then roux's defaults. `make dev`'s defaults give way to `.env` too.

### Changed

- **The template's `cmd/e2edb` is `cmd/e2eservices`.** It finds the Playwright suite's Postgres and
  Mailpit as the app finds its settings (bindings and `.env` included), makes `app_e2e`, checks
  Mailpit, and gives both to `e2e/run.sh`, which no longer sets `SMTP_ADDR` itself.
- **`make verify` runs fastest first.** The static checks (gofmt, `go vet`, golangci-lint, Prettier,
  ESLint and the new `npm run typecheck`), then the Go and Vitest tests, then the release build
  (`make build`), then the Playwright suite, so a formatting slip fails in seconds, not after the
  tests.

## [0.6.2] - 2026-11-27

### Added

- **`make verify` and `make services` in the template.** `make verify` runs every check an app has,
  stopping at the first failure: `make check`, the front end's format check, lint, coverage and
  build, then the Playwright suite. `make services` starts Postgres and Mailpit in Docker; `make dev`
  runs it.

### Changed

- **`make e2e` starts nothing.** It uses the Postgres and Mailpit it is given (`DATABASE_URL`,
  `SMTP_ADDR`, `E2E_MAILPIT_URL`), which default to `make services`' on this machine, and stops
  naming the address when one does not answer. The new `cmd/e2edb` makes `app_e2e` on that server,
  so the suite needs neither Docker nor Postgres's tools: with those and `TEST_DATABASE_URL` set,
  `make verify` runs in a container without Docker.

## [0.6.1] - 2026-11-27

### Fixed

- **`@jwcarman/roux-web` installs beside jest-dom 8.** Its optional peer `@testing-library/jest-dom` was `^7.0.1`,
  so npm refused it (ERESOLVE) in an app on jest-dom 8.0.0, the current one. It is `^7.0.1 || ^8.0.0`; roux, the
  template and Roux The Day test on 8.0.0 (which needs Vitest 5, as roux already does).
- **A surface `Form`'s fields check once on submit.** The extra `onSubmit` validator added in 0.6.0 repeated the
  `onBlur` check a submit already runs; it is gone, and nothing a person sees changes.

## [0.6.0] - 2026-11-27

### Changed

- `@jwcarman/roux-web` now lists `react-dom` as a peer dependency (the page width narrows before paint with its
  `flushSync`); install it beside `react`. `<TableView insetFooter>` is gone: a Card around a lone `DataTable` pads the
  table's footer and empty message itself, and a `DataTable` straight in a Column keeps its footer flush.
- **The look, as mockup B.** A `FilterChips` shows its `label` above the chips (still the group's accessible
  name), so a chips group lines up with the fields in its Row. A Button in a Row lines up with the bottom of
  the inputs beside it, not of the space each field keeps for a message. A DataTable alone in a Card fills it
  edge to edge, takes the Card's background, and pads its empty message. `AppShell` leaves the page background to the theme, so a raised theme's tinted page shows; the
  raised dark page is black and its cards `gray.950`, so inputs' borders stay visible on a card.

### Added

- **`FilterChips` in the catalog.** One filter as a row of chips, one chosen at a time: `label`, a bound
  `value` (text) and literal `options` of `{value, label}`. Choosing a chip writes its value to the path.
  For a short fixed list; `SelectField` stays for longer or growing ones. Needs no `Form`.
- **Catalog 0.2.0: `Stat` tone, a column's `emptyText`, buttons in Rows.** A `Stat` takes `tone`
  (`accent` or `danger`) and colors a non-zero number (zero, zero money and nothing stay plain). A
  DataTable column takes `emptyText`, shown muted when its value is `null`, `""` or an empty list, in any
  format. A Button in a Row takes its own width and lines up with the bottom of the fields beside it.
  `CATALOG_VERSION` is `0.2.0`.
- **Surfaces get the wide column: `useWidePage()`.** While any mounted component calls it, `AppShell`'s
  page is `6xl` wide instead of `3xl`; outside an `AppShell` it does nothing. `<Surface>` calls it, so
  surface pages are wide and built-in pages keep the narrow column.
- **An app names its default look: `app.Config.Look`.** `spa.Clean`, `spa.Friendly`, `spa.Bold`,
  `spa.Calm` and `spa.Classic` (a `spa.Look`: palette, shape, depth, fonts; the same five as roux-web's
  `LOOKS`, held in `contracts/looks.json`) or a `spa.Look` of your own; the zero value is `Clean`.
  It is the theme until the owner chooses (`Kit.DefaultTheme`, the users module's defaults), part by
  part. `Run` refuses an invalid `Look`. Roux The Day is `Friendly`.
- **The theme has a depth: `flat` or `raised`.** `spa.Theme.Depth` (`depth` in the page's theme and
  in `/api/roux/theme`, required on a save; migration `002_depth.sql`) and roux-web's `Depth`.
  `raised` tints the page and stands the cards on it with a soft shadow; `flat` is as before
  (Clean is `flat`). The Appearance page shows both on sample cards, and Friendly and
  Calm are `raised`. A theme written into a page without a `depth` is refused: update the server
  and the app together.
- **A feed can show only the app's kinds: `scope.Kinds(kinds...)`.** A kind is a type or any part
  of one up to a dot, so `activity.About(kid).Kinds("allowance")` is a kid's `allowance.*` rows
  and nothing else (not roux's `user.*`, not `allowances.*`). `Kinds()` with none, or a kind that
  could not be a type, is an error. A feed without it shows every kind, as before. Found by an
  agent keeping its own SQL for a family's allowance feed.
- **Typed queries and commands: package `cqrs`.** A feature's reads and changes are its ports:
  `cqrs.Query[A, R]` (a paged list, `GET /api/queries/{name}`, answering `page.Page[R]`),
  `cqrs.Lookup[A, R]` (one value) and `cqrs.Command[I, O]` (a change, `POST /api/commands/{name}`,
  answering `{result, events}`), served by `cqrs.Mount`, each its own kit route behind its
  permission. A query's args are `query`-tagged fields with an optional `oneof`; an unknown
  parameter or value is a `400` on it. A command's input `Validate`s itself and its `Run` gets the
  `pgx.Tx`. An `Idempotency-Key` header makes a command safe to repeat: the answer is stored in the
  command log (`cqrs.Module{}`) in the command's own transaction, and a repeat replays it with
  `Idempotent-Replayed: true`. `cqrs.TypeScript(endpoints)` writes the front end's
  `contract.gen.ts` (an interface per type, `Queries`, `Commands`, each one's events); a type it
  can't describe, two types of one name, or two endpoints of one name panic, naming them.
- **Surfaces: an app's feature screens as A2UI JSON.** roux's typed A2UI catalog
  (`@jwcarman/roux-web/a2ui`: `component(...)`, `PRIMITIVES`, `rouxCatalog`, `toA2ui`) and its
  Chakra implementation (`surfaceComponents`, `@jwcarman/roux-web/surface`). `surfaceTypes` and the
  `roux-surface-types` bin generate `<id>.surface.gen.ts` from a surface's JSON (the data at each
  path, what each event carries; `--check` for CI). `surfaces<Queries, Commands>(contract)` gives
  `bind`, which binds each path to a query or a local value and each event to a command, checked by
  the compiler against the generated types and the contract; `<Surface>` renders it on TanStack
  Query, refetching the queries a command's events affect, with an `Idempotency-Key` per attempt,
  field problems under their fields, a skeleton until every query has answered once and an inline
  error with Retry. `DataTable` pages, sorts (`sort`, writing `sortBy`/`sortDirection`), links a
  column to a route (`link`), and formats `time` and `list` cells. Needs `@a2ui/react`,
  `@a2ui/web_core` and `zod3` (optional peers).
- **Roux The Day's items list is a surface**: `items.surface.json` bound to the `items` and
  `itemCounts` queries and the `addItem` command, replacing the hand-written page and dialog.

### Fixed

- **A surface's `Form` submits as roux's forms do.** A `Form` was a plain box: Enter in a field did nothing (in Roux
  The Day's add bar only a click on "Add item" added), and its Button sent whatever the fields held. It is now roux's
  `form.Form` around its TanStack form, and its one solid Button is its submit: a click or Enter in a field checks
  every field, shows each failing check, and runs the Button's action only if all pass. An outline or ghost Button (a
  Cancel) runs its own action and never on Enter. A second solid Button in a `Form` shows an error in its place,
  naming the fix (make it outline or ghost).

### Documentation

- **Surfaces are how a feature's screens are built.** New guides: Queries and commands (the app's
  ports, idempotency, the contract), Surfaces (setup, drawing, generated types, the binding, the
  runtime, known limits) and Adding a primitive. "A feature" now builds a whole feature as a
  migration, a domain service, queries and commands, a surface and its binding; Forms and Tables and
  paging describe the React layer under the catalog. The skill's recipe does the same, proven by
  `check-recipe.sh`, and its check script regenerates `contract.gen.ts` and the surfaces' types.
- **Upgrading**: a guide and a skill card for moving an app to a new roux release, one release at
  a time. Each release lists both halves: roux's packages, and the template files that became the
  app's own and never change on their own. 0.4.0 to 0.5.0 is the first.
- **The README has a quick start**: create the app, `make dev`, sign in, then build with an agent.

## [0.5.0] - 2026-11-25

### Breaking changes

- **A user's history shows only roux's own `user.*` kinds.** `GET /api/roux/users/{id}/activities`
  (guarded by `users.read`) used to show every activity related to the user, so an app's private
  rows about a person, such as a kid's allowance entries, could be read by anyone with
  `users.read`, other kids included. An app's activity about a person now shows only in the app's
  own feed (`activity.Feed` with `activity.About(personID)`), under the app's own permission. Don't
  name an app's kinds `user.*`. Found by an agent's final review of an allowance feature.
- **roux-web's `historyQuery` is `activityQuery`** (`@jwcarman/roux-web/activity`), the same
  `(key, url)`: it now serves a feed's endpoint as well as a record's history. Rename the import and
  the calls. `ActivityList`'s error line reads "Could not load the activity."

### Added

- **An activity feed across records: `activity.Feed(ctx, db, names, req, scope)`**, newest first, a
  page at a time, with a scope that must be said: `activity.Everything()` or
  `activity.About(ids...)` (the activity anchored to or related to any of them, such as everything
  about one person). A scope never set, `About()` with no ids, or an empty id is an error, never the
  whole log. The app's endpoint picks the scope by its own permissions, and roux-web's
  `activityQuery` and `ActivityList` show it. Before, an activity page meant SQL of the app's own on
  `roux_activity`. `activity.History` is unchanged.


- **The organization's week start.** `ORG_WEEK_START` names the first day of the week (`Monday`, in
  any case); without it, the week starts where `ORG_LOCALE`'s region starts it (CLDR's data: Sunday
  for `en-US`, Monday for `en-GB`, Saturday for `ar-EG`). It travels in the organization context
  (`organization.Context.WeekStart`, a `time.Weekday`; `weekStart`, 0 to 6, in the browser), and
  roux-web's `firstDayOfWeek(day)` (`@jwcarman/roux-web/dates`) is the first day of the
  organization's week holding a day. `Calendar.WithWeekStart` sets it in Go. roux-web refuses a
  context without `weekStart`: roux-web and the server go up together.

- **`users.ActiveMembers(ctx, db)`**: every active member, by name, for a picker's options (an
  assignee); a feature serves them from its own endpoint instead of querying `roux_user_directory`.

### Changed

- **`make dev` is a live loop at <http://localhost:5173>.** It runs the server under
  [air](https://github.com/air-verse/air) (a Go tool in the app's `go.mod`, configured by
  `.air.toml`; rebuilt and restarted when Go, a migration or an email template changes) and Vite
  together (`scripts/dev.sh`), and sets `PUBLIC_URL` to the Vite address, so sign-in links, passkeys
  and cookies work through its proxy. One Ctrl-C stops both; if either exits, the other is stopped
  and `make dev` fails. Before, `make dev` served a built front end at `:8080` and Go changes needed
  a restart, with `npm run dev` run beside it for pages. Vite now fails rather than take another
  port when 5173 is busy. `make up` is unchanged, the app as deployed at `:8080`.
  The page Vite serves is the server's shell (`serverShell` in `vite.config.ts`, with the server's
  `FRONTEND_DIR=frontend`): the app's name, theme and organization filled in as a deployment does.
  Before, a page from Vite had them unfilled and asked the server for the organization, which
  needs a sign-in, so a signed-out page under `npm run dev` stopped at "Sign in to continue". The
  inline script in `index.html` carries the nonce placeholder itself (the build is unchanged), and
  the dev server listens on `127.0.0.1` only.

- **`make e2e` rebuilds the front end whenever it is out of date** (anything under `frontend/` newer
  than the last build; `npm ci` again when the lock changed), not only when there is no build:
  before, a page changed or merged after the first build was never tested.

- **`make lint` builds its own golangci-lint**, the version the Makefile names
  (`GOLANGCI_LINT_VERSION`, v2.15.0), into `bin/` the first time, so `make check` and the skill's
  `check.sh` never depend on what a machine has installed; before, they used whatever
  `golangci-lint` was on the `PATH` (`check.sh` skipped it when there was none). It is not a Go tool
  in `go.mod`: the linter's dependencies would be resolved together with the app's.

- **A new app's first branch is `main`** (`create-roux-app`), unless git's `init.defaultBranch`
  names another; it was git's built-in default, `master`, where nothing was set.

- **A release no longer waits on the Go module proxy.** The release workflow's proxy job is gone:
  asked for a tag seconds after it was made, the proxy cached "not found" for half an hour and held
  up the starter (0.4.0's). The starter now resolves roux's `go.sum` from the tag on GitHub
  (`GONOPROXY`, `GONOSUMDB`), which gives the hash the checksum database records.

### Fixed

- **No "Encountered a script tag" error in the browser console.** next-themes' before-paint script
  (inside roux-web's `ColorModeProvider`) is now an inert data block: in a single-page app React
  renders it and never runs it, and warned about that on every load. `index.html`'s own inline
  script still sets light or dark mode before the first paint.

### Documentation

- The skill and guides, from a test run of an agent building two features on 0.4.0:
  - When a list is long: one that grows as the app is used (tasks, entries, anything with a date) is
    paged by the server even while it is short.
  - The recipe's Go test has a not-found test of its own: an unknown id, a non-UUID id and a deleted
    row are `404` on every route with an `{id}`. The frontend's coverage gate forces failure paths;
    nothing forced the Go ones.
  - A route's `validateSearch` returns every key (`undefined` when bad): the router lays it over the
    raw URL, so a key left out let the bad value through. The dates card points to `dateSearchOf`.
  - jsdom: a closed Chakra dialog stays in the page (`data-state="closed"`), a checkbox's state is its
    root's, and a refused optimistic toggle is put back after the failure toast.
  - The references name every export, so an agent need not read roux's source to confirm one; the
    TypeScript language server may not start with TypeScript 7, and `npm run build` is the type check.
  - A new app's Claude Code settings install roux's skill when the folder is trusted; the starter
    and the guides no longer say to run `/plugin install`.

## [0.4.0] - 2026-11-25

### Breaking changes

- **roux's server is Go.** The Spring Boot runtime (the Maven modules, the BOM and the archetype)
  is gone; `github.com/jwcarman/roux` is a Go module at the repository root, its endpoints under
  `/api/roux`. `@jwcarman/roux-web` keeps its name and talks to the Go server. A new app starts with
  `npm create @jwcarman/roux-app <name>` (Go and React; Go 1.27, Node 20 or later). An app built on
  0.3.0 or earlier stays on the Java line: there is no migration path, and its Maven artifacts remain
  on Maven Central. The guides and the Claude Code skill describe the Go runtime only.

### Security

- **`github.com/klauspost/compress` is v1.20.2** (from v1.19.1), in roux, the template and Roux The
  Day: v1.19.1 can panic on malformed compressed input (GO-2026-6865), reachable through the
  Prometheus metrics handler. CI now runs `govulncheck` on roux and the template, and the repository
  has CodeQL scanning and Dependabot security updates.
- **`github.com/go-jose/go-jose/v4` is v4.1.6** (from v4.1.4; Dependabot's high and medium
  advisories), in roux, the template and Roux The Day.
- **`qs` 6.17.1 and `minimatch` 11.0.1** through npm `overrides` in roux-web's workspace, the
  template's front end and Roux The Day's: both come in only through Stryker, which pins the
  vulnerable lines. Development tools only; nothing in an app's bundle changes.

### Added

- **The mail server is checked at startup,** in the background so startup never waits on it: roux
  connects, secures the connection and signs in, sending nothing, and logs `mail server ready` or an
  ERROR naming the cause (`emaillink.SMTPSender.Check`). An `SMTP_ADDR` that is not `host:port`, or a
  `MAIL_FROM` that is not an address, stops startup. An email that fails to send is now logged as an
  ERROR, not a WARN: nobody can sign in until it is fixed. The email module now drains at shutdown,
  so a sign-in email accepted a moment before still goes out.

- **`make up` runs the app in Docker as a deployment does:** the image built from the Dockerfile,
  beside Postgres and Mailpit (a new `app` service in `compose.yaml`, under the `app` profile);
  `make down` stops it. CI builds the template's image and runs that stack, checking that a sign-in
  email arrives (`scripts/check-image.sh`).

- **`npm run lint`, `format` and `format:check` install `frontend/lint-tools` when it is missing,**
  instead of failing with "No such file or directory".

- **The users module mounts first,** whatever the order of the module list, so
  `k.Organization()` and `k.ShellTheme` are the app's own settings in every module's `Mount` and
  `Start`, not UTC and `en-US`. The guides and the skill no longer warn about module order.

- **An app can reword any of roux's emails** (`authn/emaillink`): each email is now a pair of Go
  templates (`<name>.txt` with its subject, `<name>.html` in a shared `layout.html`), and a file of
  the same name in the app's `cmd/server/emails/` replaces roux's. `app.EmailLinkFromEnv(appName,
  emails)` takes the folder (`emaillink.Config.Templates`); the template embeds it, with a README
  naming each email and its values. Every email renders once at startup: a misnamed file, a missing
  subject or body, or an unknown value stops the server naming the file. roux's own emails read and
  look exactly as before.

- **`make dev` runs an app**, in the template and Roux The Day: PostgreSQL and Mailpit, the front
  end built once, and the server at `http://localhost:8080` with development settings (a
  development `CODE_SECRET`, the compose database, `owner@example.com` as the first owner), each of
  which gives way to the environment. `create-roux-app`, the guides and the skill all say `make dev`.
- **`make e2e` runs the Playwright suite** (`e2e/run.sh`) against a fresh copy of the app on port
  8099 with its own database, leaving `make dev`'s data alone. The template's suite was still
  written for the Java build and failed at once; both apps' suites pass against the Go server.
- **`SMTP_USERNAME` and `SMTP_PASSWORD`,** the mail server's login (both or neither), so SendGrid,
  SES and the like work.
- **One line says the app is up:** `Team Planner is up at http://localhost:8080`, with the roux
  it was built with (`roux=v0.4.0`, or `local (../)` against a checkout), Go's version and the
  address. It replaces `listening`.
- **`PASSKEYS`** (`true` or `false`, default `true`) turns passkeys off.
- **The template's front end has Prettier and ESLint** (`npm run format`, `format:check`, `lint`),
  with roux-web's settings, in `frontend/lint-tools/`; CI checks both. The skill's `check.sh` runs
  them, writing Prettier's fixes as it does gofmt's.
  Roux The Day has the same. ESLint now refuses a second import from one module
  (`no-duplicate-imports`), in roux-web too.
- **A container image for every app.** The template has a `Dockerfile` (the front end built, then
  embedded in a static server on distroless `nonroot`: no shell, not root, about 46 MB), a
  `.dockerignore` and `make image`; a test keeps the build stages on pinned releases and the server
  on distroless as nonroot.
- **`pgdb.Rollback(ctx, tx)`,** to defer after `Begin`: it undoes a transaction that was not
  committed and logs a rollback that fails, so a deferred rollback needs no ignored error.
- **Light and dark mode in roux-web.** `ColorModeProvider`, `ColorModeButton` and
  `ColorModeSwitch` (for the account menu) are in `@jwcarman/roux-web/theme`; `next-themes` is a
  peer dependency, which a template-made app already has. The template's `shell/colorMode.tsx` is
  gone.
- **`signedInAs(permissions)` in `@jwcarman/roux-web/testing`:** the server's answers to the
  session's two requests for `TEST_USER` holding the permissions, or for nobody (`null`). The
  template's `renderRoute` uses it.
- **`@jwcarman/roux-web/users`: the users API client.** roux's server shapes (`User`,
  `UserDetail`, with `email` and `role` nullable as the server sends them), its rules
  (`invitationSchema`, `renameSchema`), `usersApi`, the queries (`userQuery`, `usersPage`,
  `userActivitiesPage`, `invitableRolesQuery`) and mutations (`inviteUser`, `changeUserStatus`,
  `renameMe`), with their keys in `userKeys` under `["roux", ...]`. The template's pages and forms
  stay the app's own and use it; its `users.ts` keeps only the role labels (`roleLabel`), and
  `api.ts` and the users and roles keys are gone. An app made before this can do the same.
- **The front end's permissions generated from the server's, and the grants checked.**
  `rouxtest.PermissionsFile(t, path, permissions...)` writes `frontend/src/permissions.gen.ts`
  (a constant per permission, and `PERMISSIONS`), failing once when it was stale so the change
  is committed; `rouxtest.CheckGrants(t, db, permissions...)` fails when OWNER lacks one or a role
  is granted one nobody declares. `app.RouxPermissions()` is roux's own. The template's
  `cmd/server/permissions_test.go` runs both over every migration the app runs; an app lists
  its permissions in `permissions()` in `modules.go`, roux's then its own.
- **Active members by id, for a feature that refers to people.** `users.MustBeActive(ctx, db,
  field, ids)` refuses ids that are not active members (400 on the field, "Must be active members
  of the team"); `users.Members(ctx, db, ids)` names them, by name, with whether each is still
  active.
- **`rouxtest`, for an application's own tests.** `rouxtest.New(t, schema, migrations...)` is
  the app's features over a fresh schema with roux's tables; `Role(name, permissions...)`,
  `Person(name, role)`, `Deactivate`, `At(moment)`, `Migrate` and `Kit()` (to mount the app's
  routes) on top of authntest's signed-in browsers.
- **A paginator for a table or view, as jpa-utils' in Java.** `page.New(page.ListConfig{From,
  Columns, Sorts, DefaultSort, Search, Scan})` declares a list once; `Check` runs its queries at
  startup so a misspelled column fails there; `Page(ctx, db, req, search, filters...)` returns a
  page with the count, the search (`page.Contains`, `Prefix`, `Exact`, every word in some field),
  ORDER BY with `id` as the tiebreaker, LIMIT and OFFSET. Filters are `page.Where("day < ?",
  today)` and `page.WhereIf(cond, ...)`: SQL text is a constant, values are always arguments.
- **An app's whole `main` in one call.** `app.Main(app.Config{Name, DisplayName, Frontend,
  Modules})` sets up logging and telemetry, the health probes, the database, the modules, the
  front end and a bounded server, and shuts down gracefully; `app.Run(ctx, cfg)` is the same
  without the signals and the exit. The template's `main.go` is that one call: an app made before
  this can replace its `run` with it, keeping `modules`.
- **Guarded routes in one call.** `kit.Handle(pattern, permission, fn)` mounts an application
  route behind the CSRF check, a sign-in and the permission, so no route is mounted half
  guarded; an empty permission panics at startup. `kit.HandleSignedIn` is for anyone signed in,
  `kit.HandlePublic` for anybody. `Mux.Handle` still mounts a route as it is, but startup logs
  a warning naming each one (`Mux.Unguarded`); `Mux.HandleGuarded` is for a handler that guards
  itself.
- **Sessions have a lifetime.** `authn.Config.SessionLifetime` (default 12 hours) ends a session
  however busy it is, so a stolen cookie kept warm still dies. `authn.EndSessions` ends an
  identity's sessions inside a transaction.

- **"An email address was added" email.** Confirming a new address emails every address already
  on the account, with the new one masked, as replacing one does: an added address is a way in.
- **"An API key was made" email.** Making or rotating a key emails the owner
  (`apikey.Config.Notify`, wired to `emaillink.Method.APIKeyMade` by `app.APIKeysFromEnv`), as
  adding a passkey does.

- **`app.Server`**: the HTTP server with every connection bounded (headers 10 s, request 30 s,
  answer 60 s, idle 120 s) and, over HTTPS, HSTS for a year. The template's `main` uses it: an
  app made before this sets only `ReadHeaderTimeout`, so change its `http.Server` to
  `app.Server(addr, handler, secure)`.

### Changed

- **`CODE_SECRET` is checked at startup.** A secret weaker than about 128 bits (its length times
  log2 of the character kinds it uses) logs a warning naming `openssl rand -base64 32`. The
  development secret `make dev` sets is not warned about, but the server refuses to start with it
  when `PUBLIC_URL` starts with `https://`, a real deployment.

- **The startup lines for sign-in with a provider and for bearer tokens, when off, say what the
  feature is and how to turn it on** (`OIDC_PROVIDERS_FILE`; `JWT_ISSUER` and `JWT_AUDIENCES`),
  not just which setting is missing.

- **Breaking: a setting roux cannot use stops startup.** Before, each of these started an app in
  which nobody could sign in, with at most a line in the log:
  - without `CODE_SECRET`, sign-in and everything built on it were off; it is now required;
  - without `DATABASE_URL`, the pages were served alone; a module with tables now refuses to start
    without it;
  - with no one able to manage the team and no `OWNER_EMAIL`, nobody could ever get in; that now
    stops startup, saying to set `OWNER_EMAIL` and `OWNER_NAME`.
  `app.EmailLinkFromEnv` no longer returns nil, and the template's `modules()` lost its two early
  returns.
- **Breaking: booleans are `true` or `false`, and durations have a unit.** `API_KEYS=false` turns
  API keys off (`off` was the only word that did, so `API_KEYS=false` left them on);
  `SMTP_ALLOW_PLAINTEXT` and `TRACE_TRUST_INBOUND` refuse `TRUE`, `1` or `yes` instead of reading
  them as false; and `SHUTDOWN_DELAY=30` is refused instead of meaning no delay.
- **Breaking: passkeys follow `PUBLIC_URL`** and are on by default. The relying party is
  `PUBLIC_URL`'s host and its address is allowed, so `http://localhost:8080` works in development
  with no setting; before, the default origin was `https://<rp id>`, which development never
  matched. `PASSKEY_RP_ID` now only names a parent domain, and `PASSKEY_ORIGINS` adds origins.
- **Breaking: `permissions()` is `slices.Concat(app.RouxPermissions(), labels.Permissions, ...)`.**
  The guides showed `append(..., labels.Permissions...)` with "one more `...` per feature", which
  does not compile for a second feature: Go takes one spread per `append`.
- **A route's permission must be one some role holds.** `kit.Handle("GET /api/items",
  "items.raed", ...)` used to mount a route that answered `403` to everyone; startup now stops,
  naming the route and the permission.
- **Breaking: an API path is always relative to the API.** `getJson("/items")` used to call
  `/items`, outside the API, where the page answered HTML and the call failed as bad JSON. A path
  starting with `/` now throws, naming the path to write (`"items"`); roux's own endpoints are
  `"roux/..."`, and `ORGANIZATION_PATH` is `"roux/organization"`.
- **A form field's schema must be one of roux's rules.** A field whose schema was plain Zod
  (`z.string()`), or a rule behind `.transform`, showed no required indicator and no `maxLength`,
  without a sign; it now throws when it renders, naming the field and the fix. A checkbox's
  `z.boolean()` is the exception.
- **Breaking: the `apperr` package is gone.** Its sentinels (`ErrNotFound`, `ErrConflict`, ...)
  were a second way to answer a refusal, beside `problem`, and answered a bare `Not found`. Return
  `problem.NotFound("No such item")` and its siblings.
- **Breaking: roux-web's test helper `invariantViolation` is `badRequest`,** the name of what it
  stands for on the server (`problem.BadRequest`).
- **The browser's `Problem` keeps `code` and `traceId`,** which the server sends and `problemOf`
  used to drop.
- **Comments and messages name roux, not its Java ancestors:** no more `who`, Spring or
  `roux.money.currency` (the money error now says to set `ORG_CURRENCY`); sign-in's errors say
  "the server answered". `feature.md`'s steps are numbered in reading order.
- **Breaking: a list's row struct is its select list.** `page.ListConfig` loses `Columns` and
  `Scan`: each field of the row names its column with a `db` tag, and pgx fills the row by name, so
  there is no scan code to keep in step. A field without a tag, or a tag that is not a plain column
  name, makes `page.New` panic, naming the field and the tag to write. A value in another form
  than the database keeps it (a date as `2026-11-24`) is the view's work (`to_char`).
- **`emaillink.Method.EnsureIdentity` is one transaction:** the identity and its address commit
  together, so a failure between them can no longer leave an identity nobody can sign in as.
- **SMTP on port 465 speaks TLS from the first byte** (implicit TLS, RFC 8314); any other port
  is upgraded with STARTTLS, as before. The email guide's new "Sending for real" shows an email
  service (Postmark, SendGrid, SES and the like) set up through its SMTP endpoint.
- **A client that went away is no error:** a handler that returns its request's cancellation after
  the client left (a page left mid-request) answers 499 (`api.StatusClientClosedRequest`) and logs
  at DEBUG, instead of a 500 logged as an unhandled ERROR. A cancellation while the client still
  waits is still a 500.
- **Rows are read by name everywhere:** the feature recipe's `Label`, `users.Member` and the
  guides' examples tag each field with its column and use `pgx.RowToStructByName`; no list of
  columns has to match a struct's field order.
- **Breaking: `list.Check` belongs in the list's test,** not in a module's `Start`; the test reaches
  the list through an `export_test.go`. Roux The Day's items module has no `Start` any more.
- **The users list is a `page.New` list:** its sorts are logical names mapped to their SQL, and its
  search is `page.Contains` on name and email.
- **Breaking: roux-web's human check is gone** (`HumanCheckOptions`, `HumanCheckFailed`, the
  `Who-Human-Check` header): no server ever read it. `auth.email.send` takes only the address.
- **Sign-in refusals are logged at Info:** an unknown address, a wrong or used code, a deactivated
  person. They were at Debug, so a sign-in that silently did nothing left no trace at the default
  level.
- **The Keycloak realm file is `deploy/keycloak/realm.json`.** `create-roux-app` renamed `roux-app`
  inside `compose.yaml` but not the file's name, so the `oidc` profile mounted a missing file. The
  template export now refuses a file whose name says `roux-app`.
- **Releases are tagged `v0.4.0`**, as the Go module proxy requires (npm still gets `0.4.0`). The
  release workflow no longer deploys to Maven Central: it checks the tag and the changelog, builds
  the module, asks the Go module proxy for the release, publishes roux-web, then bundles the starter
  with its `go.sum` and lock resolved against the published release and builds it before
  publishing. The template's export and the packed starter are tested in CI again.
- **`create-roux-app` makes a Go app**: no Maven wrapper; it calls the directory the app's Go module,
  prints the Go way to start the app, and takes `${` in a name (it was a Spring placeholder).

- **The Appearance page offers all five shapes at once** (square, slightly rounded, rounded, very
  rounded, extra rounded): "More options" no longer hides two of them.

- **The template's development services stay on this machine.** `compose.yaml` publishes every
  port on 127.0.0.1 only and pins each image to a release (Postgres 17.6, Mailpit v1.34.0,
  Keycloak 26.0.8, otel-lgtm 0.41.1, the collector 0.165.0); a test in `cmd/server` reads the file
  as YAML and keeps it so, whichever way a port is written.
- **Plain HTTP for a real host must be on purpose.** A `PUBLIC_URL` of `http://` for a host other
  than this machine stops startup, saying to serve over HTTPS, unless `COOKIE_SECURE=false` says
  so; then a warning is logged. Localhost is unaffected.
- **A client's trace is linked, not joined.** `telemetry.HTTP` starts each request's own trace,
  linked to any `traceparent` the client sent, and takes in no client baggage: anyone may send
  those headers. Behind a gateway that starts the traces, `TRACE_TRUST_INBOUND=true` continues
  them as before.
- **API answers are `nosniff` and `no-store`** unless their handler sets its own caching, and a
  static file opened on its own (a stray `.html` or `.svg`) is sandboxed by its own CSP (a script is not, so it can run as a worker).
- **Managing users reaches only the people beneath you.** Every change to a person (role,
  deactivate, reactivate, rename, sign out everywhere) needs, for an owner, `users.owners` and a
  recent sign-in, as making an owner does; for anyone else, every permission they hold. Otherwise
  it is a 403. Inviting someone or changing a role refuses a role holding a permission the caller does
  not (400 on `role`), so granting `users.manage` or `users.invite` to a lesser role cannot
  escalate.
- **A bearer token needs a recent sign-in to make or rotate an API key,** as a browser does: the
  token's `auth_time`. A leaked access token could otherwise turn itself into a key lasting a year. An
  `auth_time` later than the token's issue time (beyond a minute's skew) is not believed.
- **Deactivating someone ends their sessions at once,** not at their next request: reactivated
  before then, they used to come back signed in.
- **Dead sessions are cleared.** A sign-in deletes sessions that ended, idled out or outlived
  their lifetime more than 30 days ago.

### Fixed

- **The address confirmation email showed `%!(EXTRA string=...)`** after its first sentence and
  on its button: a format string with no place for the app's name. It reads cleanly now.

- The Dockerfiles install the front end with `npm ci --ignore-scripts`: no package's install script
  runs in the image build.
- `app.Run`'s shutdown keeps the context's values (`context.WithoutCancel`) instead of starting from
  `context.Background()`.
- A JWT test minted its tokens' `iat` from the real clock and `auth_time` from the test's clock,
  so it failed once the real date passed the test's.
- **A huge `pageIndex` is an empty page,** not a 500: the offset stops at Postgres's limit
  instead of overflowing negative.
- **Error answers name no Go types.** A body that does not decode says what is wrong in the
  client's terms ("item has the wrong type", "a member this endpoint does not take: x", 413 for
  over 1 MiB), and an `apperr` sentinel answers with its own words only, not the context it was
  wrapped with.

### Documentation

- **The skill's lists card is built by CI.** Its server side is now the paged list of the recipe's
  `labels` feature, and `check-recipe.sh` builds and tests it with the recipe, so what it shows
  compiles and passes.

- **The guides describe the Go server.** Every guide's server half is rewritten for Go: making an
  app (`app.Main`, its modules and every environment variable), a feature's server side (now
  `features.md`, in place of `entities.md`: migrations, the module, the input, the service, the
  handlers and the test, from an example built and tested in a copy of the template), errors as
  `*problem.Problem`, permissions and the permissions tests, users, paging with `page.New`, money,
  dates, the activity log, email and `rouxtest`. The browser halves name the Go server's paths
  (`/api/roux/...`) and roux-web's own sign-in client.
- **A docs site**, built with MkDocs Material and published to GitHub Pages
  (<https://jwcarman.github.io/roux/>), with `llms.txt` and `llms-full.txt` for coding agents and
  a page on the Agent Skill.
- **Every guide and the skill's cards use Roux The Day's domain** (items, labels, contacts, a
  person's profile) in place of the dojo's students, ranks, coaches and classes; a new app's
  example name is `team-planner`. The README and the docs' home page say roux is written for agents.
- **The recipe and the features guide build `labels`** (a name and a colour, for tagging a team
  planner's items) instead of the dojo's ranks; the recipe check now lints the recipe's front end.
- The docs' home page and the README show roux's mark.
- **The Agent Skill is rewritten for the Go server.** Its recipe builds a feature end to end (the
  migration, module, input, service, handlers and Go test, then the browser's module, dialog, page,
  route and tests), every block copied from code CI builds into the template and checks.
  `scripts/check.sh` runs an app's checks in the order the build needs (gofmt, the permissions
  file, vet, golangci-lint, the Go tests when a database is reachable, the frontend's tests and
  build) and names what it skipped. The cards (errors, forms, lists, permissions, users, tests, app
  setup, money, dates, the activity log, email) name the Go API. CI checks that every public name,
  Go and TypeScript, is in the guides and the skill, and that every Go name they write exists.
- **`@jwcarman/roux-web/auth` and `@jwcarman/roux-web/users` are documented** (The shell, Users),
  as are colour mode's `ColorModeProvider`, `ColorModeButton` and `ColorModeSwitch`.

## [0.3.0] - 2026-11-24

Upgrading from 0.2.0: read **Breaking changes** first. Each entry says what a roux app changes.

### Breaking changes

- **who 0.26.0 (was 0.15.0), brought by the starter.** `roux-spring-boot-starter` brings
  `who-spring-boot-starter`, both sign-in methods (`who-email-link`, email links and typed codes, and
  `who-passkey`), `who-admin` and `who-email`: drop your own who dependencies, or keep them without a
  version. `@jwcarman/who-client` is 0.25.0. Read who's
  [upgrading guide](https://github.com/jwcarman/who/blob/0.26.0/docs/guides/upgrading.md) for the
  full list. What changes for a roux app:
  - Sign-in needs its settings, or startup fails: `who.email-link.link-base-url`,
    `who.email-link.code-secret`, a way to send email, and `who.passkey.rp-id`.
  - who's endpoints are under `/who` and REST-shaped, with no aliases: `/ott/generate` is
    `/who/email/send`, `/logout` is `/who/logout`, and the person's own things are under `/who/me`
    (`/who/me/sessions`, `/who/me/passkeys`, `/who/me/email-addresses`, `/who/me/accounts`,
    `/who/me/api-keys`; a passkey is registered with `POST /who/me/passkeys/options` then
    `POST /who/me/passkeys`). `@jwcarman/who-client` has the account calls under `client.me.*`.
  - `/who/me` and the admin endpoints are Spring MVC controllers: the app's `authorizeHttpRequests`
    rules apply to them (never deny `/who/**`), and an app controller on their paths, a path prefix
    or `spring.mvc.servlet.path` that moves them fails startup. An app with no `SecurityFilterChain`
    of its own gets who's.
  - Under `/who`, who answers every error itself as Problem Details (`type` `urn:who:error:<code>`,
    `title`, `status`, `detail`, `code`); `invalid-request` replaces `invalid-admin-request`,
    `invalid-api-key-request` and `invalid-invitation`. `WhoProblemsAdvice` answers only who's
    exceptions on the app's own endpoints (sign-in failed, reauthentication required).
  - Email: `who-email` renders who's emails and roux-email finishes them (see Added). SMTP delivery
    stays the app's choice: add `who-email-smtp` beside `spring-boot-starter-mail`, or write a
    `WhoEmailSender`, which now only delivers a rendered `OutgoingEmail` (`to`, `subject`, `text`,
    `html` or null, `source`). `EmailLinkSender` is `WhoEmailSender`; `MailWhoEmailSender` is
    `SmtpWhoEmailSender`; `WhoEmailTemplates` is `WhoEmailTemplatesContributor`. `who.email.from`
    replaces `who.email-link.from` and `who.passkey.from`; subjects are message keys
    (`who.email.<template>.subject`).
  - Libraries' tables are created by [migratory](https://github.com/jwcarman/migratory) 0.1.0, which
    who brings, before the app's changelog. Remove the include of who's changelog
    (`classpath:org/jwcarman/who/db/who-changelog.xml`) from the master changelog, and the
    `who.initialize-schema` setting; paths are unchanged, so an existing database runs nothing again.
    who adds a `who_session` table. `spring.liquibase.enabled=false` turns off only the app's
    changelog and `migratory.enabled=false` the libraries' (the app then includes their changelogs),
    so a test profile that kept Liquibase off the database sets both. `spring.liquibase.drop-first`
    fails startup; `migratory.drop-first=true` rebuilds a development database instead.
  - A passkey label is 1 to 64 characters, not blank, with no control characters.
- **Roles and permissions** (`docs/guides/roles.md`):
  - Set `roux.owner.email` and `roux.owner.name` (both required; startup fails naming the missing
    one). While no active identity holds `OWNER`, roux creates one at startup. Delete the app's own
    owner bootstrap.
  - Set `roux.roles.invitable` to the roles an invitation may give. It is empty by default, so every
    invitation is refused until it is set; `OWNER` may not be listed.
  - The app's roles move to a Liquibase changeset that creates them and grants their permissions by
    name (`ON CONFLICT DO NOTHING`), and grants `OWNER` the app's own permissions. Remove startup
    code that creates or syncs roles.
  - Deactivating someone or removing a role goes through who-admin's `LastAdminGuard`, which refuses
    to leave no active identity that may manage people (only `OWNER`, by default). roux answers
    `LastAdminException` as a `409` with code `last-admin`.
- **Users** (`docs/guides/users.md`): roux-users, in the starter, keeps each user's name and serves
  the users endpoints (see Added). Delete the app's own profile table, user directory, invite endpoint
  and actor names; move each profile's name into `roux_user` in a changeset; grant `users.*` to the
  app's roles and list `RouxUserPermissions` in its roles test.
- **The organization's time zone and locale** (`docs/guides/dates-and-time.md`):
  - Set `roux.organization.time-zone` (an IANA zone, `America/New_York`) and
    `roux.organization.locale` (a BCP 47 tag, `en-US`). Both are required; startup fails naming a
    missing or unknown one, a fixed offset (`+05:00`, `UTC+3`) for the zone, or a tag written another
    way (`en-us`).
  - In `main.tsx`, `await loadOrganization()` and `startDayWatch(queryClient)` before `render`; in the
    Vitest setup, `beforeEach(() => setOrganization(testOrganization()))`.
- **roux serves the app's shell** (roux-spa, in the starter). `static/index.html` must carry the four
  placeholders `__CSP_NONCE__`, `__APP_THEME__`, `__APP_NAME__` and, after `#app-theme`,
  `<script type="application/json" id="app-context">__APP_CONTEXT__</script>`; a page without them
  fails startup. Delete the app's own shell controller, its header writer, and any page paths listed
  in `who.security.public-paths`: roux answers every page URL with the shell, nonce and
  Content-Security-Policy included (see Added).
- **roux-web's list components take the resource module's query**, not a key plus a fetch function.
  `pageQuery(queryKey, (params, signal) => ...)` now builds it and returns a `PageQuery<T>` (`queryKey`
  and `fetch`); the old `pageQuery(params)`, a URL query string for an export link, is
  `queryStringOf(params)`. `QueryTable` and `useQueryTable` take `query: PageQuery<T>` (replacing
  `queryKey` and `query`), `InfiniteList` takes it in place of `queryKey` and `fetchPage`, and
  `InfiniteSelect` in place of `queryKey` and `queryFn` (`InfiniteSelectQuery` is gone; its
  parameters are `PageParams`). `SimpleQueryTable` takes `query` as the list's TanStack query options
  (pass the module's `queryOptions(...)`). Every page fetch receives the `AbortSignal`, so a page no
  longer needed is cancelled.
- **roux-web has new peer dependencies:** `date-fns` `^4.4.0`, `@tanstack/react-router`
  `^1.170.46`, `@jwcarman/who-client` `^0.25.0`, `culori` `^4.0.2`, `@emotion/cache` `^11.14.0`, and
  the fonts `@fontsource-variable/inter`, `lora` and `nunito` `^5.3.0`. The browser test kit's
  (`vitest`, `msw`, `@testing-library/react`, `@testing-library/jest-dom`) are optional.
- **`NotFoundException` takes a format pattern and its arguments**, as `ConflictException`,
  `InvariantViolationException` and `InvalidFieldException` do: `new NotFoundException("No student %s",
  id)`. A call with a plain message compiles and reads as before; code compiled against 0.2.0 must be
  recompiled.

### Added

- **`npm create @jwcarman/roux-app acme-gym` starts a new app** (`@jwcarman/create-roux-app`): roux's
  app template at the same release, named after its directory (or `--name "Acme Gym"`), with a Maven
  wrapper and a first commit. Its roles test is `PermissionsTest` (the grants, on the database) and
  `PermissionsListTest` (writes `permissions.gen.ts` without Docker), both reading
  `PermissionClasses.ALL`. `docs/guides/getting-started.md` opens with "Start a new app".
- roux's features are modules of their own, each switched on by its jar (the auto-configuration stays
  in roux-autoconfigure). The starter and roux-bom carry them all, except `roux-theme` and `roux-test`,
  which an app adds itself:
  - `roux-validation`: `@Phone` (the browser's `phone()` rule, the same pattern `Phone.PATTERN` and
    message, held to the same examples by `contracts/phone.json`), `@NotInFuture` for a `LocalDate`
    (`Must not be in the future`, against the organization's today) and class-level
    `@After(field, other, otherLabel)` (`Must be after {other}` on the later field; `LocalTime`,
    `LocalDate`, `Instant`, numbers, any `Comparable`), with roux's validation messages.
  - `roux-jpa`: `Versions.require(entity, request.version())`, the stale-version check every edit
    makes (no version is a field error on `version`, an old one the 409). `IdentityAuditor`,
    registered for you, records the signed-in identity's id (or `"system"`, or
    `roux.auditing.system-auditor`) in `@CreatedBy` and `@LastModifiedBy`, so an app writes a plain
    `@EnableJpaAuditing`; an `AuditorAware` of its own is kept. `@CreatedDate` and
    `@LastModifiedDate` come from the app's `Clock` bean (`ClockDateTimeProvider`).
    `Idempotent.insert(entityManager, key, exists, insert)` takes a transaction-scoped PostgreSQL
    advisory lock on the key, then checks and inserts, so a race never meets the unique constraint.
  - `roux-spa`: the app's shell for any page URL, so a route is written once, in the frontend. A GET
    or HEAD that accepts `text/html`, has no file extension and is not under `/api`, `/who`,
    `/assets`, `/actuator`, `/.well-known` or `/error` (or `roux.spa.excluded-paths`) gets
    `index.html` with the request's nonce, the theme and the app's name, `Cache-Control: no-store`
    and a strict Content-Security-Policy, extended only by `roux.spa.csp.*` properties (a wildcard or
    an unsafe keyword stops startup). `/assets/**` is cached for a year, and `/index.html` and
    `/assets/**` are who's public paths. The theme comes from a `ShellThemeSource` bean or the
    `roux.theme.*` properties.
  - `roux-organization`: `OrganizationCalendar` (`today()`, `thisMonth()`, `now()`, `todayEndsAt()`,
    `zone()`, `locale()`, from the app's `Clock` in the organization's zone), `OrganizationContext`,
    and `GET /api/organization`. The shell writes the context into the page (`#app-context`).
  - `roux-roles`: `RouxRoles.OWNER`, created by its changelog with who-admin's permissions; the first
    owner; `UserInvitations` (invite by name, with the app's own writes in the invitation's
    transaction, and `resend(identityId)`); invitable roles and `GET /api/roles/invitable`;
    `CallerPermissions` (`has`, `require`) for the parts of a response only some callers see;
    `Permissions.allOf`; and for an app's roles test, `RoleGrantsCheck` and `PermissionsTypeScript`
    (writes and checks the frontend's `permissions.gen.ts`). roux publishes `UserJoined`, with the
    user's role, for the first owner and every invited user.
  - `roux-users`: each user's display name (`AppUser`, table `roux_user`), the read-only directory
    (`UserDirectory`, `UserFilter`, `UserSort`), and `/api/users` (`GET`/`PUT /me`, list, detail,
    history, invite, resend an invitation, rename, change role, deactivate, reactivate, sign out
    everywhere, make an existing user an owner after a recent sign-in), behind `users.read`,
    `users.invite`, `users.manage` and `users.owners` (`RouxUserPermissions`), granted to `OWNER`.
    Each change is an activity, and the activity log names actors after their `AppUser`.
  - `roux-activity-log`: a record's business history. A kind is a record implementing
    `BusinessActivity`; `ActivityLog.append(anchor, activity, related...)` stores it in the change's
    transaction with the actor and time (table `roux_activity`), `ActivityLog.history(id, page)` reads
    it, and an `ActorNames` bean names actors. See `docs/guides/activity-log.md`.
  - `roux-money`: `Money(minorUnits, currency)`, an `@Embeddable` record (`times`, `plus`,
    `isPositive`, `format(Locale)`) sent as `{ "minorUnits": 15000, "currency": "USD" }`;
    `@InCurrency`, `@PositiveMoney` and `@PositiveOrZeroMoney`; with `roux.money.currency` set, the
    `MoneySettings` bean and the currency in the organization's context. See `docs/guides/money.md`.
  - `roux-email`: who's five emails (sign-in, invitation, address confirmation, address changed,
    passkey added) finished: named after the app, as plain text and as one HTML card in the brand
    colour. An app replaces one email, or one subject, with its own (`docs/guides/email.md`).
  - `roux-theme` (not in the starter: add it beside the starter, as a new app does): the owner's theme
    in roux's table `roux_theme`. `GET /api/theme` (open, for the signed-out shell) and
    `PUT /api/theme` (`theme.manage`, granted to `OWNER`; a stale `version` is a 409). Each part the
    owner has not chosen is its `roux.theme.*` property.
  - `roux-test` (add it with test scope): the Java test kit. `@AppTest` (the whole app on PostgreSQL,
    a database per context), `TestUsers` (`reset()` empties every table that was empty at startup;
    `signedIn(name, email, role)`, `owner()`, `anonymous()`), `TestUser`, `TestClock`, `TestDatabase`,
    `RecordingWhoEmailSender` and `TestMail`. Servers from `ROUX_TEST_DATABASE_*` and
    `ROUX_TEST_MAIL_*`. See `docs/guides/testing.md`.
- roux-web:
  - `/session`: `SessionProvider` and `useSession()` (the caller, their `Profile`, `refresh`,
    `refreshProfile`, `signOut`, `currentMe`; the query cache emptied when the person changes) and
    the route guards `requireSignedIn`, `requireSignedOut` and `requirePermission`.
  - `/signin`: `EmailSignIn` (a link, or the code from the email), `PasskeySignInButton`,
    `ProviderSignInButtons` / `ProviderSignInButton` (drawn as each provider's guidance asks),
    `EmailLinkLanding`, `useSignInReturn` with `rememberSignInReturn`, and `PasskeySettings` (the
    person's passkeys, with `passkeyLabelError` and `PASSKEY_LABEL_MAX`).
  - `/navigation`: `defineNav(permissions, items)`, typed against the router's routes and the app's
    permissions (and checked when the module loads), `navItemsFor`, `startPathFor`,
    `openingRedirect`, `AppShell` and `NavLinks`.
  - `/theme`: `ThemeProvider` (Chakra with the page's theme, the bundled font and the CSP nonce),
    `useShellTheme`, `createThemeSystem` and `<AppearanceSettings />` (the owner's form, with live
    preview and Undo).
  - `/organization` (`loadOrganization`, `today`, `useToday`, `startDayWatch`, `setOrganization`,
    `testOrganization`, ...) and `/dates` (`formatDate`, `formatTime`, `formatDateTime`,
    `formatNumber`, `formatInstantDate`, `formatRelativeTime` in the organization's locale and zone;
    `parseIsoDate`, `formatIsoDate`, `parseIsoTime`, `formatIsoTime`).
  - `/money` (`Money`, `formatMoney`, `timesMoney`, `currencySymbol`, `digitsOf`,
    `organizationCurrency`), and in `/form` the `money()` rule, `f.MoneyField` and `moneyInputOf`:
    amounts are parsed without floating point, held to the server's rules by `contracts/money.json`.
  - `/activity`: `Activity`, `ActivityList`, `historyQuery`.
  - `/testing`: the browser test kit (`server`, `listen`, `checkAllAnswered`, `settle`,
    `testQueryClient`, `renderWithProviders`, `renderHookWithProviders`, the problem answers
    `invalidFields`, `invariantViolation`, `notFound`, `stale`, `serverError`, and `pageOf`), with
    `/testing/setup` for the app's setup file.
  - `/api`: `optimisticMutation(key, options)`, `useOptimisticValue` and `useOptimisticToggle`, for a
    control that saves on change and shows it at once; a refusal toasts and falls back.
  - `/form`: `id()` (a required select over ids loaded at run time), `oneOf(values).optional()` and
    `id().optional()` (`ChoiceRule`), `after(schema, { field, other, otherLabel })` (the same words as
    `@After`, `contracts/after.json`), and `time()` with `timeInputOf` (`HH:mm` or `HH:mm:ss`,
    `contracts/time.json`).
  - `/paging`: `idSearchOf` and `dateSearchOf`, beside `enumSearchOf`.
  - `PageHeader` (a page's title and actions), and `FilterChips`' `defaultValue` (the chip shown
    chosen while the URL has none).

### Changed

- roux-problems answers a JSON body's enum value outside its set (`"role": "OWNER"`) as a field error
  on that field, `Must be one of MEMBER, INSTRUCTOR` (`items[1].role` inside a list), and a date, time
  or instant it cannot read as `Is not in the expected format`. Both were the generic 400.
- `phone()` is one pattern, `^(?=(?:\D*\d){7})[\d +\-().]+$`: only spaces (not tabs or other
  whitespace) between digits, as its description always said.

### Fixed

- roux-web's `DebouncedSearchInput` reports its pending term when the field loses focus, and at once
  when cleared, so a link clicked within the debounce no longer loses to the late search.

### Requirements

- Spring Boot 4.1.3 (was 4.1.2), who 0.26.0 (was 0.15.0), migratory 0.1.0, jpa-utils 0.2.0.

## [0.2.0] - 2026-11-14

Forms that are easy to write: Zod schemas with the server's wording, mutations declared once per
endpoint, and `useSchemaForm` doing the rest.

### Breaking changes

- `showProblem` and `showServerErrors` are removed, and with them the `fieldNames` mapping. Use
  `useSchemaForm`, which places a 400's field errors and toasts the rest.
- `useServerAction` takes a mutation: `useServerAction(mutation, { failure?, onSuccess? })`. The
  `request` and `refreshes` options are gone; declare `meta.refreshes` on the mutation.
- `textOrNull`, `numberOrNull` and `instantOrNull` are removed. The schema's parse trims text, turns
  `""` into `null` and coerces numbers and dates; `inputOf`, `numberInputOf` and `dateTimeInputOf` stay.
- `FormDialog`'s `open`, `onOpenChange` and `submitLabel` are optional. It now opens, closes (after a
  save) and resets itself; drop the state you kept for it, or keep passing both props to stay
  controlled. `submitLabel` defaults to "Save".
- `notify.problem(problem, title)` keeps `title` as the toast's title and puts the detail (and
  `Reference: <id>`) underneath. Before, the detail replaced the title.
- `ResetButton` is disabled while the form is clean.
- Zod (`^4.6.7`) is a peer dependency of `@jwcarman/roux-web`: `npm install zod`. `/form` calls
  `z.config({ jitless: true })` when it loads.

### Added

- `/form`: rule helpers `text`, `email`, `url`, `phone`, `date`, `number`, `integer`, `oneOf` and
  `fieldRules`, with the server's validation messages.
- `useSchemaForm`: validates with a Zod schema, submits the parsed output through a mutation, and
  handles refusals. A save always carries the mutation (so the version) its draft started from, even
  when a refetch brought a newer record meanwhile, so it cannot quietly undo whoever saved first: the
  server answers 409. A 409 starts the form over from the caller's record when it differs from the
  one the draft started from; a 409 that changes nothing the form shows (a duplicate on create, or a
  change to a field it does not show) keeps what was typed, and the next save goes at the latest version.
- Fields take `required` and `maxLength` from the schema; `SelectField` takes typed options (values
  with `labels`, or `{ value, label }` with number or boolean values).
- `/api`: `sendJson` (an answer without a body, such as a 204 or a 201 with only a `Location`,
  resolves `undefined`), `{ params, signal }` on `get` and `getJson` (`params` takes any object,
  an interface such as `PageParams` too), `PATCH`, the `path` tagged template, and `baseUrl` in
  `configureApi` (default `/api`; a path without a leading slash goes under it).
- `/api`: `createQueryClient`, which refetches a mutation's `meta.refreshes` after every answer;
  `shouldRetry`; `useClearQueriesOnIdentityChange`.
- Moved into roux: `SearchInput` and `DebouncedSearchInput` (`/table`), `InfiniteList` and
  `InfiniteSelect` (`/paging`), `NotFoundPage`, `ErrorPage` and `removal` (`/feedback`).
- `roux-problems`: the `Must be a valid web address` message for `@URL`.

## [0.1.0] - 2026-11-14

First release: the contracts every roux application shares, on both the Java and web sides.

### Added

- `roux-problems`: every error a Spring MVC API raises is answered as an RFC 9457 Problem Detail.
  Includes `NotFoundException`, `InvariantViolationException`, `InvalidFieldException` and
  `ConflictException` (409), field-level problems from Bean Validation, and handlers for Spring
  Security, who and paging errors. Validation messages ship as `ContributorValidationMessages`, so an
  application's own `ValidationMessages` does not hide them. Native-image runtime hints included.
- `roux-autoconfigure` and `roux-spring-boot-starter`: Spring Boot auto-configuration, with settings
  `roux.problems.enabled` and `roux.problems.api-path-prefix` (default `/api/`).
- `roux-bom`: aligns the roux modules and curates who 0.15.0 and jpa-utils 0.2.0. It does not import
  Spring Boot's BOM.
- `@jwcarman/roux-web` on npm, with subpaths `problem`, `api`, `paging`, `table`, `feedback` and
  `form` (Zod validation).
- Frozen JSON contract fixtures in `contracts/`, tested by both the Java and web sides.

### Requirements

- Java 25 and Spring Boot 4.1.
- React, Chakra UI and the TanStack libraries are peer dependencies of `@jwcarman/roux-web`.

[Unreleased]: https://github.com/jwcarman/roux/compare/v0.21.1...HEAD
[0.21.1]: https://github.com/jwcarman/roux/releases/tag/v0.21.1
[0.21.0]: https://github.com/jwcarman/roux/releases/tag/v0.21.0
[0.20.1]: https://github.com/jwcarman/roux/releases/tag/v0.20.1
[0.20.0]: https://github.com/jwcarman/roux/releases/tag/v0.20.0
[0.19.0]: https://github.com/jwcarman/roux/releases/tag/v0.19.0
[0.18.0]: https://github.com/jwcarman/roux/releases/tag/v0.18.0
[0.17.0]: https://github.com/jwcarman/roux/releases/tag/v0.17.0
[0.16.0]: https://github.com/jwcarman/roux/releases/tag/v0.16.0
[0.15.0]: https://github.com/jwcarman/roux/releases/tag/v0.15.0
[0.14.0]: https://github.com/jwcarman/roux/releases/tag/v0.14.0
[0.13.0]: https://github.com/jwcarman/roux/releases/tag/v0.13.0
[0.12.0]: https://github.com/jwcarman/roux/releases/tag/v0.12.0
[0.11.0]: https://github.com/jwcarman/roux/releases/tag/v0.11.0
[0.10.0]: https://github.com/jwcarman/roux/releases/tag/v0.10.0
[0.9.0]: https://github.com/jwcarman/roux/releases/tag/v0.9.0
[0.8.0]: https://github.com/jwcarman/roux/releases/tag/v0.8.0
[0.7.0]: https://github.com/jwcarman/roux/releases/tag/v0.7.0
[0.6.5]: https://github.com/jwcarman/roux/releases/tag/v0.6.5
[0.6.4]: https://github.com/jwcarman/roux/releases/tag/v0.6.4
[0.6.3]: https://github.com/jwcarman/roux/releases/tag/v0.6.3
[0.6.2]: https://github.com/jwcarman/roux/releases/tag/v0.6.2
[0.6.1]: https://github.com/jwcarman/roux/releases/tag/v0.6.1
[0.6.0]: https://github.com/jwcarman/roux/releases/tag/v0.6.0
[0.5.0]: https://github.com/jwcarman/roux/releases/tag/v0.5.0
[0.4.0]: https://github.com/jwcarman/roux/releases/tag/v0.4.0
[0.3.0]: https://github.com/jwcarman/roux/releases/tag/0.3.0
[0.2.0]: https://github.com/jwcarman/roux/releases/tag/0.2.0
[0.1.0]: https://github.com/jwcarman/roux/releases/tag/0.1.0

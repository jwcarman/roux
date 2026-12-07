# Upgrading

An app has two parts from roux, and they upgrade differently.

- **roux's packages**, `github.com/jwcarman/roux` and `@jwcarman/roux-web`: raise the versions and
  fix what no longer compiles. A breaking change fails loudly (a compile error, a type error, a
  test), and the [changelog](https://github.com/jwcarman/roux/blob/main/CHANGELOG.md) says what to
  do for each.
- **The files the template gave the app** (the Makefile, `scripts/dev.sh`, `vite.config.ts`...):
  they became the app's own when it was made, and an upgrade never changes them. Each release below
  lists the ones it changed, to bring over by hand.

Upgrade one release at a time, oldest first: each section assumes the one before it.

## How

1. **The packages**, in the app's directory:

   ```bash
   go get github.com/jwcarman/roux@v0.6.3 && go mod tidy
   (cd frontend && npm install @jwcarman/roux-web@0.6.3)
   ```

2. **The release's template**, to copy from: a fresh app at that version, under the app's own name,
   outside the app:

   ```bash
   mkdir -p /tmp/roux-0.6.3 && cd /tmp/roux-0.6.3
   npm create @jwcarman/roux-app@0.6.3 team-planner -- --name "Team Planner"
   ```

   Its files carry the app's name where the template does (the Makefile's `bin/team-planner`), so
   a file the app never edited is copied whole; one it changed is merged.

3. **The steps for the release**, below.

4. **The gates**: `make check`, and in `frontend/` `npm run lint`, `npm run coverage` and
   `npm run build` (which type-checks). Then `make dev`, and sign in.

## 0.4.0 to 0.5.0

**The packages.**

- `historyQuery` is `activityQuery` (`@jwcarman/roux-web/activity`), with the same arguments:
  rename the import and the calls. The type check names each one.
- A user's history (`GET /api/roux/users/{id}/activities`) shows only roux's `user.*` kinds. An
  app whose own kinds are named `user.*` renames them (a new `Type()`; old rows keep the old code).
- The organization's context has a `weekStart`. A test fixture that builds the context by hand
  adds `weekStart: 0` (`testOrganization()` has it).

**The template's files.** `make dev` became the live loop (the server under air, Vite at
<http://localhost:5173>), and the lint is pinned:

| File | What to do |
| --- | --- |
| `.air.toml`, `scripts/dev.sh` | Copy (new files). |
| `go.mod` | `go get -tool github.com/air-verse/air@v1.67.4` (air is a `go tool`), then `go mod tidy`. |
| `Makefile` | Merge: `dev` runs `scripts/dev.sh` after its `frontend/node_modules` prerequisite; `lint` builds the pinned golangci-lint (`GOLANGCI_LINT_VERSION`, the `$(GOLANGCI_LINT)` rule); the new `frontend/node_modules/.package-lock.json` and `frontend/dist/index.html` rules. |
| `e2e/run.sh` | The front-end line is `make --no-print-directory frontend/dist/index.html`. |
| `frontend/vite.config.ts` | Copy, or merge the `serverShell()` plugin and `server.port: 5173` with `strictPort`. |
| `frontend/index.html` | The theme script is `<script nonce="__CSP_NONCE__">`. |
| `.gitignore`, `.dockerignore` | Add `/tmp/` and `tmp` (air's build). |

## 0.5.0 to 0.6.0

**The packages.**

- `react-dom` is a peer dependency of `@jwcarman/roux-web`. An app made from the template already
  has it; one without it runs `npm install react-dom` in `frontend/`.
- `<TableView insetFooter>` is gone: delete the prop. A Card around a lone table pads its footer
  and empty message itself.
- The theme has a `depth` (`flat` or `raised`). roux's migration adds it to the stored theme, and
  `/api/roux/theme` requires it on a save, so update the server and the front end together. A test
  that builds a theme by hand adds `depth: "flat"`; the type check names each one.
- Nothing else is required. Surfaces, `cqrs`, `app.Config.Look` and `scope.Kinds` are new and
  optional: an app takes them up feature by feature (the [surfaces](surfaces.md) guide says how to
  set one up).

**The template's files.**

| File | What to do |
| --- | --- |
| `frontend/src/routes/_signedIn/-appearance.test.tsx` | The theme in its fixture adds `depth: "flat"`. |

## 0.21.1 to 0.22.0

A surface declares its route params (`{"param": ...}`) and passes them by path to its queries'
`args` and its events' contexts; a command's `build` no longer gets the route.

**The packages.** Raise both:

```bash
go get github.com/jwcarman/roux@v0.22.0 && go mod tidy
(cd frontend && npm install @jwcarman/roux-web@0.22.0)
```

**Each surface on a route with a `$param`.** `npm run surfaces` refuses it (`paramNotDeclared`)
until its data declares the param, and the binding no longer compiles (`param()` is no arg's
value; `build` takes one argument). For each one:

1. In the surface's `data`, add `"customerId": {"param": "customerId"}`, and on each query key that
   took `param("customerId")`, its args: `"customer": {"query": "customer", "args": {"id": "/customerId"}}`.
2. Each event whose `build` read `route.customerId` as `x` sends it in its context:
   `"x": {"@path": "/customerId"}`.
3. In the binding, add `customerId: param("customerId")` to `data`, write each `param("customerId")`
   arg as `d.customerId`, and drop `route` from each `build`: `(property, route) => ({ ...property,
   customerId: route.customerId })` becomes `(property) => property`, and `(_, route) => ({ id:
   route.itemId })` becomes `(item) => item`.
4. `npm run surfaces`, then the front end's gates.

**A kept list surface with a lookup that takes args.** Declare them in its data
(`"match": {"query": "customerMatch", "args": {"phone": "/draft/phone"}}`) before running
`go tool roux new surface` again: it reads them only from there.

## 0.21.0 to 0.21.1

`go tool roux new surface` binds every key a kept list surface's `data` names (a lookup, a
`{"local": true}` key, a `{"url"}` key) instead of refusing it, and its route test expects a phone
sent as `+1` and the digits. roux-web takes a surface JSON with a `{"local": true}` key.

**The packages.** Raise both; nothing else changes:

```bash
go get github.com/jwcarman/roux@v0.21.1 && go mod tidy
(cd frontend && npm install @jwcarman/roux-web@0.21.1)
```

**A route test written before 0.21.1 for an add form with a phone.** It expects the phone as typed
and fails: expect `"+16145550100"` (what the field sends) in the command's body.

## 0.20.0 to 0.21.0

`go tool roux check` and `go tool roux requires` report contracts that don't load as findings, and
`check` refuses a table's sort or a search box the query doesn't support (0.20.1).

**The packages.** Raise both, then regenerate (each query's `sorts` and `search` are in
`contract.gen.json` now):

```bash
go get github.com/jwcarman/roux@v0.21.0 && go mod tidy
(cd frontend && npm install @jwcarman/roux-web@0.21.0)
go tool roux generate
```

**A tool reading `go tool roux check --json` or `go tool roux requires --json`.** Contracts that don't
load are findings now, `contractInvalid`, each in its contract file, with the message
`go tool roux generate` prints; before, the command printed an error on stderr. Nothing else is
checked until they are fixed.

**Each surface.** `go tool roux check` now refuses a column whose `sort` the query doesn't sort by
(`unknownSort`) and a search box on a query without `"search": true` (`noSearch`). Fix what it names:
the query's `sorts` or `"search": true` in its contract, or the surface.

## 0.19.0 to 0.20.0

Every surface names what fills each top-level path in a `data` block, so a surface is checked
against the contracts while it is drawn, and `go tool roux check` checks every surface
([What fills each path](surfaces.md#what-fills-each-path-data)).

**The packages.** Raise both:

```bash
go get github.com/jwcarman/roux@v0.20.0 && go mod tidy
(cd frontend && npm install @jwcarman/roux-web@0.20.0)
```

**The contracts as JSON.** `go tool roux generate` writes `frontend/src/contract.gen.json` too; add
`src/contract.gen.json` to `frontend/.prettierignore`.

**Each surface.** Add `"data"` after its `"id"`, reading its binding:

- `query("customers", ...)` is `{"query": "customers"}`; `url("week", ...)` is `{"url": "week"}`.
- `draft(query("customer", ...))` is `{"draft": "customer"}`, naming the key that reads the lookup.
- A `local` whose values a query's args read (`d.customersArgs.pageIndex`) is
  `{"argsOf": "customers"}`, naming that query's key.
- A `local` an event's `context` reads (`/draft/name`) is `{"sends": "addCustomer"}`, naming the
  command the binding runs for that event.
- Any other `local` is `{"local": true}`.

Then `npm run surfaces`: it names each path `data` doesn't name, and each field the contract lacks
or holds as another type.

**Each binding.** Take the surface's generated type: `import type { CustomersSurface } from
"./customers.surface.gen"` and `bind<CustomersSurface>(...)`, in place of
`bind<CustomersSurfaceData, CustomersSurfaceEvents>(...)` (then `npm run format`: the shorter line
may fit on one).

**A tool reading `go tool roux check --json`.** The report is `"version": 2`: each finding has its
`file`; an `app.json` finding's `path` is now `field`; codes are camelCase (`nav-unknown-route` is
`navUnknownRoute`); a surface's finding has `component`, `prop` and `path`.

**The template's files.** From a fresh 0.20.0 app: `frontend/.prettierignore`, and the Playwright
tests (`e2e/tests/helpers.ts`, each spec), which find fields by role and exact name.

## 0.18.0 to 0.19.0

Roles, what each grants and the sidebar move into one file, `app.json`, at the app's root
([Roles and permissions](roles.md)). roux's own migration changed in place, so a dev database starts
over: `make db-reset` (its data goes; nothing on roux is live).

**The packages.** Raise both:

```bash
go get github.com/jwcarman/roux@v0.19.0 && go mod tidy
(cd frontend && npm install @jwcarman/roux-web@0.19.0)
```

**`app.json`.** Write it from what the app had:

- `name`: `app.Config.DisplayName`.
- `roles`: `{ "id": "superadmin", "name": "Owner", "start": "/" }` first (`OWNER` is `superadmin`
  now), then each role the app's migrations made, its id lowercase (`USER` is `user`), its `name`
  what people read, its `grants` every permission the migrations granted it, its `start` the
  sidebar page it should open on (`/` for Home).
- `nav`: `shell/nav.ts`'s entries, `icon` as Lucide's name (`LuListTodo` is `list-todo`), no
  `start` (it is on the roles now).

Then `go tool roux generate` (it writes `app.gen.go` at the module root and
`frontend/src/app.gen.ts`) and `go tool roux check`, which names each mistake and its fix.

**The server.**

- `cmd/server/main.go`: `app.Config{..., AppJSON: appjson.AppJSON, ...}` in place of `DisplayName`,
  importing the module root as `appjson "team-planner"`.
- `cmd/server/modules.go`: delete `appRoles`, its `//go:embed migrations/*.sql` and `permissions()`;
  start the list with `var mods []app.Module`. Delete `cmd/server/migrations/` and
  `cmd/server/permissions_test.go`.
- Each feature's migration: delete every `insert into roux_role_permission ...` (grant in
  `app.json`), and `"app-roles"` from the module's `After`.
- Tests: `rouxtest.New` takes no `Roles(...)` option (it reads `app.json`); `a.Person` takes a role
  id (`authz.SuperAdmin`, `"user"`); `a.Role` is for roux's own tests only.
- `users.ActiveMembersWith` and `users.MustBeActiveWith` take `k.Roles` after `db`.
- Renamed: `UsersOwners` (`users.owners`) is `users.UsersSuperAdmins` (`users.superadmins`),
  `MakeOwner` is `MakeSuperAdmin`, `POST /api/roux/users/{id}/owner` is `.../superadmin`;
  `EnsureAdmin`, `ErrLastAdmin` and `LastAdminProblem()` (authz) are `EnsureSuperAdmin`,
  `ErrLastSuperAdmin` and `LastSuperAdminProblem(name)`; `Assign` is `authz.Give`. Gone:
  `RoleOwner`, `Admin` (`roux.admin`) and `Invitable` (authz), `CheckGrants` (rouxtest),
  `GET /api/roux/roles/invitable`.

**The front end.**

- Delete `src/shell/nav.ts` and its test. `src/shell/Layout.tsx`: `<AppShell app={APP} ...>`
  (`import { APP } from "../app.gen"`).
- `src/routes/_signedIn/index.tsx`: `startFor(APP, context.me.role, location.state)` in place of
  `openingRedirect(nav, ...)`.
- The users pages: the invite form offers `givableRoles(APP, me.permissions)` (`invitableRolesQuery`
  is gone), and a role shows as `roleName(APP, id)`; the role filter's values are `APP.roles`' ids.
- `.prettierignore`: `src/app.gen.ts`. `src/testing/route.tsx`: a `role` option passed to
  `signedInAs(permissions, role)`.
- Tests: role ids are lowercase (`"user"`, `"superadmin"`).
- Surfaces: `IsoDate` is gone from `@jwcarman/roux-web/surface`; a date is a `string`, as in the
  contract's types. `npm run surfaces` rewrites the generated files; replace `IsoDate` in your own
  code with `string`.

**The settings.** `OWNER_EMAIL` and `OWNER_NAME` are `SUPERADMIN_EMAIL` and `SUPERADMIN_NAME`
(`compose.yaml`, `scripts/dev.sh`, `e2e/run.sh`, and the e2e's `E2E_SUPERADMIN_*`).
`INVITABLE_ROLES` is gone: the pickers offer every role but superadmin the inviter may give.
`OIDC_SIGNUP_ROLE` is a role id, never superadmin, and required when a provider has a `signUp` rule.

**The template files.** From a fresh 0.19.0 app: `app.json`, `app.gen.go`, `cmd/server/main.go`,
`cmd/server/modules.go`, `compose.yaml`, `Makefile`, `scripts/dev.sh`, `e2e/run.sh`,
`e2e/tests/helpers.ts`, `frontend/.prettierignore`, `frontend/src/app.gen.ts`,
`frontend/src/app.gen.test.ts`, `frontend/src/shell/Layout.tsx`,
`frontend/src/routes/_signedIn/index.tsx`, `frontend/src/testing/route.tsx` and `frontend/src/users/`.

## 0.17.0 to 0.18.0

**The packages.** Raise both, then run `npm run surfaces` and the build:

```bash
go get github.com/jwcarman/roux@v0.18.0 && go mod tidy
cd frontend && npm install @jwcarman/roux-web@0.18.0 && npm run surfaces
```

**Tests that pick from a surface's `Select`.** The `Select` is now a searchable box, not the browser's
`<select>`, so `userEvent.selectOptions` (Playwright's `selectOption`) fails on it. Click the box, then
the option; the box then shows the option's label, not its value:

```tsx
await user.click(within(dialog).getByRole("combobox", { name: "Drive" }));
await user.click(await within(dialog).findByRole("option", { name: "About 30 minutes" }));
```

A hand-written form's `SelectField` is unchanged. Nothing else in a surface changes; `MultiSelect` and an option's
`inactive` are new ([The A2UI catalog](a2ui-catalog.md)).

**The template files.** `frontend/package.json` asks for `@jwcarman/a2ui-chakra` and
`@jwcarman/a2ui-chakra-charts` `^0.6.0` (was `^0.5.0`): bring both lines over, then `npm install`.

## 0.16.0 to 0.17.0

**The packages.** Raise both, then run `npm run surfaces` and the build:

```bash
go get github.com/jwcarman/roux@v0.17.0 && go mod tidy
cd frontend && npm install @jwcarman/roux-web@0.17.0 && npm run surfaces
```

**Surfaces.** The catalog's fields are a2ui-chakra's, under new names. In every `*.surface.json`,
rename the component, then run `npm run surfaces` to write the `.surface.gen.ts` files again:

| Was | Is |
| --- | --- |
| `InputField` | `TextField` (a long text is `"type": "multiline"`) |
| `SelectField` | `Select` |
| `MultiSelectField` | `CheckboxGroup` |
| `NumberField` | `NumberInput` |
| `CheckboxField` | `Checkbox` |
| `MoneyField` | `MoneyInput` |
| `DateTimeField` | `DateTimeInput` (`"type"` `date`, `time` or `datetime`; none means date) |

- `helperText` is `description`.
- `MultiSelectField` was a search box with chips; `CheckboxGroup` is a checkbox for each option, with
  no search. A list of thousands is not a fit for it.
- `Heading` is gone: start each surface with one `PageHeader` (`title`, `back` `{ "to", "label" }` on a
  record's page, `actions` the ids of its Buttons and Dialogs), and delete the header `Row` and
  `Heading` it replaces. The hand-written React fields (`InputField`, `SelectField`...) a page form
  draws keep their names.

**Surfaces, the other changes.** Each is something `npm run surfaces` or the surface's route test refuses
or shows, and each is made in the `*.surface.json`:

- A `Form` names its submit and holds its fields in one `child`. Give it `"submit"` (the id of its
  solid Button), list that Button in its `actions`, and put the fields in one `Column` (or `Row`) named
  by `"child"`, in place of a `children` list that held them and the Button. A Form with no Button (a
  search or filter row) is not a Form any more: delete it and put its fields where it was. A submit
  Button is `"variant": "solid"` written out; a Dialog's Form lists only that Button, as the Dialog adds
  the Cancel.
- A `Card` holds one `child`, not `children`: with several things, make them a `Column` and name it.
  Its `actions` sit in its footer; for the title row, as they did, add `"actionsPlacement": "header"`.
- `Text`'s `muted` is `"size": "sm"`; there is no muted colour.
- A `tone` is `neutral`, `info`, `success`, `warning` or `error`: `danger` is `error` everywhere (a
  Stat's, a Card's, a series', and the values of a DataTable column's, a DataList item's or a
  CardList badge's `tones`), and a `tones` entry of `accent` is `info`. A Stat's `accent` is no `tone`: leave
  it out. A Stat's `"tone": "danger"` lit up only for a non-zero value; now `"tone": "error"` is always
  red, so make it follow the data: have the lookup answer a yes-or-no beside the count
  (`anyOverdue`) and write `"tone": [{ "if": { "@path": "/counts/anyOverdue" }, "then": "error" }]`.
- A Stat's `format` is `integer` or `decimal` where it was `number`.
- A Button's or a Dialog's `when` is `visible`. A DataTable row action keeps `when`: it names a field
  of the row, not a bound value.
- A `BarChart` takes `data` (was `rows`), and each series `{ key, label, tone? }` (was `{ label,
  field, tone }`). `xFormat` is gone: a month is the text `YYYY-MM` (`"2026-09"`, drawn `Sep 26`),
  where a first-of-month date is now drawn `Sep 1`, so the lookup answers its months as text in
  the contract (`text`, not `date`), and its Go test says so. Its `format` is `integer` or `decimal`
  where it was `number`, a series' `tone` `accent` is left out, and it takes a `title` of its own,
  so the Card that only held its title can go.
- A `MoneyInput`'s draft starts `null`, not `""`: `local({ ..., cost: null })`. Its value is
  `{ minorUnits, currency }` or `null`; a draft copied from a record holds the record's amount. A
  price that can't be negative takes `"min": 0`.
- A `tel` `TextField` writes the phone as E.164 (`+16145550142`) whatever was typed, so a command
  receives that, not the typed text. A test that types `614-555-0142` and expects it sent, and a
  server comparison with the typed string, now see `+16145550142`.

**The pages.** `useWidePage()` is gone: every page is one column, `6xl` wide. Delete each call.

**The template files.** `frontend/package.json` asks for `@jwcarman/a2ui-chakra` and
`@jwcarman/a2ui-chakra-charts` `^0.5.0` (was `^0.4.0`): bring both lines over, then `npm install`.
`frontend/src/shell/Home.tsx` titles itself with `PageHeader`: copy it if the app never edited it.
`frontend/src/users/UserDetailView.tsx` takes a `back` prop it passes to its `PageHeader`, and
`frontend/src/users/UserDetail.tsx` passes `{ to: "/users", label: "All users" }` in place of its own
back link: copy both if the app never edited them.
`frontend/vite.config.ts` gives a test `testTimeout: 15_000` (roux's setup now waits five seconds for
`findBy...` and `waitFor`; a test's own limit must be longer, so a failed lookup says what it looked for):
add the line under `setupFiles`.

## 0.15.0 to 0.16.0

**The packages.** Raise both:

```bash
go get github.com/jwcarman/roux@v0.16.0 && go mod tidy
cd frontend && npm install @jwcarman/roux-web@0.16.0
```

**The template files.** Nothing changed.

**New, nothing to change.** `go tool roux new surface` keeps a list page's surface that already
exists and writes its binding, route and test from it ([A list page drawn
first](surfaces.md#a-list-page-drawn-first)).

## 0.14.0 to 0.15.0

**The packages.** Raise both:

```bash
go get github.com/jwcarman/roux@v0.15.0 && go mod tidy
cd frontend && npm install @jwcarman/roux-web@0.15.0
```

Nothing else changes: a contract without the new key generates the same code.

**The template files.** Nothing changed.

**New.** A contract query's `"defaultSortDirection": "DESC"` answers newest first when no
`sortDirection` is asked for ([Queries and commands](cqrs.md)). A list that opens newest first
today because its page starts `sortDirection: "DESC"` can say so in the contract instead: add the
key, run `make generate`, and keep the page's `local` in step with it.

## 0.13.0 to 0.14.0

**The packages.** Raise both, then run `npm run surfaces` and the build:

```bash
go get github.com/jwcarman/roux@v0.14.0 && go mod tidy
cd frontend && npm install @jwcarman/roux-web@0.14.0 && npm run surfaces
```

- **A row action sends each field as its row holds it.** In a surface's generated types, a
  DataTable row action's `context` member now has the type of the row's field (a `number` column
  is a `number`, a yes-or-no column `when` narrows is a `boolean`), and `version` is a `number`.
  A binding that converted one by hand (`Number(context.seats)`) still compiles; delete the
  conversion. A binding that passed one on as a string fails `npm run build` at its line: pass it
  as it is.
- **A `date` reads into a string.** `pgdb.Connect` reads a Postgres `date` into a `string` as
  `"2026-11-24"`. A view that wrote `to_char(day, 'YYYY-MM-DD')` for a contract's `date` field may
  select the column as it is (keep the name the row's `db` tag reads); a lookup scans a date column
  straight into the contract's struct.

**The template files.** Nothing changed.

**New, nothing to change.**

- `go tool roux new surface` starts a feature's list page from a query (`--query`, optional add
  `--command`) or a record's page from a lookup (`--lookup`, optional edit `--command`): the
  surface's JSON, its binding, the route and its route test ([Surfaces](surfaces.md)).
- `draft(query(name, args))` in a binding is a copy of a record for a Form that edits it; an edit
  dialog filled from a hand-written `local` can move to it.

## 0.12.0 to 0.13.0

**The packages.** A feature's endpoints are declared in its contract file
([Queries and commands](cqrs.md)), and `go tool roux generate` writes the Go and TypeScript that
the reflection-based generator used to. The tests that rewrote `contract.gen.ts` and
`permissions.gen.ts`, and the reflection that wrote them, are gone; `rouxtest.Generated` checks the
generated files. For each
feature, oldest first:

1. Write `internal/<feature>/<feature>.contract.json` from what its Go declares: the permission
   constants under `permissions`, the row and result types under `types`, each `cqrs.Query`,
   `cqrs.Lookup` and `cqrs.Command` under `queries`, `lookups` and `commands` (args from the
   `query` tags, a `oneof` as a choice; sorts from the paginator's `Sort` constants).
2. Delete what the contract now declares: the permission constants and `Permissions`, the types,
   the args and input structs, the `Sort` type, the events, `Endpoints`.
3. Run `make generate` (below), then implement `Handlers` on the feature's service: the compiler
   names each method missing. Each command's input type gets `Validate() (T, error)` for the rules
   beyond the shape (the generated input already has its required members, choices, ids and dates
   checked). Rename the paginator's sort keys to the generated ones (`ItemsSortDay`).
4. Run the feature's tests. Two answers change: a malformed id in a read's args is a `400` naming
   the arg (not a `404`), and a command's shape problems are answered before `Validate` runs, so
   a body with both kinds reports the shape's first.

In `contract.gen.ts`, a command input's required member is required (`title: string`), and a
choice in a row or args is a union of its words: a binding or test that left one out, or passes
another word, now fails `npm run build`, naming it.

**A form's rules come from the contract.** A command input's field may carry limits
(`{ "type": "text", "max": 120 }`, [Limits](cqrs.md#limits)); the generated Go checks them, and
`commandSchemas` in `contract.gen.ts` gives them to the browser. For each feature:

1. Move each length, range or count `Validate` checks into the contract as a limit, and delete it
   from `Validate` (with the `Max...` constants it used). The generated input arrives trimmed, an
   optional text left blank as `nil`.
2. In each surface, delete `required`, `@checks` and `serverError` from every `InputField` and
   `SelectField`: `<Surface>` refuses them, naming each. Each field takes the rule of the input its
   Form's submit sends it as; make sure the submit's `context` sends every field's path.
3. In each binding, delete the `errors` option of `command(...)` and the `errors` local (and its
   path from the surface): the server's messages show under the fields that send them. Run
   `npm run surfaces`.
4. A hand-written form schema for a command's input becomes `commandSchemas.<command>` (or
   `.omit({...})` of it).

Answers that change: a required member other than text, missing, is `Must not be empty` (was `Must
not be blank`), and a malformed date or time is `Is not in the expected format` (was `Invalid
value`). A test that matched the old words names itself.

**Picking several.** roux-web's form has `MultiSelectField` (`f.MultiSelectField`, with
`MultiSelectOption` and `MultiSelectFieldProps`), a search box and a chip per choice for a `list(...)`
field, and the catalog has a primitive of the same name, so a surface's Form can send a list input.
Nothing to change; a hand-written pick-several field (a checkbox per person) can become one (Roux The
Day's Item page did).

**Numbers and yes or no on a surface.** The catalog has `NumberField` and `CheckboxField`, so a
surface's Form can send a number or a boolean input; the catalog's builder has `nullable(scalar)`.
The catalog is 0.7.0. Nothing to change: a surface that sent a number or a yes or no from its data
keeps working.

**Money and moments on a surface.** The contract has a `money` kind ([Money](money.md)), and the
catalog has `MoneyField` and `DateTimeField`, so a surface's Form can send an amount or a moment. The
catalog is 0.8.0. What changes:

- An app whose contract takes money stops at startup without `ORG_CURRENCY`, naming the command and
  the setting: set it wherever the app runs (`scripts/dev.sh`, `compose.yaml`, `e2e/run.sh`).
  `rouxtest`'s Kit has an organization now (UTC, en-US, USD).
- In a contract, `Money` is a reserved type name, and an input that takes money may not name a field
  `amounts` or `useCurrency` (its generated `cqrs.Priced` methods): `make generate` names each.
- `currencySymbol` is `currencyPlacement` (`@jwcarman/roux-web/money`), which says the side too:
  `currencyPlacement(cur).symbol`. The type check names each call.
- `MoneyField` draws the symbol as a panel on the side the organization's locale writes it, and
  `money()` reads amounts as that locale writes them; `moneyInputOf` writes the locale's decimal mark.
  An en-US app sees no change but the panel; elsewhere, an amount typed with a separator where the
  locale puts none (`450.50` in de-DE) is `Must be an amount`.
- `dateTimeInputOf` is gone, and `InputField`'s `type` is an `InputFieldType` without `datetime-local`:
  it showed a moment in the browser's time zone. A moment is a `DateTimeField` (the organization's zone),
  whose default is the record's instant as it is.
- A moment read from Postgres is in UTC (`2026-11-24T15:30:00Z`), not the machine's zone. A test that
  matched an offset (`-05:00`) names itself.

**Emailed links and the app's own emails.** The catalog is 0.13.0. Nothing to change: `links`,
`mail`, `pgdb.AfterCommit`, `app.PublicURL`, the contract's `"link"` endpoints, `PublicFrame` and a
DataList item's `hideWhenEmpty` are new ([Email](email.md#the-apps-own-emails)). `cqrs.Module` now
migrates the links' table (`roux-links`) too, on the next start. A DataList's values now line up in
one column. Template file: `go.mod`'s `go` line is `go 1.27.4` (Go 1.27.0's `net/http` and
`crypto/x509` have known vulnerabilities, which `govulncheck` reports; CI installs the version it names).

**Texts.** Package `sms` sends an app's texts as `mail` sends its emails ([Email and
texts](email.md#texts)), and `app.SMSFromEnv(email)` is its module. In `cmd/server/modules.go`, after
the email module: `texts, err := app.SMSFromEnv(email)` (return the error), and list it after `email`:
`mods = append(mods, email, texts, members, cqrs.Module{})`. It migrates `roux-sms` on the next start.
An app that defines no text needs no settings; one that does needs `SMS_PROVIDER=twilio`,
`TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `SMS_FROM` once deployed.

**The outbox, and naming the mail provider.** Every email and text now goes through the outbox
([Email and texts](email.md#delivery)): queued in the command's transaction, delivered after it
commits, its status kept. It migrates `roux-outbox`, `roux-mail` and River's tables on the next start.

- **A deployed app sets `MAIL_PROVIDER`.** Behind an `https://` `PUBLIC_URL`, startup stops without
  it. For the SMTP server the app used: `MAIL_PROVIDER=smtp` and its `SMTP_ADDR` (which has no
  default now). For delivery reports and bounces: `MAIL_PROVIDER=resend` with `RESEND_API_KEY`,
  `RESEND_WEBHOOK_SECRET` and `MAIL_FROM` ([Sending with Resend](email.md#sending-with-resend)).
- `emaillink.Message` and `emaillink.SMTPSender` are `mail.Message` and `mail.SMTP`;
  `emaillink.Sender`, `SenderFunc` and `Config.Sender` are gone. An app never names them
  (`app.EmailLinkFromEnv` wires delivery); code that did is named by the compiler.
- An invitation's `linkSent` is true once its email is queued; whether it arrived is the message's
  status.
- The `mailpit` service binding and `E2E_MAILPIT_URL` are gone: the dev server and the end-to-end
  suite read the inbox (`/api/roux/inbox`).
- New, nothing to change (catalog 0.14.0): the view `roux_delivery` gives each record's delivery
  `state` and a `note` on what bounced or failed; the contract's `delivery` kind types it, a
  `delivery` format shows it, and a DataList item's `detail` puts the note behind a button after the
  value ([Showing delivery on a record](email.md#delivery)). `app.Assemble` now stops the modules it
  started when a later one fails to start.

**Start places, moments, card links.** The catalog is 0.12.0. Nothing to change: a `moment` column format, a
CardList's `link`, a Dialog's `adds` and `variant`, several `start` places in the navigation (one per role; the
first one the caller may open wins), and `users.ActiveMembersWith` and `users.MustBeActiveWith` are new. A
BarChart's `date` x labels its axis short (`Nov 29`).

**Charts.** The catalog is 0.11.0: `BarChart` is new. roux-web takes `@chakra-ui/charts` and `recharts` as peer
dependencies: add `"@chakra-ui/charts": "^3.38.0"` and `"recharts": "^3.11.3"` to `frontend/package.json`'s
`dependencies` and run `npm install`, or the build fails naming the missing package. A page with no chart never
downloads them.

**Detail pages, dialogs, row actions, email and phone.** The catalog is 0.10.0. Nothing to change:
each is new.

- A command's `build` takes the page's route params as its second argument, `(context, route)`, so a
  detail page's command reads `route.customerId`. `DataList` shows a detail page's record; a Button's
  or Dialog's `when` shows it only while a yes-or-no value is true; a Card's `actions` sit at the right
  of its title. A click on
  a DataTable's row opens its first link column's route; `TanstackTable` takes `onRowClick`.

- A binding's query arg may be `param("customerId")`, the route's `$customerId`, and a command's
  `{ navigate }` may go to a route with `$params`, filled from its result ([Surfaces](surfaces.md)).
- `Dialog` holds an add Form behind a button; a DataTable's `actions` are buttons at the end of each
  row; its `number` format shows a count. Its `money` and `number` columns line up at the end, as does
  a hand-written table's column with `meta: { align: "end" }` ([Tables and paging](tables-and-paging.md)).
- `InputField` takes `type` `search` and `url`. `npm run surfaces` refuses a component whose props the
  catalog refuses, naming each prop (the page refused it before, at runtime).
- The contract has `email` and `phone` kinds, checked on both sides by one rule (`problem.Email`,
  `problem.Phone`). A `text` field with an address check in `Validate` can become `email`.
- `roux-surface-types` finds every surface under `src/` itself when given no file, and an app with
  none yet passes. In `frontend/package.json`, the scripts are `"surfaces": "roux-surface-types"` and
  `"surfaces:check": "roux-surface-types --check"`: drop the `src/**/*.surface.json`, which the
  shell expands one folder deep, or not at all when nothing matches.

**A member of the wrong type is a field's problem.** `"estimate": 1.5` for an integer input was a
400 whose `detail` said `Request body is not valid JSON: estimate has the wrong type.`; it is now
`The request has invalid fields`, with `errors` on `estimate` (`Must be a whole number`), so it
shows under the field that sent it. A test that matched the old `detail` names itself.

**The template's files.**

| File | What to do |
| --- | --- |
| `go.mod` | `go get -tool github.com/jwcarman/roux/cmd/roux`, then `go mod tidy`. |
| `Makefile` | Add the `generate` target (`go tool roux generate`) and `generate` to `.PHONY`; add the `db-reset` target and `db-reset` to `.PHONY` (take the template's). |
| `cmd/server/contract_test.go` | Take the template's: `rouxtest.Generated(t, "../..")`. |
| `cmd/server/permissions_test.go` | Delete `TestTheFrontEndListsEveryPermission`; keep the grants test. |
| `cmd/server/modules.go` | Delete `endpoints()`; `permissions()` lists each feature's generated `Permissions`; add `app.SMSFromEnv(email)` after the email module (above). |
| `frontend/package.json` | `"surfaces": "roux-surface-types"`, `"surfaces:check": "roux-surface-types --check"`. |
| `compose.yaml` | Take the template's: Mailpit is gone, and the app service sets `MAIL_PROVIDER: inbox` and `SMS_PROVIDER: inbox`. |
| `Makefile` | `services` starts Postgres alone (take the template's). |
| `scripts/dev.sh` | Take the template's: it names the inbox in place of Mailpit. |
| `cmd/e2eservices/main.go`, `main_test.go` | Take the template's: they find the database only. |
| `e2e/run.sh`, `e2e/playwright.config.ts` | Take the template's: the server runs with `MAIL_PROVIDER=inbox SMS_PROVIDER=inbox`, and no `E2E_MAILPIT_URL`. |
| `e2e/tests/helpers.ts` | Take the template's: it reads the inbox's API, and adds `bounce`. Merge any helpers the app added. |

Replace `.claude/skills/roux/` with the fresh app's copy.

## 0.11.0 to 0.12.0

**The packages.** `formatInstantDate` is gone: `formatDate` writes either ISO form, a day
(`2026-03-01`) or a moment with its zone (`2026-11-28T22:11:49Z`, shown as the day it falls on where
the organization is). Replace each `formatInstantDate(x)` with `formatDate(x)`; the type checker
names every one. `activityQuery(key, url, params?)` takes a query's args: a history served as a
cqrs query is `activityQuery(key, "queries/planHistory", { id })`.

**The template's files.**

| File | What to do |
| --- | --- |
| `scripts/dev.sh` | After `web=$!`, add `set +m` (and its comment): `make dev` no longer prints `child setpgid ... Operation not permitted`. |

Replace `.claude/skills/roux/` with the fresh app's copy.

## 0.10.0 to 0.11.0

**The packages.** Every query and command now records the page it came from (`roux.page`, see
[Telemetry](telemetry.md)). There's nothing to change: roux-web's API client sends it and
`AppShell` reads it from the router.

**The template's files.** Nothing changes but the skill: replace `.claude/skills/roux/` with the fresh
app's copy.

## 0.9.0 to 0.10.0

**The packages.** Every query and command is now counted in `roux.operations` and tagged on its span
(see [Telemetry](telemetry.md)), with nothing to change in a template-made app. Code that builds
`authn.Config` itself sets `Access: authz.Service{Pool: pool}.AccessOf`, in place of
`Permissions: ...PermissionsOf`. Code that called `PermissionsOf` calls `AccessOf` and reads
`.Permissions`: one query now returns the caller's roles too.

**The template's files.** `compose.yaml`'s `app` service passes telemetry's settings through, so
`make up` can send to a collector. Add these two lines to its `environment`:

```yaml
      OTEL_EXPORTER_OTLP_ENDPOINT: ${OTEL_EXPORTER_OTLP_ENDPOINT:-}
      OTEL_RESOURCE_ATTRIBUTES: ${OTEL_RESOURCE_ATTRIBUTES:-}
```

Then replace `.claude/skills/roux/` with the fresh app's copy.

## 0.8.0 to 0.9.0

**The packages.** Every `DataTable` binds `pageIndex`, `sortBy` and `sortDirection`, and the query
that fills its rows reads the same paths: a table drawn without them showed a pager that went
nowhere. After the upgrade, `npm run surfaces` names each table missing one. For each:

1. Add the binding beside the others in the surface's JSON: `"sortBy": {"@path": "/itemsArgs/sortBy"}`,
   `"sortDirection": {"@path": "/itemsArgs/sortDirection"}`.
2. Start it in the binding's `local` (`sortBy: ""`, `sortDirection: "ASC"`), and pass it to the
   query: `query("items", { pageIndex: d.itemsArgs.pageIndex, sortBy: d.itemsArgs.sortBy, sortDirection: d.itemsArgs.sortDirection })`.
3. `npm run surfaces`, then the tests: a table whose query doesn't read a path fails its route's
   test, naming the arg to pass.

A paged query declared with `cqrs.NoArgs` now takes these args from paths too.

**The template's files.** Nothing changes but the skill: replace `.claude/skills/roux/` with the
fresh app's copy.

## 0.7.0 to 0.8.0

**The packages.** Nothing to change. A binding can now go to another page: `navigate(to)` for an
event, `{ navigate: to }` as a command's last `onSuccess` step ([Surfaces](surfaces.md#moving-between-screens)).

**The template's files.** Optional, and faster: `make verify` does no work twice, and golangci-lint
is downloaded once per machine instead of built in each app.

| File | What to do |
| --- | --- |
| `Makefile` | Take the template's, keeping any target the app added; then delete `bin/golangci-lint-*`. |
| `e2e/run.sh` | Take the template's, keeping any settings your app adds to the server's line. |
| `.claude/skills/roux/` | Replace with the fresh app's copy. |

## 0.6.5 to 0.7.0

**The packages.** Nothing to change. The contract test is now one line (0.13.0 replaces it with
`rouxtest.Generated`).

**The template's files.** A new app ships the surfaces' setup, so its first feature adds only its
own files. An app with no surface yet takes it now; one with a surface already set it up by hand and
may move to the template's shape (its endpoints in `endpoints()`, the one-line test).

| File | What to do |
| --- | --- |
| `cmd/server/contract_test.go` | Copy (replaces a hand-written one). |
| `cmd/server/modules.go` | Add `cqrs.Module{}` after `members`, and `endpoints()`, listing each feature's `Endpoints`. |
| `frontend/src/surfaces.ts`, `frontend/src/contract.gen.ts` | Copy if missing; `go test ./cmd/server` twice rewrites the contract. |
| `frontend/package.json` | Add `@a2ui/react`, `@a2ui/web_core`, `"zod3": "npm:zod@^3.25.76"` and the `surfaces`, `surfaces:check` scripts, then `npm install`. |
| `frontend/vite.config.ts` | Merge `build.rolldownOptions` (the `a2ui` and `zod3` chunks). |
| `frontend/.prettierignore` | Add `src/contract.gen.ts` and `src/**/*.surface.gen.ts`. |
| `.claude/skills/roux/` | Replace with the fresh app's copy. |

## 0.6.2 to 0.6.3

**The packages.** Nothing to change.

**The template's files.** Optional: `make verify` runs fastest first, and the Playwright suite finds its services as the app does (service bindings, `.env`).

| File | What to do |
| --- | --- |
| `Makefile` | Take the template's `verify` target. |
| `frontend/package.json` | Add the script `"typecheck": "tsc -b"`. |
| `cmd/e2edb/` | Remove it, and copy the template's `cmd/e2eservices/` (both files). |
| `e2e/run.sh` | Take the template's, keeping any settings your app adds to the server's line. |
| `scripts/dev.sh` | Take the template's: its defaults give way to `.env`. |

Nothing else changes: with no `SERVICE_BINDING_ROOT` and no `.env`, the app reads its settings as before.

## 0.6.1 to 0.6.2

**The packages.** Nothing to change.

**The template's files.** Optional: they give the app `make verify` (every check) and let
`make e2e` use services it is given, not only Docker's.

| File | What to do |
| --- | --- |
| `Makefile` | Take the template's `verify` and `services` targets; `dev` runs `services`, `e2e` no longer starts anything. |
| `e2e/run.sh` | Take the template's, keeping any settings your app adds to the server's line. |
| `cmd/e2edb/` | Copy both files, then `go mod tidy` (it makes `github.com/jackc/pgx/v5` a direct requirement). |

After this, `make e2e` on your machine needs `make services` (or `make dev`) first.

## 0.6.0 to 0.6.1

**The packages.** Nothing to change. `@jwcarman/roux-web` now accepts `@testing-library/jest-dom` 8
as well as 7, so an app may move to jest-dom 8 (it needs Vitest 5).

**The template's files.**

| File | What to do |
| --- | --- |
| `frontend/package.json` | Optional: `@testing-library/jest-dom` `^8.0.0`, then `npm install`. |

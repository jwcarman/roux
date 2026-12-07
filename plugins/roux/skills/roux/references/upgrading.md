# Upgrading roux

An upgrade has two halves: roux's packages (raise the versions, fix what fails) and the files the
template gave the app, which never change on their own. Do both, one release at a time, oldest
first.

## Contents

- Rules — one release at a time
- Steps — packages, template, check
- 0.21.1 to 0.22.0
- 0.21.0 to 0.21.1
- 0.20.0 to 0.21.0
- 0.19.0 to 0.20.0
- 0.18.0 to 0.19.0
- 0.17.0 to 0.18.0
- 0.16.0 to 0.17.0
- 0.15.0 to 0.16.0
- 0.14.0 to 0.15.0
- 0.13.0 to 0.14.0
- 0.12.0 to 0.13.0
- 0.11.0 to 0.12.0
- 0.10.0 to 0.11.0
- 0.9.0 to 0.10.0
- 0.8.0 to 0.9.0
- 0.7.0 to 0.8.0
- 0.6.5 to 0.7.0
- 0.6.3 to 0.6.5
- 0.6.2 to 0.6.3
- 0.6.1 to 0.6.2
- 0.6.0 to 0.6.1
- 0.5.0 to 0.6.0
- 0.4.0 to 0.5.0
- Check — how to know it is done
- Pitfalls — what goes wrong, and the fix

## Rules

- Upgrade one release at a time; each section assumes the one before.
- Copy a template file whole only when the app never edited it (`git log --oneline -- <file>` shows
  just the first commit); otherwise merge the release's change into it.
- Copy from a fresh app at the target version under the app's name and display name, never from
  roux's repository: its files carry the app's name.
- Done is the gates passing and `make dev` serving the app, not the code compiling.

## Steps

1. Packages: `go get github.com/jwcarman/roux@v<version> && go mod tidy`, then in `frontend/`
   `npm install @jwcarman/roux-web@<version>`.
2. Template: in a new folder outside the app (`mkdir -p /tmp/roux-<version> && cd /tmp/roux-<version>`),
   `npm create @jwcarman/roux-app@<version> <app-dir> -- --name "<App Name>"`: the app's directory
   name (a bare name, not a path) and display name.
3. The release's section below.
4. Run the skill's `scripts/check.sh` until `check: ok`; then `make dev` starts and answers at
   <http://localhost:5173>.

## 0.21.1 to 0.22.0

- Packages: `go get github.com/jwcarman/roux@v0.22.0 && go mod tidy`; in `frontend/`
  `npm install @jwcarman/roux-web@0.22.0`.
- Each surface on a `$param` route: add `"<p>": {"param": "<p>"}` to `data`, `"args": {"<arg>": "/<p>"}`
  to each query key whose binding passed `param("<p>")`, and `"<field>": {"@path": "/<p>"}` to the
  context of each event whose `build` read `route.<p>`.
- Its binding: `<p>: param("<p>")` in `data`, each `param("<p>")` arg as `d.<p>`, each `build` without
  `route` (`(x, route) => ({ ...x, id: route.xId })` → `(x) => x`).
- A kept list surface's lookup args: declare them in its data (`"args": {"phone": "/draft/phone"}`).
- Then `npm run surfaces` and the gates; `paramNotDeclared` names any surface missed.

## 0.21.0 to 0.21.1

- Packages: `go get github.com/jwcarman/roux@v0.21.1 && go mod tidy`; in `frontend/`
  `npm install @jwcarman/roux-web@0.21.1`. Nothing else changes.
- `go tool roux new surface` binds a kept list surface's other `data` keys (lookup, `local`, `url`)
  instead of refusing them.
- A route test from before 0.21.1 that types a phone into an add form fails: expect
  `"+16145550100"` in the command's body, as the field sends it.

## 0.20.0 to 0.21.0

- Packages: `go get github.com/jwcarman/roux@v0.21.0 && go mod tidy`; in `frontend/`
  `npm install @jwcarman/roux-web@0.21.0`; then `go tool roux generate` (each query's `sorts` and
  `search` in `contract.gen.json`).
- `go tool roux check` and `go tool roux requires` report contracts that don't load as
  `contractInvalid` findings in their files, not an error on stderr. A tool that read generate's
  output for them reads the findings instead.
- `go tool roux check` refuses a column's `sort` its query lacks (`unknownSort`) and a search box on
  a query without `"search": true` (`noSearch`): fix what it names.

## 0.19.0 to 0.20.0

- Packages: `go get github.com/jwcarman/roux@v0.20.0 && go mod tidy`; in `frontend/`
  `npm install @jwcarman/roux-web@0.20.0`. `go tool roux generate` writes
  `frontend/src/contract.gen.json`; add `src/contract.gen.json` to `frontend/.prettierignore`.
- Each `*.surface.json`: add `"data"` after `"id"` (`surfaces.md`, "Rules"), read off its binding:
  `query("x")` → `{"query": "x"}`; `url("p")` → `{"url": "p"}`; `draft(query("x"))` →
  `{"draft": "<key reading x>"}`; a `local` a query's args read → `{"argsOf": "<that query's key>"}`;
  a `local` an event's `context` reads → `{"sends": "<the command that event runs>"}`; else
  `{"local": true}`. Then `npm run surfaces` until it passes.
- Each binding: `import type { XSurface } from "./x.surface.gen"`, `bind<XSurface>(...)` in place
  of `bind<XSurfaceData, XSurfaceEvents>(...)`; `npm run format`.
- `go tool roux check --json` is `"version": 2`: findings carry `file`; app.json's `path` is `field`;
  codes are camelCase (`navUnknownRoute`); surface findings carry `component`, `prop`, `path`.
- Template files to copy from a fresh 0.20.0 app: `frontend/.prettierignore`, `e2e/tests/helpers.ts`
  and the e2e specs (fields found by role and exact name).

## 0.18.0 to 0.19.0

- Packages: `go get github.com/jwcarman/roux@v0.19.0 && go mod tidy`; in `frontend/`
  `npm install @jwcarman/roux-web@0.19.0`. roux's migration changed in place: `make db-reset` (ask
  the user first; the dev data goes).
- Write `app.json` (`app-json.md`): `name` from `DisplayName`; `superadmin` (was `OWNER`, name
  "Owner") first, then each migration-made role with a lowercase id, its `grants` (what its SQL
  granted) and a `start`; `nav` from `shell/nav.ts` (Lucide names, `LuListTodo` is `list-todo`; no
  `start`). Then `go tool roux generate` and `go tool roux check` until it says `app.json is right`.
- Server: `main.go` passes `AppJSON: appjson.AppJSON` (import the module root as `appjson`), no
  `DisplayName`; `modules.go` loses `appRoles`, its embed and `permissions()` (`var mods
  []app.Module`); delete `cmd/server/migrations/` and `permissions_test.go`; strip every
  `roux_role_permission` insert and `"app-roles"` from `After`.
- Go names: `rouxtest.New` takes no `Roles(...)` (it reads `app.json`), `a.Person(name, "user")`;
  `users.ActiveMembersWith`/`MustBeActiveWith` take `k.Roles`; `UsersOwners`→`UsersSuperAdmins`,
  `MakeOwner`→`MakeSuperAdmin`, `/owner`→`/superadmin`, `EnsureAdmin`→`EnsureSuperAdmin`,
  `LastAdminProblem()`→`LastSuperAdminProblem(name)`, `Assign`→`Give`; gone: `RoleOwner`, `Admin`,
  `Invitable`, `CheckGrants`, `/roles/invitable`.
- Front end: delete `shell/nav.ts`; `<AppShell app={APP}>`; index route
  `startFor(APP, context.me.role, location.state)`; invite picker `givableRoles(APP, me.permissions)`,
  role labels `roleName(APP, id)`; `.prettierignore` gets `src/app.gen.ts`; `renderRoute` passes a
  `role` to `signedInAs(permissions, role)`; tests use lowercase role ids. `IsoDate` is gone: a
  date is `string`; `npm run surfaces`, and `IsoDate` → `string` in your own code.
- Settings: `OWNER_*` → `SUPERADMIN_*` (and `E2E_SUPERADMIN_*`); `INVITABLE_ROLES` gone.
- Template files to copy from a fresh 0.19.0 app: `app.json`, `app.gen.go`, `cmd/server/main.go`,
  `modules.go`, `compose.yaml`, `Makefile`, `scripts/dev.sh`, `e2e/run.sh`, `e2e/tests/helpers.ts`,
  `frontend/.prettierignore`, `src/app.gen.ts`, `src/app.gen.test.ts`, `src/shell/Layout.tsx`,
  `src/routes/_signedIn/index.tsx`, `src/testing/route.tsx`, `src/users/`.

## 0.17.0 to 0.18.0

- Packages: `go get github.com/jwcarman/roux@v0.18.0 && go mod tidy`; in `frontend/`
  `npm install @jwcarman/roux-web@0.18.0 && npm run surfaces`, then the build.
- `frontend/package.json`: `@jwcarman/a2ui-chakra` and `@jwcarman/a2ui-chakra-charts` `^0.6.0`
  (was `^0.5.0`).
- A surface's `Select` is a searchable combobox: a test's `selectOptions` (Playwright
  `selectOption`) on it fails. Click `getByRole("combobox", { name })`, then the option; the box
  shows the label. A hand-written form's `SelectField` is unchanged.
- New: `MultiSelect` (a list input, long or growing) and an option's `inactive`.

## 0.16.0 to 0.17.0

- Packages: `go get github.com/jwcarman/roux@v0.17.0 && go mod tidy`; in `frontend/`
  `npm install @jwcarman/roux-web@0.17.0 && npm run surfaces`, then the build. `npm run surfaces`
  writes every `.surface.gen.ts` again: run it after the renames.
- Rename the components in every `*.surface.json`:

  | Was | Is |
  | --- | --- |
  | `InputField` | `TextField` (long text: `"type": "multiline"`) |
  | `SelectField` | `Select` |
  | `MultiSelectField` | `CheckboxGroup` |
  | `NumberField` | `NumberInput` |
  | `CheckboxField` | `Checkbox` |
  | `MoneyField` | `MoneyInput` |
  | `DateTimeField` | `DateTimeInput` (`"type"` `date`, `time`, `datetime`; none is date) |

- `helperText` is `description`.
- `CheckboxGroup` is a checkbox per option, no search chips: not for a list of thousands.
- `Heading` is gone: each surface starts with one `PageHeader` (`title`, `back` `{to, label}` on a
  record's page, `actions` the ids of its Buttons and Dialogs); delete the header `Row` and
  `Heading`. React fields in page forms (`InputField`, `SelectField`...) keep their names.
- Other surface changes (each in the `*.surface.json`):
  - `Form`: `"submit"` (id of its solid Button), that Button in `actions`, the fields in one
    `"child"` (a `Column`), not a `children` list. A Form with no Button (search, filter) is
    deleted; its fields stand alone. A Dialog's Form lists only its submit (the Dialog adds Cancel).
  - `Card`: one `child` (a `Column` for several), not `children`. `actions` now sit in the footer;
    `"actionsPlacement": "header"` keeps the title row.
  - `Text` `muted: true` → `"size": "sm"`.
  - `tone` values: `danger` → `error` everywhere (Stat, Card, series, and DataTable, DataList,
    CardList `tones` maps); a `tones` `accent` → `info`; a Stat's `accent` → no `tone`. A Stat's
    `"tone": "danger"` (red only when non-zero) → `"tone": [{ "if": { "@path": "/counts/anyOverdue" },
    "then": "error" }]`, the lookup answering the yes-or-no `anyOverdue` beside the count.
  - Stat `format` `number` → `integer` or `decimal`.
  - `Button` `when` → `visible`; `Dialog` `when` → `visible`. A DataTable row action keeps `when`
    (a row field's name).
  - `BarChart`: `rows` → `data`; series `{label, field, tone?}` → `{key, label, tone?}`; `xFormat`
    gone: a month is the text `YYYY-MM` (`"2026-09"`, drawn `Sep 26`; a first-of-month date draws
    `Sep 1`), so the lookup answers months as `text`; `format` `number` → `integer` or `decimal`;
    a series `accent` → no `tone`; the chart's own `title` replaces a Card that only titled it.
  - `MoneyInput` draft starts `null`, not `""` (`local({ ..., cost: null })`); `"min": 0` for a
    price. A draft copied from a record holds the record's `{minorUnits, currency}`.
  - `TextField` `type: "tel"` sends E.164 (`+16145550142`) whatever was typed: a test or server
    comparing the typed string fails; expect the E.164 form.
- `useWidePage()` is gone (every page is `6xl` wide): delete each call.
- Template files: `frontend/package.json` asks for `@jwcarman/a2ui-chakra` and
  `@jwcarman/a2ui-chakra-charts` `^0.5.0` (was `^0.4.0`); `frontend/src/shell/Home.tsx` uses
  `PageHeader`; `frontend/src/users/UserDetailView.tsx` takes `back` for its `PageHeader` and
  `UserDetail.tsx` passes `{ to: "/users", label: "All users" }` instead of its own link. Bring them
  over, then `npm install`. `frontend/vite.config.ts` adds `testTimeout: 15_000` under `setupFiles`
  (longer than the five seconds roux's setup gives `findBy`/`waitFor`).

## 0.15.0 to 0.16.0

- Packages: `go get github.com/jwcarman/roux@v0.16.0 && go mod tidy`; in `frontend/`
  `npm install @jwcarman/roux-web@0.16.0`. Nothing else changes.
- Template files: none changed.
- New: `go tool roux new surface` keeps a list page's surface that exists and writes the rest from
  it (`surfaces.md`, "Steps").

## 0.14.0 to 0.15.0

- Packages: `go get github.com/jwcarman/roux@v0.15.0 && go mod tidy`; in `frontend/`
  `npm install @jwcarman/roux-web@0.15.0`. Nothing else changes.
- Template files: none changed.
- New: a query's `"defaultSortDirection": "DESC"` (`cqrs.md`, "Names"). A page that starts
  `sortDirection: "DESC"` by itself: add the key to its query, `make generate`, keep the page's
  `local` the same.

## 0.13.0 to 0.14.0

- Packages: `go get github.com/jwcarman/roux@v0.14.0 && go mod tidy`; in `frontend/`
  `npm install @jwcarman/roux-web@0.14.0 && npm run surfaces`, then the build.
- A DataTable row action's `context` member now has its row field's type (a `number` column a
  `number`, a column `when` narrows a `boolean`; `version` a `number`): delete a hand conversion
  (`Number(context.seats)`); pass a field on as it is where `npm run build` names a string.
- A `date` column reads into a `string` as `2026-11-24`: a view's `to_char(day, 'YYYY-MM-DD')` for a
  contract `date` may become the column itself, under the same name.
- Template files: none changed.
- New, nothing to change: `go tool roux new surface` (`surfaces.md`, "Steps"); `draft(query(...))`
  for an edit Form (`surfaces.md`, "Rules").

## 0.12.0 to 0.13.0

- Packages: endpoints are declared in contract files (`cqrs.md`); `go tool roux generate` writes
  the Go and TypeScript. The tests that rewrote `contract.gen.ts` and `permissions.gen.ts`
  are gone. Per feature: write `<feature>.contract.json` from its Go (permission constants →
  `permissions`; row and result types → `types`; each `cqrs.Query`/`cqrs.Lookup`/`cqrs.Command` →
  `queries`/`lookups`/`commands`, a `oneof` arg as a choice, sorts from the `Sort` constants);
  delete the Go it now declares (constants, `Permissions`, types, args, inputs, `Sort`, events,
  `Endpoints`); `make generate`; implement `Handlers` (the compiler names each method); give each
  input type `Validate() (T, error)` for its rules beyond the shape; use the generated sort keys.
- Answers that change: a malformed id in a read's args is a `400` on the arg (was `404`); shape
  problems are answered before `Validate` runs. In `contract.gen.ts` a required input member is
  required and a row's or arg's choice is a union: `npm run build` names each binding or test that
  breaks.
- Template files: `go get -tool github.com/jwcarman/roux/cmd/roux` and `go mod tidy`; the
  `Makefile`'s `generate` and `db-reset` targets (and `.PHONY`); `cmd/server/contract_test.go` from the fresh app
  (`rouxtest.Generated(t, "../..")`); delete `TestTheFrontEndListsEveryPermission` from
  `cmd/server/permissions_test.go`; delete `endpoints()` from `cmd/server/modules.go`.
- Rules move to the contract: each length, range or count `Validate` checks becomes a limit on the
  input field (`{ "type": "text", "max": 120 }`, `cqrs.md`) and leaves `Validate` (with its `Max...`
  constants). In every surface delete `required`, `@checks` and `serverError` from fields
  (`<Surface>` refuses them); the submit's `context` must send each field's path. In every binding
  delete `command(...)`'s `errors` option and the `errors` local; `npm run surfaces`. A hand-written
  schema for a command's input becomes `commandSchemas.<command>` (`.omit(...)` what the page
  supplies).
- Answers that change: a missing non-text member is `Must not be empty` (was `Must not be blank`); a
  malformed date or time is `Is not in the expected format` (was `Invalid value`).
- New, nothing to change: `MultiSelectField` (`f.MultiSelectField`, `MultiSelectOption`,
  `MultiSelectFieldProps`) picks several for a `list(...)` field, and the catalog has it for a
  surface's list input. A checkbox-per-person field can become one. The catalog (0.7.0) also has
  `NumberField` and `CheckboxField` for a surface's number and boolean inputs, and its builder
  `nullable(scalar)`.
- Money and moments: the contract's `money` kind (`money.md`) and the catalog's (0.8.0) `MoneyField` and
  `DateTimeField`. An app whose contract takes money doesn't start without `ORG_CURRENCY`: set it in
  `scripts/dev.sh`, `compose.yaml`, `e2e/run.sh`. `Money` is a reserved type name; an input taking money
  may not name a field `amounts` or `useCurrency`. `currencySymbol` is `currencyPlacement(cur).symbol`.
  `money()` reads the locale's format (`450.50` in de-DE is `Must be an amount`); `moneyInputOf` writes
  the locale's decimal mark. `dateTimeInputOf` is gone and `InputField` takes no `datetime-local`: use `DateTimeField`. A moment reads back from Postgres in UTC (`...Z`): a test matching an offset
  fails. `rouxtest`'s Kit has an organization (UTC, en-US, USD).
- New, nothing to change (catalog 0.13.0): `links` (emailed links, a contract endpoint's `"link"`),
  `mail` (an app's own emails, `k.Mail`), `pgdb.AfterCommit`, `app.PublicURL`, `PublicFrame`, a DataList
  item's `hideWhenEmpty`. `cqrs.Module` migrates `roux-links` on the next start. Template file: `go.mod`'s `go 1.27.0` is
  `go 1.27.4` (1.27.0's standard library has known vulnerabilities).
- Texts (`sms`, `email.md`): in `cmd/server/modules.go` add `texts, err := app.SMSFromEnv(email)` and
  `mods = append(mods, email, texts, members, cqrs.Module{})`; it migrates `roux-sms`. Deployed apps that
  define a text need `SMS_PROVIDER=twilio`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `SMS_FROM`.
- The outbox (`email.md`): every email and text is queued in the command's transaction; River's
  tables, `roux-outbox` and `roux-mail` migrate on the next start. A deployed app must set
  `MAIL_PROVIDER` (`smtp` with `SMTP_ADDR`, which has no default now, or `resend` with
  `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, `MAIL_FROM`). `emaillink.Message`/`SMTPSender` are
  `mail.Message`/`mail.SMTP`; `emaillink.Sender`, `SenderFunc`, `Config.Sender` are gone (apps never
  name them; the compiler names any use). `linkSent` means queued. Mailpit is gone: template files
  `compose.yaml`, `Makefile`, `scripts/dev.sh`, `cmd/e2eservices/`, `e2e/run.sh`,
  `e2e/playwright.config.ts`, `e2e/tests/helpers.ts` (take the template's; merge the app's own
  helpers). The `mailpit` binding and `E2E_MAILPIT_URL` are gone.
- New, nothing to change (catalog 0.14.0): `roux_delivery`'s `state` and `note`, the contract's
  `delivery` kind, the `delivery` format, a DataList item's `detail`; `app.Assemble` stops what it
  started when a later module fails to start.
- New, nothing to change (catalog 0.12.0): `moment` format, CardList `link`, Dialog `adds`/`variant`, a
  `start` place per role, `users.ActiveMembersWith`/`MustBeActiveWith`.
- Charts (catalog 0.11.0, `BarChart`): add `"@chakra-ui/charts": "^3.38.0"` and `"recharts": "^3.11.3"` to
  `frontend/package.json`'s `dependencies`, then `npm install`: roux-web's new peers.
- New, nothing to change (catalog 0.10.0): `build(context, route)` reads the page's `$params`;
  `DataList`; Button and Dialog `when`; a DataTable row click opens its first link column's route (`TanstackTable`'s
  `onRowClick`); `param("x")` query args and `{ navigate, params }` after a
  command (`surfaces.md`); `Dialog`; DataTable `actions` and its `number` format; money and number
  columns end-aligned (`meta: { align: "end" }` on a hand-written table's column); `InputField` types
  `search` and `url`; `npm run surfaces` refuses a prop the catalog refuses. The contract's `email` and
  `phone` kinds replace a `text` field plus a `Validate` check.
- Template file: `frontend/package.json`'s scripts are `"surfaces": "roux-surface-types"` and
  `"surfaces:check": "roux-surface-types --check"` (no glob: the bin finds every surface under `src/`,
  and an app with none passes).
- A member of the wrong type (`1.5` for an integer) is a 400 with `errors` on that field (`Must be a
  whole number`), no longer a `detail` saying `has the wrong type`; a test matching the old words fails.
- Replace `.claude/skills/roux/` with the fresh app's copy.

## 0.11.0 to 0.12.0

- Packages: `formatInstantDate(x)` is `formatDate(x)` (it takes a day or a zoned moment); the type
  checker names each. `activityQuery(key, url, params?)` takes a query's args.
- Template files: `scripts/dev.sh` gains `set +m` after `web=$!`. Replace `.claude/skills/roux/`
  with the fresh app's copy.

## 0.10.0 to 0.11.0

- Packages: nothing to change. Requests sent with roux-web's client name their page (`roux.page`).
- Template files: nothing. Replace `.claude/skills/roux/` with the fresh app's copy.

## 0.9.0 to 0.10.0

- Packages: nothing to change in a template-made app. Code that built `authn.Config` itself sets
  `Access: authz.Service{Pool: pool}.AccessOf` (was `Permissions: ...PermissionsOf`); code that
  called `PermissionsOf` calls `AccessOf(...)` and reads `.Permissions`.
- Template files: `compose.yaml`'s `app` service gains `OTEL_EXPORTER_OTLP_ENDPOINT:
  ${OTEL_EXPORTER_OTLP_ENDPOINT:-}` and `OTEL_RESOURCE_ATTRIBUTES: ${OTEL_RESOURCE_ATTRIBUTES:-}`.
  Copy those two lines in. Replace `.claude/skills/roux/` with the fresh app's copy.

## 0.8.0 to 0.9.0

- Packages: every `DataTable` binds `pageIndex`, `sortBy` and `sortDirection`, and its query reads
  them. After the upgrade `npm run surfaces` names each table missing one; add it beside the others
  (`"sortBy": {"@path": "/itemsArgs/sortBy"}`), start it in the binding's `local` (`sortBy: ""`,
  `sortDirection: "ASC"`), pass it to the table's query, then `npm run surfaces` again. A table whose
  query doesn't read one fails its route's test, naming the arg to pass.
- Template files: nothing. Replace `.claude/skills/roux/` with the fresh app's copy.

## 0.7.0 to 0.8.0

- Packages: nothing to change. New: `navigate(to)` and the `{ navigate: to }` step in a binding
  (`surfaces.md`).
- Template files: take the fresh app's `Makefile` (golangci-lint downloaded once per machine;
  `verify` and `build` install and build the front end only when it changed) and `e2e/run.sh`
  (installs its packages only when their lock changed), keeping any target or server setting the
  app added. Then delete the old `bin/golangci-lint-*`. Replace `.claude/skills/roux/` with the
  fresh app's copy.

## 0.6.5 to 0.7.0

- Packages: nothing to change. The contract test became one line (gone in 0.13.0).
- Template files, for an app with no surface yet (one that has a surface already did all this by
  hand; optionally move to the template's shape): from the fresh app, copy
  `cmd/server/contract_test.go`, `frontend/src/surfaces.ts` and `frontend/src/contract.gen.ts`; in
  `cmd/server/modules.go`, add `cqrs.Module{}` after `members` and the `endpoints()` function;
  merge `frontend/package.json` (the `@a2ui/react`, `@a2ui/web_core` and `zod3` dependencies, the
  `surfaces` and `surfaces:check` scripts, then `npm install`), `frontend/vite.config.ts` (the
  `build.rolldownOptions` chunks) and `frontend/.prettierignore` (`src/contract.gen.ts`,
  `src/**/*.surface.gen.ts`). Then `go test ./cmd/server` twice.
- An app whose contract test lists endpoints itself: move the list into `endpoints()` and take the
  template's one-line test.
- Replace `.claude/skills/roux/` with the fresh app's copy.

## 0.6.3 to 0.6.5

- Packages: nothing.
- Template files: roux's skill now ships in the app as `.claude/skills/roux/`, copied as it is. Copy
  that folder from the fresh app, and remove `extraKnownMarketplaces` and `enabledPlugins` from
  `.claude/settings.json` (delete the file if nothing else is left), or the skill loads twice.
- From now on, every upgrade replaces `.claude/skills/roux/` whole with the fresh app's copy.

## 0.6.2 to 0.6.3

- Packages: nothing to change. `app.Main` now reads service bindings and `.env` (neither there:
  as before).
- Template files, optional: the `Makefile`'s `verify` target (fastest first); `"typecheck": "tsc -b"`
  in `frontend/package.json`'s scripts; `cmd/e2edb/` replaced by `cmd/e2eservices/`; the template's
  `e2e/run.sh` (keep the app's own server settings) and `scripts/dev.sh`.

## 0.6.1 to 0.6.2

- Packages: nothing. Template files, optional (`make verify`, and `make e2e` on given services):
  `Makefile` (`verify`, `services`; `dev` runs `services`; `e2e` starts nothing), `e2e/run.sh`
  (keep the app's own server settings), `cmd/e2edb/` (both files, then `go mod tidy`).
- After it, `make e2e` needs `make services` (or `make dev`) first.

## 0.6.0 to 0.6.1

- Nothing required. roux-web accepts `@testing-library/jest-dom` 7 or 8; the template moved to
  `^8.0.0` (needs Vitest 5), optional for an app.

## 0.5.0 to 0.6.0

Packages:

- `react-dom` is a peer of `@jwcarman/roux-web`: `npm install react-dom` in `frontend/` if missing.
- `<TableView insetFooter>` is gone: delete the prop.
- The theme's `depth` (`flat` | `raised`) is required on a save; roux migrates the stored theme. A
  hand-built test theme adds `depth: "flat"`.
- Surfaces, `cqrs`, `app.Config.Look`, `scope.Kinds`: new, optional; nothing to change.

Template files:

- `frontend/src/routes/_signedIn/-appearance.test.tsx`: the fixture's theme adds `depth: "flat"`.

## 0.4.0 to 0.5.0

Packages:

- `historyQuery` → `activityQuery` (`@jwcarman/roux-web/activity`), same arguments.
- A user's history shows only roux's `user.*` kinds: rename any app kind named `user.*`.
- `OrganizationContext.weekStart` is required: a hand-built test context adds `weekStart: 0`.

Template files:

- Copy `.air.toml` and `scripts/dev.sh` (new).
- `go get -tool github.com/air-verse/air@v1.67.4`, then `go mod tidy`.
- `Makefile`: merge `dev` (runs `scripts/dev.sh`, prerequisite `frontend/node_modules/.package-lock.json`),
  `lint` (the pinned `GOLANGCI_LINT_VERSION` and its `$(GOLANGCI_LINT)` rule), and the rules for
  `frontend/node_modules/.package-lock.json` and `frontend/dist/index.html`.
- `e2e/run.sh`: the front-end line is `make --no-print-directory frontend/dist/index.html`.
- `frontend/vite.config.ts`: the `serverShell()` plugin, `server.port: 5173`, `strictPort: true`.
- `frontend/index.html`: the theme script is `<script nonce="__CSP_NONCE__">`.
- `.gitignore` `/tmp/`, `.dockerignore` `tmp`.

## Check

`make dev` serves <http://localhost:5173> with the app's name in the tab (not `__APP_NAME__`) and
signs in; editing a Go file restarts the server.

## Pitfalls

- Copying the Makefile from roux's repository: it builds `bin/roux-app`, not the app's binary.
- Skipping the template half: the app compiles, but `make dev` is the old one-shot build.
- `npm create` with a path, or in the app's own folder: it takes a bare name and refuses a
  directory that exists; `cd` to a new folder first.

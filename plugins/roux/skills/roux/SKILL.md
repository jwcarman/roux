---
name: roux
description: Builds and changes features in a Go + React app built on roux (Go module github.com/jwcarman/roux, npm @jwcarman/roux-web) - SQL migrations, domain services, cqrs queries and commands, errors, permissions, paged lists, screens drawn as A2UI surfaces with their bindings, and their tests. Use it whenever the project's go.mod requires github.com/jwcarman/roux or its frontend uses @jwcarman/roux-web, a *.surface.json, bind or Surface, even when the user does not say "roux".
---

# roux

roux is the base of a Go + React 19 app: Go packages for what an app never changes (sign-in,
roles and permissions, the team, errors, paging, money, dates, the activity log) and plain app code
for what it does (tables, domain services, queries and commands, screens). A feature's server is
its contract file plus Go; its screens are **surfaces**: A2UI JSON drawn from roux's catalog, with a
TypeScript binding over the feature's queries and commands. There is one way to do each thing, and
roux's names are its own (`Handlers`, `problem.InvalidField`, `page.New`, `bind`): take them from
these references, not from general Go or React knowledge.

This skill covers roux **0.13.0** and later, in an app made by `create-roux-app` (its
`cmd/server/modules.go`, `internal/<feature>/` packages and 100% frontend coverage gate). Check
`github.com/jwcarman/roux` in `go.mod` and `@jwcarman/roux-web` in `frontend/package.json`; older
(0.3.0 and earlier were Spring Boot): tell the user before anything else.

## How to read this skill

Every file you read stays in your context for the rest of the session, so read little, and late.

1. **One side at a time.** The server first (contract, then Go), then its pages. A session building
   only one side reads only that side's files.
2. **Read the side's start file, and only it.** `feature.md` (server) and `surfaces.md` (pages) are
   complete for the common job: every file, in order, with its tests.
3. **Open another reference only when you reach the step that needs it**: a step that names it, or a
   task its row below describes. Not up front, not "to be safe". For one fact in a long reference,
   search it (`grep -n` a name) instead of reading it whole.
4. **Never read roux's source, `node_modules` or a generated file** (`contract.gen.go`,
   `*.surface.gen.ts`) to learn an API. The references name every export. For the methods a
   contract wants, run `go doc ./internal/<feature> Handlers`; for anything else, write the code and
   let the build and the check script name what is wrong.
5. **In a grown app, copy the nearest feature**: open the existing feature most like the task
   (`internal/<feature>/`, `frontend/src/<feature>/`) and copy its shape; use the references for
   names and rules.

## The conventions

- **The contract file is a feature's ports**: `internal/<feature>/<feature>.contract.json` declares
  its permissions, types, queries, lookups and commands; `make generate` writes the Go and
  TypeScript, and the feature's `Service` implements `Handlers`. Never write those types or
  endpoints by hand: a second copy drifts.
- **Generated files are never edited**: `contract.gen.go`, `contract.gen.ts`, `permissions.gen.ts`
  (`make generate`), `*.surface.gen.ts` (`npm run surfaces`), `routeTree.gen.ts`. They are rewritten.
- **A handler is thin**; the rules live in the domain service, so every caller gets them. A rule
  about one input field (required, length, range) is a limit in the contract, which the server and
  the browser's forms both check.
- **Refusals are `*problem.Problem` values returned as the error** (`problem.InvalidField`,
  `problem.NotFound`, `problem.Conflict`, `problem.StaleVersion`); never write an error response.
  Messages are for people, in roux's words.
- **Every endpoint has a permission, never a role**: roles are data the owner edits. Grants go in
  the feature's migration, by role name.
- **Screens are surfaces**, never hand-written React: a screen the catalog can't draw needs a new
  primitive in roux-web (`a2ui-catalog.md`), so tell the user.
- **Time from the module's clock, today from the organization's zone**, so tests set the time.
- Import roux-web from its subpaths (`@jwcarman/roux-web/surface`...): it has no root export.
- Never suppress a warning (no `//nolint`, no `eslint-disable`); no star imports.

## Which reference

**The server** (`internal/<feature>/`)

| The task | Read |
| --- | --- |
| **A feature's server, or a field added to one: table, contract, service, handlers, Go tests, turning it on** | `references/feature.md` (~5,600 tokens) — start here |
| A contract field type, limit, choice, arg, sort or generated name the recipe doesn't show; idempotency | `references/cqrs.md` (~2,300 tokens) |
| A list's view, filters, sorts, ordered rows, a column only some see | `references/lists.md` (~1,400 tokens) |
| A refusal: 404, a rule, a field, a 409, a stale save, another feature holds it | `references/errors.md` (~1,600 tokens) |
| Go tests beyond the recipe: `rouxtest`, people and browsers, the clock | `references/tests.md` (~950 tokens) |
| Permissions, roles, invitable roles, the last administrator | `references/permissions.md` (~1,400 tokens) |
| Users, invitations, referring to people, a table per user | `references/users.md` (~1,600 tokens) |
| A record's history, an activity feed | `references/activity-log.md` (~2,000 tokens) |
| Emails and texts (`mail`, `sms`, `outbox`), delivery, bounces, an emailed link to a customer's page (`links`) | `references/email.md` (~3,800 tokens) |
| Telemetry | `references/telemetry.md` (~590 tokens) |

**The pages** (`frontend/src/<feature>/`)

| The task | Read |
| --- | --- |
| **A page: starting a list or record page (`go tool roux new surface`), the nav entry, `bind`, tables, dialogs, row actions, editing a record, a field added to a page** | `references/surfaces.md` (~2,800 tokens) — start here |
| A component the generated page doesn't have: its props (Card, Stat, CardList, BarChart, Calendar, FilterChips, DataList), a table column's formats, a dashboard | `references/components.md` (~1,300 tokens) |
| A form field beyond the generated ones, its rule and message, two fields in order | `references/forms.md` (~1,600 tokens) |
| Route tests beyond the generated one, MSW answers, problems, Playwright | `references/screen-tests.md` (~1,500 tokens) |
| Toasts, confirmations, a button that runs a mutation, error pages | `references/feedback.md` (~1,300 tokens) |

**Both sides**

| The task | Read |
| --- | --- |
| Money (and the `ORG_CURRENCY` setting) | `references/money.md` (~1,300 tokens) |
| Today, the organization's zone and week, dates and times, a date in the URL | `references/dates.md` (~1,600 tokens) |

**The app, and roux itself**

| The task | Read |
| --- | --- |
| A new app, modules, environment settings, `main.tsx`, the session and guards, navigation, theme, sign-in | `references/app-setup.md` (~3,300 tokens) |
| Upgrading the app to a new roux release | `references/upgrading.md` (~3,700 tokens) |
| Adding a primitive to roux's catalog, roux-web's React layer | `references/a2ui-catalog.md` (~3,000 tokens) |

## Before you finish

From the app's root, run `bash <this skill's base directory>/scripts/check.sh` and fix what it
reports until it ends `check: ok`. It runs the Go and frontend gates in the order the build needs
and stops at the first failure, saying what to fix. A failing test is a finding to fix, not to
delete.

It names each step it skipped. When it skipped the Go tests (no database), tell the user, and read
your Go tests against `feature.md` step 5: role names exist, `a.Role` comes before `a.Migrate`, and
every request body satisfies the input's rules except in the test of that rule.

If no reference covers what the task needs, say so to the user rather than inventing an API.

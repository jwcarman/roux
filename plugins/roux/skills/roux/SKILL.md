---
name: roux
description: Builds and changes features in a Go + React app built on roux (Go module github.com/jwcarman/roux, npm @jwcarman/roux-web) - SQL migrations, domain services, cqrs queries and commands, errors, permissions, paged lists, screens drawn as A2UI surfaces with their bindings, and their tests. Use it whenever the project's go.mod requires github.com/jwcarman/roux or its frontend uses @jwcarman/roux-web, a *.surface.json, bind or Surface, even when the user does not say "roux".
---

# roux

roux is the base of a Go + React 19 app: Go packages for sign-in, roles and permissions, errors,
paging, money, dates and the activity log, and app code for each feature. A feature's server is a
contract file (`<feature>.contract.json`) plus Go; its pages are surfaces (A2UI JSON with a
TypeScript binding). Names are roux's own (`Handlers`, `problem.InvalidField`, `page.New`, `bind`):
take them from these references, never from general Go or React knowledge.

Covers roux **0.20.0** and later, in an app made by `create-roux-app`. Check `github.com/jwcarman/roux`
in `go.mod` and `@jwcarman/roux-web` in `frontend/package.json`; if older, tell the user first.

## Reading this skill

- Build one side per pass: the server, then its pages. Read only that side's files: everything read
  stays in context and costs every later request.
- Read the side's start file whole (`feature.md` or `surfaces.md`) and nothing else first: each is
  complete for the common job.
- Open another reference only at the step or task that names it, not ahead "to be safe". Read its
  `## Contents` (the first ~20 lines), then only the section the task needs: `grep -n '^## '` for
  its line, and read to the next `## `. A section named in a pointer ("`lists.md`, "Names"") is the
  `##` heading to read.
- Never read roux's source, `node_modules` or a generated file to learn an API: the references name
  every export. Run `go doc ./internal/<feature> Handlers` for the methods a contract wants; let the
  build and the check script name anything else.
- In a grown app, copy the nearest feature's shape (`internal/<feature>/`, `frontend/src/<feature>/`);
  take names and rules from the references.

## Conventions

- Declare endpoints only in the contract file, then `make generate`: hand-written types and endpoints
  drift from it.
- Never edit `contract.gen.go`, `contract.gen.ts`, `permissions.gen.ts`, `app.gen.go`, `app.gen.ts`,
  `*.surface.gen.ts` or `routeTree.gen.ts`: generators rewrite them.
- Keep handlers thin; put rules in the domain service: every caller then gets them.
- Put a one-field rule (required, length, range) in the contract as a limit: the server and the
  browser's forms both check it from there.
- Return refusals as `*problem.Problem` (`problem.InvalidField`, `problem.NotFound`,
  `problem.Conflict`, `problem.StaleVersion`); never write an error response: roux renders the
  problem.
- Give every endpoint a permission, never a role, and grant it in `app.json` (never SQL): one file
  says who may do what.
- Draw pages as surfaces, never hand-written React. A screen the catalog can't draw needs a roux-web
  primitive (`a2ui-catalog.md`): tell the user.
- Take time from the module's clock and today from the organization's zone: tests set the time.
- Import roux-web from its subpaths (`@jwcarman/roux-web/surface`...): it has no root export.
- Never suppress a warning (`//nolint`, `eslint-disable`); no star imports.

## Which reference

**The server** (`internal/<feature>/`)

| The task | Read |
| --- | --- |
| **A feature's server, or a field added to one: table, contract, service, handlers, Go tests, turning it on** | `references/feature.md` (~5,600 tokens) — start here |
| A contract field type, limit, choice, arg, sort or generated name the recipe doesn't show; idempotency | `references/cqrs.md` (~1,900 tokens) |
| A list's view, filters, sorts, ordered rows, a column only some see | `references/lists.md` (~1,400 tokens) |
| A refusal: 404, a rule, a field, a 409, a stale save, another feature holds it | `references/errors.md` (~1,600 tokens) |
| Go tests beyond the recipe: `rouxtest`, people and browsers, the clock | `references/tests.md` (~950 tokens) |
| app.json: the app's name, roles (what each grants, where each opens), the sidebar; `go tool roux check` | `references/app-json.md` (~1,250 tokens) |
| Permissions in code: who holds one, keeping the last superadmin | `references/permissions.md` (~1,000 tokens) |
| Users, invitations, referring to people, a table per user | `references/users.md` (~1,600 tokens) |
| A record's history, an activity feed | `references/activity-log.md` (~2,000 tokens) |
| Emails and texts (`mail`, `sms`, `outbox`), delivery, bounces, an emailed link to a customer's page (`links`) | `references/email.md` (~3,800 tokens) |
| Telemetry | `references/telemetry.md` (~590 tokens) |

**The pages** (`frontend/src/<feature>/`)

| The task | Read |
| --- | --- |
| **A page: starting a list or record page (`go tool roux new surface`), the sidebar entry, `bind`, tables, dialogs, row actions, editing a record, a field added to a page, a page drawn before its contract (`go tool roux requires`)** | `references/surfaces.md` (~5,700 tokens) — start here |
| A component the generated page doesn't have: its props (Card, Stat, CardList, BarChart, Calendar, FilterChips, DataList), a table column's formats, a dashboard | `references/components.md` (~1,600 tokens) |
| A form field beyond the generated ones, its rule and message, two fields in order | `references/forms.md` (~1,800 tokens) |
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
| Upgrading the app to a new roux release | `references/upgrading.md` (~6,300 tokens) |
| Adding a primitive to roux's catalog, roux-web's React layer | `references/a2ui-catalog.md` (~3,000 tokens) |

## Before you finish

- Run `bash <this skill's base directory>/scripts/check.sh` from the app's root; fix what it names
  and rerun until `check: ok`. Fix a failing test; never delete it.
- If it skipped the Go tests (no database), tell the user, and read each Go test against
  `feature.md` step 5: role names exist, `a.Role` before `a.Migrate`, bodies satisfy the input's
  rules except in that rule's test.
- If no reference covers the task, tell the user; never invent an API.

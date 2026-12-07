# app.json: the app's name, roles and sidebar

`app.json`, at the app's root beside `go.mod`, declares the app's name, its roles (what each grants,
where each opens) and its sidebar. roux reads it at startup; `go tool roux generate` turns it into
`app.gen.go` and `frontend/src/app.gen.ts`; `go tool roux check` checks it. Checking permissions in
code: `permissions.md`.

## Contents

- Rules — one file, ids and names, superadmin
- Names — the file's keys, the commands, the generated names
- Steps — grant a permission, add a role, add a sidebar entry, remove a role
- Example — a team with an office and plumbers
- Check — `go tool roux check`
- Pitfalls — what goes wrong, and the fix

## Rules

- Every grant is in `app.json`: never SQL, never startup code. A permission no role grants is
  superadmin's alone (owner-only).
- `users.superadmins` is in no role's `grants`: its holder can make themselves a superadmin (`go tool roux check` refuses it).
- `superadmin` is roux's role: declare it with a `name` and a `start` only (no `grants`, no
  `includes`, included by none). It holds every permission the app declares. It is never given by an
  invitation.
- A role's `id` is lowercase (`office-manager`) and what code and the database use; its `name` is
  what people read and may change freely. Name a role by its id in code and tests, by its name in
  copy.
- A role has `grants`, `includes` (other roles' ids, followed transitively) or both, and a `start`:
  a sidebar entry it may see.
- A sidebar entry's `to` is a page (no path parameter) in `routeTree.gen.ts`; `icon` is Lucide's own
  name (`layout-dashboard`); `permission` a declared one (absent: everyone signed in); `description`
  one sentence.
- After any change, `go tool roux generate` (`make generate`); commit the generated files, never
  edit them.

## Names

- File: `name`; `roles[]`: `id`, `name`, `grants[]`, `includes[]`, `start`; `nav[]`: `label`, `to`,
  `icon`, `permission`, `description`. Unknown keys are refused.
- `go tool roux check` (exit 1 on a mistake; checks every surface too, `surfaces.md`),
  `go tool roux check --json` (`"version": 2`: findings, each with `file`, `code` (`navUnknownRoute`),
  `field` (`nav[1].to`) and `message`; roles, permissions, pages, sidebar; a contract that doesn't
  load is `contractInvalid` in its file, and nothing else is checked), `go tool roux generate`.
- Generated: `app.gen.go` (package `appjson`, `appjson.AppJSON` for `app.Config.AppJSON`);
  `frontend/src/app.gen.ts` (`APP`, `SUPERADMIN`).
- Go: `authz.SuperAdmin`; `Kit.Roles` (`authz.Roles`: `Holding`, `Find`, `Name`, `Permissions`,
  `All`). TypeScript: `navItemsFor`, `startFor`, `givableRoles`, `roleName` (`app-setup.md`).
- Settings: `SUPERADMIN_EMAIL`, `SUPERADMIN_NAME` (the first superadmin, both or neither);
  `APP_NAME` overrides `name`; `OIDC_SIGNUP_ROLE` (a role id, never superadmin; required when a provider has a `signUp` rule).

## Steps

Grant a feature's permission: add it to the `grants` of each role that should hold it (or to none),
then `make generate`.

Add a role: an entry in `roles`, where the invite picker should offer it; then `make generate`.

Add a sidebar entry: `go tool roux new surface` adds a list page's (icon `list`, a stand-in
description). Make the icon and description fit, then `cd frontend && npm run build` (TanStack
Router puts the page in `routeTree.gen.ts`), then `go tool roux generate`.

Remove a role, or change its id, while people hold it: two deploys. First move them to another role
on the users page; then remove it. Startup refuses, naming them, while anyone holds an undeclared role.

## Example

```json
{
  "name": "Northside Plumbing",
  "roles": [
    { "id": "superadmin", "name": "Owner", "start": "/dashboard" },
    { "id": "plumber", "name": "Plumber", "grants": ["users.read", "jobs.work"], "start": "/today" },
    { "id": "user", "name": "Office", "grants": ["users.read"], "start": "/users" }
  ],
  "nav": [
    { "label": "Dashboard", "to": "/dashboard", "icon": "layout-dashboard", "permission": "estimates.read",
      "description": "What is open, won and lost, at a glance." },
    { "label": "Today", "to": "/today", "icon": "sun", "permission": "jobs.work",
      "description": "Your jobs today: where, what, and checking in and out." },
    { "label": "Users", "to": "/users", "icon": "users", "permission": "users.read",
      "description": "Who can use the app and what they may do." }
  ]
}
```

`estimates.read` is granted to no role: only the Owner sees the Dashboard.

## Check

`go tool roux check` until it prints `app.json is right`, then `make generate`. The output lists each
role's permissions and what only superadmin holds: read it against what the user asked for.

## Pitfalls

- `go tool roux generate` refuses a sidebar `to` that is not a page: the page's route is not in
  `routeTree.gen.ts` yet. `cd frontend && npm run build`, then generate again.
- A grant to a role in a feature's migration: there is no grant table; grant it here.
- A stale `app.gen.ts` after editing `app.json`: `rouxtest.Generated` fails naming it; `make generate`.
- A test signing someone in as a role `app.json` does not declare: `rouxtest` fails naming the
  roles there are; use one of them (`authz.SuperAdmin`, `"user"`).
- `if role == "plumber"` in code: check a permission (`permissions.md`).

# app.json: the app's roles and navigation as data

Approved by James: pending. Asked for by Fabio (`fabio/docs/roux-boundary.md`, asks 1 and 2).

## Intent

A roux app's global facts (its roles, what each grants, its sidebar, where each person lands) live in
one file, `app.json`, that roux reads, generates from and checks. Today they are spread over SQL
migrations, `frontend/src/shell/nav.ts`, the `INVITABLE_ROLES` and `OWNER_EMAIL` variables and Go
code, so an agent forgets one (a feature's grant left out of its migration answers 403 for that role,
quietly; the scaffold prints the nav entry and the builder never pastes it), and Fabio copies them
(it assumed Home was the start page, and every scenario failed when a feature moved it).

The rule from the boundary doc: roux owns facts, Fabio owns policy, and Fabio never holds a copy of
a roux fact. `app.json` and `roux check --json` are how Fabio asks.

## Goals

- `app.json` is the only place an app declares its roles, their grants, their start pages and the
  sidebar. Nothing else may.
- Roles and grants are never stored in the database; only who holds which role is.
- `roux check` checks `app.json` deterministically (no build, no browser, no database), with
  `--json` output Fabio applies its policy to, and reports every page the app has.
- `roux new surface` writes the sidebar entry into `app.json` instead of printing it.

## Non-goals

- Routes built from data. Routes stay TanStack file routes, written by `roux new surface`.
  `app.json` does not list every page; `roux check` reports them from the route tree. *(James and
  the assistant agreed: routes from data would rewrite the template, both apps and every route test
  for no measured gain to agents; the contract file's two evals tied on cost.)*
- A roles screen. Role definitions change only by editing `app.json`.
- An endpoint serving roles. The front end gets them from the generated file (below).
- Existing apps. Nothing on roux is live: the template and both examples change in place, as if role
  SQL never existed. The upgrading guide says only that roles and the sidebar moved to `app.json`.
- Fabio's other asks (start-page-agnostic e2e helpers, text from data on surfaces, page objects).
  Separate designs, after this one.

## Anti-goals

- A second place a role or grant can be written (SQL, Go, an environment variable). One way.
- A fact that only fails at runtime in production when it could fail at `roux check` or the build.
- Silent loss of access: a change to `app.json` that strips someone's access without saying so.

## The file

At the app's root, beside `go.mod`. Unknown keys are refused, naming the allowed ones.

```json
{
  "name": "Northside Plumbing",
  "roles": [
    { "id": "superadmin", "name": "Owner", "start": "/dashboard" },
    { "id": "manager", "name": "Office manager", "includes": ["plumber"],
      "grants": ["customers.read", "estimates.read", "invoices.read"], "start": "/dashboard" },
    { "id": "plumber", "name": "Plumber", "includes": ["user"], "grants": ["jobs.work"], "start": "/today" },
    { "id": "user", "name": "Team member", "grants": ["users.read"], "start": "/" }
  ],
  "nav": [
    { "label": "Home", "to": "/", "icon": "house", "description": "A welcome page." },
    { "label": "Dashboard", "to": "/dashboard", "icon": "layout-dashboard", "permission": "estimates.read",
      "description": "What is open, won and lost, at a glance." },
    { "label": "Jobs", "to": "/jobs", "icon": "wrench", "permission": "jobs.read",
      "description": "The work sold, waiting for a day and a plumber, then booked." },
    { "label": "Users", "to": "/users", "icon": "users", "permission": "users.read",
      "description": "Who can use the app and what they may do." }
  ]
}
```

### Roles

- `id`: lowercase, unique; what code, the database and Fabio use. `name`: what a person sees, the
  app's to choose.
- `superadmin` is roux's constant id (`authz.SuperAdmin` in Go, `SUPERADMIN` in roux-web's
  generated file). It must be declared (it needs a name), may not have `grants` or `includes`, and may
  not be included. It holds every permission the app declares: it includes every other role, plus the
  permissions no role grants (owner-only ones such as `theme.manage`). The first person into the app
  gets it (`SUPERADMIN_EMAIL`, renamed from `OWNER_EMAIL`), and the last active holder cannot be
  removed, as with OWNER today. It is given only by the existing "make an owner" flow (recent
  sign-in, `users.owners`), never by an invitation.
- Every message a person reads names a role by its `name`, never its id: "The last Owner can't be
  removed", "Grace is now an Office manager". Ids appear only in code, logs, `roux check` and errors
  meant for the developer.
- `grants`: declared permissions. `includes`: other role ids; a role holds its grants plus everything
  its included roles hold, transitively. Every role but `superadmin` has `grants` or `includes`.
- `start` (required on every role, `superadmin` included): the path a holder lands on after sign-in;
  a nav entry the role may see, never a record page. A person holds exactly one role (as today:
  `ChangeRole` replaces it), so there is no tie-break.
- roux's own modules' permissions (`users.read`, `users.invite`, `theme.manage`...) are granted in
  `app.json` like any other; roux grants nothing implicitly (the template's `user` grants
  `users.read`, as its SQL does today). One way: every grant is in the file.
- Removing a role, or changing its id, while people hold it: startup and `roux check` cannot see the
  database, so startup refuses, naming the people. The fix is two deploys, no SQL: move them to
  another role on the users page while the old role is still declared, then remove it. A role's
  `name` changes freely (it is display only).
- Array order is the order the invite and change-role pickers offer roles.

### Navigation

- `nav` is the sidebar, in order. `label` and `to` unique; `to` a route that exists; `permission` a
  declared permission (absent: everyone signed in sees it); `icon` a Lucide icon by Lucide's own name
  (`wrench`); `description` as today.
- A person sees an entry when their role's flattened permissions include its `permission`. Entries
  name permissions, never roles, so adding a role never touches the sidebar.
- `start: true` on entries is gone; start pages are on roles.

## How each side reads it

- **One set of rules, in Go:** a package (`appfile`, say) reads and checks `app.json`; `roux check`
  and `roux generate` (the Go CLI) and the server's startup all call it, so every rule exists once.
- **The declared permissions** are the ones `roux generate` already collects for `permissions.gen.ts`:
  each contract file's, plus roux's own modules' (which the generator knows). `roux check` reads the
  same contract files; no build, no database.
- **Go:** the server reads `app.json` at startup (embedded in the binary by the template's `main`)
  and builds an in-memory map, role id → flattened permissions. `superadmin` maps to every declared
  permission (contracts' permissions and roux's own modules').
- **Database:** `roux_role` and `roux_role_permission` are dropped. `roux_identity_role` becomes
  `(identity_id, role text)`. Every query that joined the dropped tables resolves through the map
  instead: a person's permissions (role from the database, permissions from the map); who holds a
  permission, e.g. Plumbing's plumbers (the map gives the role ids that grant it, then
  `where role = any($1)`); `mayGive`; the startup check that every route's permission is held
  (`app.checkRoutes`); the test helpers (`rouxtest`, `authntest`).
- **The session is unchanged:** the signed-in person's permissions still come from the session
  (`/api/roux/auth/me`), now computed from the map. Components check permissions as they do today.
- **Tests:** `rouxtest` loads the app's own `app.json`, so a test signs in as a real role by id.
  roux's own tests, which have no app, give an inline set of roles. The SQL the helpers write today
  goes away.
- **Front end:** `roux generate` writes `frontend/src/app.gen.ts`: the sidebar with real icon imports
  (`LuWrench`), typed against the route tree and `PERMISSIONS`, and the roles (id, name, flattened
  permissions, start) in order. roux-web's shell reads it; `defineNav` and `nav.ts` go away. The invite
  and change-role pickers offer the roles whose permissions the signed-in person holds (the `mayGive`
  rule, which the server still enforces); user pages show a role's `name`; after sign-in the app opens
  the person's role's `start`.
- **Gone:** role SQL in migrations (roux's `001_rbac.sql` keeps no role data; the apps'
  `001_roles.sql` and every feature's `... where r.name = 'OWNER'` grant), `INVITABLE_ROLES`,
  `authz.Invitable`, `GET /api/roux/roles/invitable`, `OWNER_EMAIL`/`OWNER_NAME` (now
  `SUPERADMIN_EMAIL`/`SUPERADMIN_NAME`), `nav.ts`, `defineNav`.

## Refusals (loud)

At `roux check`, at `roux generate`, and at server startup (Go), each naming the fix:

- unknown key; `superadmin` missing, or given `grants`/`includes`; a duplicate or non-lowercase id;
- a grant naming an undeclared permission (naming the declared ones); an `includes` naming an
  unknown role, `superadmin`, or making a cycle (naming it); a role with neither grants nor includes;
- a role's `start` that is not a nav entry the role may see;
- a nav `to` that is not a route: roux reads the full paths in `frontend/src/routeTree.gen.ts`
  (TanStack's `FileRoutesByFullPath`, which the build keeps current), and a `to` must be one of them
  with no path parameter; a nav `permission` that is not declared; a duplicate `label` or `to`;
  an `icon` that is not Lucide's (the TypeScript build of `app.gen.ts` catches what `roux check`
  cannot know);
- startup only: a person holding a role `app.json` no longer declares; roux refuses to start and names
  them, rather than leaving them with no access;
- giving a person an undeclared role (invite, change role): refused, naming the roles there are.

## roux check --json

A new command, `roux check`, deterministic, reading the app's files only. It runs every refusal above
and reports facts Fabio reads instead of copying:

- each role: id, name, start, flattened permissions;
- each permission: which roles hold it (`invoices.void`: superadmin only), as information, not
  failure;
- every page, from the TanStack route tree: path, record page or not (a path parameter), in the
  sidebar or not, its permission;
- the sidebar, in order.

Output: human text by default; `--json` gives `"version": 1`, findings (code, path in the file, message with the fix)
and the facts above. Exit 1 on any refusal. Surfaces against the catalog and contracts (the rest of
Fabio's ask 2) join this command in a later design; this one sets its shape.

## Approaches considered

1. **Sync roles into the database at startup** (diff the role tables to `app.json` in one
   transaction under an advisory lock). Rejected for 3: it keeps tables whose only content is a copy
   of the file.
2. **Generated migrations** for each change to `app.json`. Rejected: a second source that can drift
   when someone forgets to generate, a deploy rollback leaves grants ahead of the code, and removals
   need generated deletes.
3. **Roles in memory, only holdings in the database.** Chosen by James: no copy, no sync, no lock;
   each instance answers from the file its code shipped with.

For the sidebar: `app.json` with a generated, typed `app.gen.ts` (chosen) over keeping `nav.ts`
beside it (two places), and over reading `app.json` in the browser (loses TypeScript's route
checks). For pages: the sidebar only in `app.json`, every page reported by `roux check` from the
route tree (chosen) over declaring every page (written twice) or building routes from data (see
non-goals).

## Decided along the way

- James: `app.json` is the app's brain; the sidebar and roles go in it; one way, deterministic,
  checked like `nav.ts` but more; no roles endpoint; role ids with display names; a constant id for
  the role that holds every permission; role hierarchy through `includes`; nothing existing to
  migrate.
- My calls (James may overrule): the OWNER role becomes `superadmin` everywhere, code and data
  (nothing is live), with "Owner" as the apps' display name; `superadmin` as the id and `SUPERADMIN_EMAIL` as the variable;
  `app.json` at the app's root; Lucide's own icon names; a role must have grants or includes;
  `includes` may name several roles; nav entries name permissions, not roles; the app's `name` key
  (shown in the shell, replacing wherever the template sets it today).

## Left to the builder

How `app.gen.ts` is shaped and how roux-web's shell takes it; how the Go side finds the embedded file
(a `roux` option or the template's `main`); the `--json` schema's field names; the order of the
rewrite across roux, the template, Plumbing and Roux The Day; the docs and skill changes (guides and
skill together, as always), and an upgrading section.

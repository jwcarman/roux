# Roles and permissions

A roux app checks **permissions**, never roles: a `permission` on a query or command in the
feature's contract file, a `permission` on a sidebar entry. A **role** is a named set of permissions
that people hold. Permissions are declared in the contract files (and generated as Go constants);
roles, what each grants and where each opens are declared in **`app.json`**, at the app's root beside
`go.mod`. The database holds only who holds which role.

## app.json

```json
{
  "name": "Northside Plumbing",
  "roles": [
    { "id": "superadmin", "name": "Owner", "start": "/dashboard" },
    { "id": "manager", "name": "Office manager", "includes": ["plumber"],
      "grants": ["customers.read", "estimates.read"], "start": "/dashboard" },
    { "id": "plumber", "name": "Plumber", "includes": ["user"], "grants": ["jobs.work"], "start": "/today" },
    { "id": "user", "name": "Team member", "grants": ["users.read"], "start": "/users" }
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

- **`name`** is the app's name, what people see (`APP_NAME` overrides it for one deployment).
- **A role's `id`** is lowercase (`office-manager`), unique, and what code, the database and logs
  use. **Its `name`** is what people read; every message names a role by it ("The last Owner can't be
  removed"). A name changes freely; an id does not (below).
- **`grants`** are declared permissions. **`includes`** are other roles' ids: a role holds its grants
  plus everything the roles it includes hold, transitively. Every role but `superadmin` has one or
  both.
- **`start`** is where a holder opens after signing in: a sidebar entry the role may see.
- **The order of `roles`** is the order the invite and change-role pickers offer them.
- **`nav`** is the sidebar ([The app shell](shell.md)).

Unknown keys are refused. Every rule below is checked by `go tool roux check`, by
`go tool roux generate`, and again when the server starts.

## superadmin

`superadmin` (`authz.SuperAdmin`, `SUPERADMIN` in `app.gen.ts`) is roux's. It must be declared, since
it needs a `name` and a `start`; it may not have `grants` or `includes`, and no role may include it.
It holds **every permission the app declares**: every other role's, and those no role grants
(`theme.manage`, `users.superadmins`, an app's `invoices.void`). That is how a permission becomes
owner-only: grant it to no role.

- **The first superadmin** comes from `SUPERADMIN_EMAIL` and `SUPERADMIN_NAME` (both or neither).
  While nobody active holds `superadmin`, the users module makes this person one at startup. Once one
  is active, the settings change nothing.
- **It is never given by an invitation.** A superadmin makes another from that person's page
  ([Users](users.md)), with a recent sign-in.
- **The last active superadmin stays.** See [Keep a superadmin](#keep-a-superadmin).

## The app's permissions

A feature's permissions are declared in its contract file, `make generate` writes the Go constants
and the feature's `Permissions`:

```json
"permissions": { "labels.read": "See labels", "labels.manage": "Add and change labels" }
```

A permission is lowercase words joined by dots: the feature, then what it allows (`labels.read`,
`items.delete.any`). Reading and changing are usually two.

**Granting it** is a line in `app.json`, never SQL: add it to the `grants` of the roles that should
hold it, or to none for owner-only. roux's own permissions (`users.read`, `users.invite`,
`users.manage`, `users.superadmins`, `theme.manage`; `app.RouxPermissions()`) are granted the same
way: the template's `user` role grants `users.read`.

`go tool roux generate` writes, from `app.json` and the contracts:

- `app.gen.go` at the module root (package `appjson`): `appjson.AppJSON`, the file built into the
  binary and every declared permission, which `cmd/server/main.go` passes as `app.Config.AppJSON`.
- `frontend/src/app.gen.ts`: `APP` (the name, the roles with their permissions flattened, the
  sidebar) and `SUPERADMIN`.
- `frontend/src/permissions.gen.ts`: a constant per permission (`labels.read` is `LABELS_READ`) and
  `PERMISSIONS`.

Commit them; never edit them. `rouxtest.Generated`, in `cmd/server`'s contract test, fails when one is
stale.

### Parts of a response only some callers see

`k.Handle` guards a whole endpoint. When the endpoint is open to more people than one of its parts
(a list's column, a delete button's `canDelete`), check the caller inside:

```go
caller := authn.PrincipalFrom(r.Context())
if !caller.Has(ItemsDeleteAny) && caller.IdentityID != author {
	return problem.Forbidden()
}
```

`Principal.Has(permission)` answers from the permissions the caller held when the request began;
`Principal.IdentityID` is who they are. `Principal.Roles` names the caller's role; telemetry reports
it as `roux.role`. Decide by permissions, never by role: a role's grants change. See
[Tables and paging](tables-and-paging.md#a-column-only-some-people-see).

### Who holds a permission

When the question is "who may do this work" (the plumbers a job may go to), ask by permission:
`users.ActiveMembersWith(ctx, db, k.Roles, permission)` lists them, and
`users.MustBeActiveWith(ctx, db, k.Roles, field, permission, ids)` refuses an id that is not one of
them. `k.Roles` (`authz.Roles`) is `app.json`'s roles: `Holding(permission)` gives the ids of the
roles that hold it, `Find(id)`, `Name(id)`, `Permissions(id)` and `All()` the rest.

## Changing roles

- **Adding a role** is an entry in `roles`. Put it where the pickers should offer it.
- **Renaming a role** is changing its `name`.
- **Changing what a role may do** is changing its `grants` or `includes`; it applies at the next start.
- **Removing a role, or changing its id, while people hold it** is refused at startup, naming them:
  roux will not leave someone with no access. Do it in two deploys: move those people to another role
  on the users page while the old one is still declared, then remove it.

## Checking app.json

`go tool roux check` reads `app.json`, the contracts and `frontend/src/routeTree.gen.ts` (no build,
no database), reports every mistake with its fix, and exits `1` when there is one. It checks every
surface too ([Surfaces](surfaces.md#checking-every-surface-go-tool-roux-check)):

```
app.json is right. Roles:
  superadmin (Owner) starts on /, holds theme.manage, users.invite, users.manage, users.read, users.superadmins
  user (Team member) starts on /, holds users.read
Only superadmin holds: theme.manage, users.invite, users.manage, users.superadmins
```

It refuses: an unknown key; a `name` that is not 1 to 60 characters; a missing or misused `superadmin`; `users.superadmins` in any role's `grants` (whoever holds it can make themselves a superadmin); a duplicate or badly formed id; a
grant naming a permission nobody declares; an `includes` naming an unknown role or making a cycle; a
role granting nothing; a `start` the role cannot see; a sidebar `to` that is not a route (or is a
record page), a duplicate label or `to`, an icon that is not Lucide's, a `permission` nobody
declares. `go tool roux check --json` prints the same as data (`"version": 2`): the findings, each
role and its permissions, each permission and who holds it, every page and the sidebar. Each
finding has its `file`, a `code` that names the kind of mistake and never changes for it
(`navUnknownRoute`), and its `message`; an `app.json` finding says where in the file as `field`
(`nav[1].to`), a surface's as `component`, `prop` and the bound data `path`.

Contracts that don't load (or, in an app with a front end, two features with a type of one name) are
findings too, `contractInvalid`, each in its contract file, with the message `go tool roux generate`
prints: nothing else is checked until they are fixed.

A route mounted with `k.Handle` that needs a permission nobody holds stops startup, naming the route
and the permission: a misspelling there would otherwise answer `403` to everyone.

## Keep a superadmin

roux refuses a change that would leave no active superadmin: deactivating the last one, or changing
their role. roux's own endpoints apply it; a refused change is a `409` with code `last-admin` and the
detail "The last Owner can't be removed" (the role's name, `authz.LastSuperAdminProblem(name)`).

The app's own code must apply it too, whenever it deactivates someone or gives someone a role.
Inside the transaction, after the change, call `authz.EnsureSuperAdmin(ctx, tx)`; it returns
`authz.ErrLastSuperAdmin` when nobody active is left holding `superadmin`, and the transaction must
then roll back:

```go
err := pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
	if err := authz.Give(ctx, tx, identityID, "plumber"); err != nil {
		return err
	}
	if err := authz.EnsureSuperAdmin(ctx, tx); errors.Is(err, authz.ErrLastSuperAdmin) {
		return authz.LastSuperAdminProblem(k.Roles.Name(authz.SuperAdmin))
	} else if err != nil {
		return err
	}
	return nil
})
```

Two such changes at once could both pass; take a lock that serializes them first (roux's own use a
transaction-scoped advisory lock). Prefer roux's endpoints for these changes where you can.

## The pieces

- `app.json`; `go tool roux check [--json]`; `go tool roux generate`.
- `app.AppJSON` (`File`, `Permissions`), `app.Config.AppJSON`, `app.RouxPermissions()`, `Kit.Roles`.
- `authz.SuperAdmin`; `authz.Role` (`ID`, `Name`, `Permissions`, `Start`); `authz.Roles`
  (`NewRoles`, `All`, `Find`, `Holding`, `Name`, `Permissions`).
- `authz.RoleOf(ctx, db, identityID)`, `authz.Give(ctx, db, identityID, role)`,
  `authz.EnsureSuperAdmin`, `authz.ErrLastSuperAdmin`, `authz.LastSuperAdminProblem(name)`,
  `authz.HoldersOfUndeclared`, `authz.Holder`.
- `authn.Principal`: `Has(permission)`, `IdentityID`, `Permissions`, `Roles`.
- `users.ActiveMembersWith`, `users.MustBeActiveWith`.
- `rouxtest.Generated`, for the generated files' test.
- The table: `roux_identity_role` (`identity_id`, `role`).

## Don't

- Don't check a role's id in code (`if role == "plumber"`): check a permission.
- Don't grant a permission in SQL, or write to `roux_identity_role` except through `authz.Give`.
- Don't remove a role people hold in one deploy: move them first.
- Don't edit `app.gen.go`, `app.gen.ts` or `permissions.gen.ts`, or keep a second list of roles or
  permissions in the front end: read `APP`.
- Don't deactivate someone or change a role without `authz.EnsureSuperAdmin` in the same transaction.

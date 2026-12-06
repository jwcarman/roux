# Permissions in code

Code checks permissions; `app.json` says which roles hold them (`app-json.md`). Adding a feature's
permission is `feature.md` steps 2 and 6; this reference covers checking them in code, who holds
one, and keeping a superadmin.

## Contents

- Rules — permissions, never roles
- Names — the caller, roles, the browser
- Example: keep the last superadmin — refusing to remove the last one
- Check — how to know it is done
- Pitfalls — what goes wrong, and the fix

## Rules

- Check a permission, never a role (a query's or command's `permission` in the contract, a sidebar
  entry's `permission`, `requirePermission` on a route). No `if role == "plumber"`: a role's grants
  change in `app.json`.
- A feature's permissions are declared in its contract file, under `permissions`
  (`"labels.read": "See the team's labels"`); `make generate` writes the Go constants and
  `frontend/src/permissions.gen.ts`. Never write a permission constant by hand, edit a generated
  file, or keep a second list of permissions or roles in the front end.
- "Who may do this work" is a permission too: list them with `users.ActiveMembersWith` and refuse
  others with `users.MustBeActiveWith`, passing `k.Roles`.
- Deactivating someone or giving someone a role in the app's own code calls
  `authz.EnsureSuperAdmin` in the same transaction.

## Names

- `authn.PrincipalFrom(r.Context())` is the caller: `Has(permission)`, `IdentityID`, `Permissions`,
  `Roles` (their role's id, for telemetry; check permissions, never roles). For part of a response
  only some callers see: `lists.md`.
- A feature's permissions: generated into `contract.gen.go`, constants (`LabelsRead =
  "labels.read"`) and `var Permissions = []string{...}`. roux's own: `app.RouxPermissions()`
  (`theme.manage`, `users.read`, `users.invite`, `users.manage`, `users.superadmins`).
- `frontend/src/permissions.gen.ts`: a constant per permission (`labels.read` is `LABELS_READ`) and
  `PERMISSIONS`.
- `k.Roles` (`authz.Roles`): `Holding(permission)` (the ids of the roles holding it), `Find(id)`,
  `Name(id)`, `Permissions(id)`, `All()`; `authz.NewRoles(roles)` builds one from `authz.Role`s
  (`ID`, `Name`, `Permissions`, `Start`), as startup does. `authz.SuperAdmin` is `"superadmin"`.
- `users.ActiveMembersWith(ctx, db, k.Roles, permission)` (`[]users.Member`);
  `users.MustBeActiveWith(ctx, db, k.Roles, field, permission, ids)` (a `400` on `field`,
  `users.MustBeActiveMembersWith`).
- `authz.RoleOf(ctx, db, identityID)` (the id, held), `authz.Give(ctx, db, identityID, role)`,
  `authz.EnsureSuperAdmin`, `authz.ErrLastSuperAdmin`, `authz.LastSuperAdminProblem(name)` (409,
  code `last-admin`, "The last Owner can't be removed"). `authz.HoldersOfUndeclared` and
  `authz.Holder` are what startup's check of held roles uses. The table: `roux_identity_role`
  (`identity_id`, `role`).

## Example: keep the last superadmin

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

Prefer roux's own endpoints (`users.md`) for these changes: they apply this already.

## Check

`make generate` after a permission change, then `go tool roux check` (who holds what) and the tests.
The app refuses to start when a `k.Handle` route needs a permission nobody holds (a typo in the
route), naming it.

## Pitfalls

- A permission granted in SQL: there is no grant table; grant it in `app.json`.
- `users.ActiveMembersWith` or `MustBeActiveWith` with an empty `authz.Roles` (a service built
  without `Roles: k.Roles`): nobody holds anything, and every id is refused.
- roux has no "user joined" hook: make a user's own row when it is first needed (`users.md`).

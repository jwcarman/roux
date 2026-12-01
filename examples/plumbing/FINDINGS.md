# Northside Plumbing: findings

Northside Plumbing is roux's second example: a small services business run by its owner, built in
rounds (`docs/superpowers/specs/2026-12-01-plumbing-example-design.md`). Each entry below is
something that was hard, missing or clunky while building it, what roux could do about it, and
where in the app it shows. What any services business would need is extracted into roux; calls
made overnight without James are marked *call*, for his review.

## Setting up

- **create-roux-app inside roux's repository, then repointed by hand.** The starter made the app
  (`node web/create-roux-app/dist/bin.js plumbing --name "Northside Plumbing"`, from a template
  bundled out of the repository: no release needed), and then, by hand: delete the nested `.git`
  it made; add `replace github.com/jwcarman/roux => ../..` to `go.mod`; point
  `@jwcarman/roux-web` at `file:../../../web/roux-web`; swap the copied skill in `.claude/skills`
  for roux's plugin in `.claude/settings.json`. Roux The Day's first finding said the same.
  *roux could:* a repository script (`scripts/new-example.sh <name>`) doing all four, so a third
  example costs one command.
- **Two examples share the template's database name.** Both say `postgres://app:app@…/app`, so
  with Roux The Day's Postgres up, plumbing's `make dev` would have migrated into Roux The Day's
  database. *call:* plumbing uses `plumbing` and `plumbing_e2e`; the ports stay the template's,
  so the two don't run at once. *roux could:* the starter names the database after the app.

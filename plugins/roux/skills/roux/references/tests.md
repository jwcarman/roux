# Go tests beyond the recipe

The feature's Go test is `feature.md` step 5. This reference covers the kit: the database, people and
browsers, and time. The browser's tests are `screen-tests.md`.

## Rules

- Nothing is mocked: Go tests run the feature's real handlers on PostgreSQL over HTTP. Never mock
  roux or the service.
- Sign in only through `a.SignedIn(id)`: it signs in as the browser does and carries the CSRF token.
- A test that fails is a finding to fix, not to delete.

## Names: Go (`github.com/jwcarman/roux/rouxtest`, `.../authn/authntest`)

- `rouxtest.New(t, cqrs.Module{}, feature.Module{})` → `*rouxtest.App`: a database of the test's
  own with roux's tables and the modules' migrations, copied from a template migrated once
  (milliseconds); its roles are `app.json`'s (read from the module root). The server is
  `TEST_DATABASE_URL`, or one PostgreSQL container the run's packages share (Docker). A failed test
  keeps its database; its address is in the log. Then register the routes on `a.Kit()`, `a.Serve()`.
  `a.Migrate(...)` is only for migrations known once the kit exists. `a.Role(id, permissions...)` is
  for roux's own tests, which have no `app.json`: in an app it fails the test.
- `a.Person(name, role)` → the member's id, holding the role by its `app.json` id
  (`authz.SuperAdmin`, `"user"`); `a.Deactivate(id)`; `a.SignedIn(id)` →
  `*authntest.Browser`; `a.Browser()` signed out. Without `rouxtest` (roux's own tests):
  `authntest.Env`'s `Declare(roles ...authz.Role)` makes roles known, `Identity(permissions...)`
  signs in someone holding exactly those.
- `a.Clock` starts at 2026-11-24 12:00 UTC: pass `a.Clock.Now` as the module's clock;
  `a.At(moment)` moves it; `a.Clock.Advance(d)`.
- `a.Pool` is the schema's pool, for setup and for reading what a request stored. `rouxtest.App`
  embeds `authntest.Env` (its `Pool`, `Clock`, `Server`, `SignedIn`, `Browser`).
- `Browser`: `Get(path)`, `Post(path, body)`, `Put(path, body)`, `Delete(path)`,
  `Do(method, path, body, csrf)` (`csrf` false proves a write without the token is a `403`).
  Each returns a `Reply`: `Want(t, status, what)` (fails with the body), `JSON(t)` (a map),
  `Decode(t, &v)`.
- The app's own: `cmd/server/contract_test.go` (`rouxtest.Generated(t, "../..")`: fails naming each stale
  generated file and `make generate`, `cqrs.md`).

## Example: time

A feature's Go test mounts its endpoints (`cqrs.Mount`) and calls them as the browser does:
`/api/commands/<name>` (`POST`, answering `{ result, events }`) and `/api/queries/<name>`.

```go
func TestTodayIsTheOrganizationsDay(t *testing.T) {
	a := rouxtest.New(t, cqrs.Module{}, items.Module{})
	svc := items.Service{Clock: a.Clock.Now, Zone: func() string { return "America/New_York" }}
	cqrs.Mount(a.Kit(), items.Endpoints(svc)...)
	a.Serve()
	olive := a.SignedIn(a.Person("Olive", authz.SuperAdmin))
	olive.Post("/api/commands/addItem", map[string]any{"title": "Order the venue", "day": "2026-11-24"}).
		Want(t, 200, "add")

	// The clock starts at 2026-11-24 12:00 UTC: the 24th in New York.
	var got struct{ Data []items.ItemRow }
	olive.Get("/api/queries/items?when=today").Want(t, 200, "today").Decode(t, &got)
	if len(got.Data) != 1 {
		t.Fatalf("on the day: %v", got.Data)
	}
	a.At(time.Date(2026, 11, 25, 15, 0, 0, 0, time.UTC))
	olive = a.SignedIn(a.Person("Olive", authz.SuperAdmin)) // a day outlasts the session's idle timeout
	olive.Get("/api/queries/items?when=today").Want(t, 200, "tomorrow").Decode(t, &got)
	if len(got.Data) != 0 {
		t.Fatalf("the day after: %v", got.Data)
	}
}
```

## Check

`go test ./...` with `TEST_DATABASE_URL` or Docker. Without either the check script skips them and
says so: read each test against `feature.md` step 5.

## Pitfalls

- A `user` browser that gets `403` where it should get `200`: `app.json` does not grant that role the
  permission (`go tool roux check` lists what each role holds).
- `a.Person` with a role `app.json` does not declare: the test fails naming the roles there are.
- A module built with `time.Now` instead of `a.Clock.Now`: `a.At` changes nothing.
- Go tests only of the happy path: also test `404` for an unknown id and a non-UUID path id on each
  `GET`/`PUT`/`DELETE`, and that a deleted row is gone. The 100% gate covers TypeScript, not Go.

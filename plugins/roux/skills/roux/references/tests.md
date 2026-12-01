# Tests beyond the recipe

The feature's Go test and its form and route tests are `feature.md` steps 7 and 13. This card covers
the kits: the database, people and browsers, time, route tests, paged answers and Playwright.

## Rules

- Nothing is mocked: Go tests run the feature's real handlers on PostgreSQL over HTTP; Vitest
  answers requests with MSW. Never mock roux, the service, the API module or the query client.
- Sign in only through `a.SignedIn(id)`: it signs in as the browser does and carries the CSRF token.
- Never `new QueryClient()` in a test: `testQueryClient()` or `renderWithProviders`, or
  `meta.refreshes` never runs and forms never close.
- Build browser-side problems with the kit (`invalidFields`, `badRequest`, `notFound`,
  `stale`, `serverError`), in the server's words.
- A test that fails is a finding to fix, not to delete.

## Names: Go (`github.com/jwcarman/roux/rouxtest`, `.../authn/authntest`)

- `rouxtest.New(t, schema, migrations...)` → `*rouxtest.App`: a fresh schema with roux's tables;
  the database is `TEST_DATABASE_URL`, or a PostgreSQL container per package (Docker). Then
  `a.Role(name, permissions...)` (the app's roles; `OWNER` exists and holds everything),
  `a.Migrate(feature.Module{}.Migrations()...)`, register the routes on `a.Kit()`, `a.Serve()`.
- `a.Person(name, role)` → the member's id; `a.Deactivate(id)`; `a.SignedIn(id)` →
  `*authntest.Browser`; `a.Browser()` signed out.
- `a.Clock` starts at 2026-11-24 12:00 UTC: pass `a.Clock.Now` as the module's clock;
  `a.At(moment)` moves it; `a.Clock.Advance(d)`.
- `a.Pool` is the schema's pool, for setup and for reading what a request stored. `rouxtest.App`
  embeds `authntest.Env` (its `Pool`, `Clock`, `Server`, `SignedIn`, `Browser`).
- `Browser`: `Get(path)`, `Post(path, body)`, `Put(path, body)`, `Delete(path)`,
  `Do(method, path, body, csrf)` (`csrf` false proves a write without the token is a `403`).
  Each returns a `Reply`: `Want(t, status, what)` (fails with the body), `JSON(t)` (a map),
  `Decode(t, &v)`.
- The app's own: `cmd/server/permissions_test.go` (`rouxtest.CheckGrants`, `permissions.md`) and
  `cmd/server/contract_test.go` (`rouxtest.Generated(t, "../..")`: fails naming each stale
  generated file and `make generate`, `cqrs.md`).

## Example: time

A feature's Go test mounts its endpoints (`cqrs.Mount`) and calls them as the browser does:
`/api/commands/<name>` (`POST`, answering `{ result, events }`) and `/api/queries/<name>`.

```go
func TestTodayIsTheOrganizationsDay(t *testing.T) {
	a := rouxtest.New(t, "items")
	a.Role("USER")
	a.Migrate(cqrs.Module{}.Migrations()...)
	a.Migrate(items.Module{}.Migrations()...)
	svc := items.Service{Clock: a.Clock.Now, Zone: func() string { return "America/New_York" }}
	cqrs.Mount(a.Kit(), items.Endpoints(svc)...)
	a.Serve()
	olive := a.SignedIn(a.Person("Olive", "OWNER"))
	olive.Post("/api/commands/addItem", map[string]any{"title": "Order the venue", "day": "2026-11-24"}).
		Want(t, 200, "add")

	// The clock starts at 2026-11-24 12:00 UTC: the 24th in New York.
	var got struct{ Data []items.ItemRow }
	olive.Get("/api/queries/items?when=today").Want(t, 200, "today").Decode(t, &got)
	if len(got.Data) != 1 {
		t.Fatalf("on the day: %v", got.Data)
	}
	a.At(time.Date(2026, 11, 25, 15, 0, 0, 0, time.UTC))
	olive = a.SignedIn(a.Person("Olive", "OWNER")) // a day outlasts the session's idle timeout
	olive.Get("/api/queries/items?when=today").Want(t, 200, "tomorrow").Decode(t, &got)
	if len(got.Data) != 0 {
		t.Fatalf("the day after: %v", got.Data)
	}
}
```

## Names: Vitest (`@jwcarman/roux-web/testing`)

- Setup: `src/testing/setup.ts` is `import "@jwcarman/roux-web/testing/setup";` (jest-dom, the fake
  network, a fixed organization and day, the after-each checks).
- `server` (MSW, strict: an unanswered request fails the test), `listen()`, `settle(timeout)`,
  `checkAllAnswered()` (the setup runs these).
- `renderWithProviders(ui, client?)`, `renderHookWithProviders(hook, client?, props?)`,
  `testQueryClient()`.
- Problems: `invalidFields({ name: "..." })` 400, `badRequest("...")` 400, `notFound("...")`
  404, `stale()` 409, `serverError(errorId?)` 500.
- `pageOf(rows, params)`: a page as a list endpoint answers.
- `TEST_USER`: who `signedInAs` signs in as (`id`, `displayName`, `email`).
- `signedInAs(permissions)`: the handlers for `/api/roux/auth/me` and `/api/roux/users/me`, signed in (`null`: signed out)
  with those permissions.
- Styles: `rulesFor(element)`, `paletteOf(element)`. Dates:
  `setOrganization(testOrganization({ today: "2026-11-17" }))` (`dates.md`).

## Example: a route test

`src/testing/route.tsx`'s `renderRoute(path, { permissions })` (the app's own helper) opens a path in
the whole app, signed in through `signedInAs`. The test file sits beside the route with a leading
`-` so the router ignores it. Answer each query the surface asks (`/api/queries/<name>`, rows typed
by `contract.gen.ts`), record what it asks, and assert on that:

```tsx
// @vitest-environment jsdom
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, expect, it } from "vitest";
import { pageOf, server } from "@jwcarman/roux-web/testing";
import type { ItemRow } from "../../contract.gen";
import { ITEMS_READ } from "../../permissions.gen";
import { renderRoute } from "../../testing/route";

const ITEMS: ItemRow[] = [
  { id: "i1", title: "Order the venue", day: "2026-11-24", at: "10:30", assigneeNames: [], status: "Open", version: 0 },
  { id: "i2", title: "Send the invitations", day: "2026-11-25", at: null, assigneeNames: [], status: "Done", version: 0 },
];

let asked: URLSearchParams[];
beforeEach(() => {
  asked = [];
  server.use(
    http.get("/api/queries/items", ({ request }) => {
      asked.push(new URL(request.url).searchParams);
      return HttpResponse.json(pageOf(ITEMS, { pageIndex: 0, pageSize: 25 }));
    }),
    http.get("/api/queries/itemCounts", () => HttpResponse.json({ open: 1, overdue: 0, today: 1 })),
  );
});

it("asks for the done items, from the first page, when Done is chosen", async () => {
  renderRoute("/items", { permissions: [ITEMS_READ] });
  const table = await screen.findByRole("table", {}, { timeout: 5000 });
  expect(within(table).getByRole("link", { name: "Order the venue" })).toHaveAttribute("href", "/items/i1");

  await userEvent.click(within(screen.getByRole("group", { name: "Status" })).getByRole("button", { name: "Done" }));

  await waitFor(() => expect(Object.fromEntries(asked[asked.length - 1])).toMatchObject({ status: "done", pageIndex: "0" }));
});
```

## Playwright

`e2e/` holds the template's Playwright suite; it signs in by the email link read from the inbox's
API (`/api/roux/inbox/messages?to=`; the server runs with `MAIL_PROVIDER=inbox SMS_PROVIDER=inbox`).
`bounce(request, address)` in `e2e/tests/helpers.ts` bounces the latest email to an address.
`make e2e` runs it against a fresh copy of the app on port 8099 (`make e2e ARGS="tests/x.spec.ts"`
for one file). The skill's check script does not run it.

- It starts nothing: `make services` first (Postgres in Docker), or give `DATABASE_URL` (a database
  on the server; `app_e2e` is made beside it) as a variable, service binding or `.env` line
  (app-setup.md). `cmd/e2eservices` finds it for run.sh.
- `make verify`, fastest first: static checks (Go's and the front end's, `npm run typecheck`
  included), the tests (Go, Vitest), `make build`, then the suite. With `DATABASE_URL` and `TEST_DATABASE_URL` set it needs no Docker.

## Check

- Go: `go test ./...` with `TEST_DATABASE_URL` or Docker. Without either the check script skips
  them and says so: read each test against `feature.md` step 7.
- Frontend: `cd frontend && npm run coverage`; coverage must be 100%.

## Pitfalls

- `a.Migrate(...)` before `a.Role("USER")`: the feature's grants to `USER` find no role, and the
  `USER` browser gets `403` where it should get `200`.
- A module built with `time.Now` instead of `a.Clock.Now`: `a.At` changes nothing.
- A page that starts calling a new endpoint breaks every test rendering it until they answer it.
- Forgetting `document.cookie = "XSRF-TOKEN=token"` before a write in Vitest: the client asks
  `/api/roux/auth/me` first, and that request needs a handler too.
- Toasts left from one test show in the next: `act(() => toaster.remove())` after each.
- A component test without `// @vitest-environment jsdom` runs in Node and fails on the DOM.
- A closed Chakra dialog stays in the page in jsdom (no exit animation), `data-state="closed"`:
  `await waitFor(() => expect(screen.getByRole("dialog", { hidden: true })).toHaveAttribute("data-state", "closed"))`,
  never `not.toBeInTheDocument()`.
- A Chakra checkbox's state is its root's: `box.closest("label")` has `data-state="checked"` or
  `"unchecked"`; the hidden input stays as clicked. A refused `useOptimisticToggle` is put back after
  the failure toast: find the toast, then `waitFor` the root's `data-state`.
- `validateSearch` returns every key (`undefined` when bad): a key left out lets the raw URL value
  through. Test a typed bad URL.
- Go tests only of the happy path: also test `404` for an unknown id and a non-UUID path id on each
  `GET`/`PUT`/`DELETE`, and that a deleted row is gone. The 100% gate covers TypeScript, not Go.

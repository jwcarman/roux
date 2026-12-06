# Screen tests: Vitest and Playwright

`roux new surface` writes each page's route test (`surfaces.md`, "Steps"). This reference
covers the kit for extending it: MSW answers, problems, the session, route tests, and the
Playwright suite. The Go tests are `tests.md`.

## Contents

- Rules — MSW, never mocks
- Names (`@jwcarman/roux-web/testing`) — setup, answers, problems
- Example: a route test — `renderRoute` and an event
- Playwright — the end-to-end suite
- Check — how to know it is done
- Pitfalls — what goes wrong, and the fix

## Rules

- Nothing is mocked: Vitest answers requests with MSW. Never mock roux, the surface, the API module
  or the query client.
- Never `new QueryClient()` in a test: `testQueryClient()` or `renderWithProviders`, or
  `meta.refreshes` never runs and forms never close.
- Build browser-side problems with the kit (`invalidFields`, `badRequest`, `notFound`,
  `stale`, `serverError`), in the server's words.
- Coverage is 100%: a hand edit to a page that adds an event adds its test.
- A test that fails is a finding to fix, not to delete.

## Names (`@jwcarman/roux-web/testing`)

- Setup: `src/testing/setup.ts` is `import "@jwcarman/roux-web/testing/setup";` (jest-dom, the fake
  network, a fixed organization and day, the after-each checks, a five-second `findBy...`/`waitFor`).
- `server` (MSW, strict: an unanswered request fails the test), `listen()`, `settle(timeout)`,
  `checkAllAnswered()` (the setup runs these).
- `renderWithProviders(ui, client?)`, `renderHookWithProviders(hook, client?, props?)`,
  `testQueryClient()`.
- Problems: `invalidFields({ name: "..." })` 400, `badRequest("...")` 400, `notFound("...")`
  404, `stale()` 409, `serverError(errorId?)` 500.
- `pageOf(rows, params)`: a page as a list endpoint answers.
- `TEST_USER`: who `signedInAs` signs in as (`id`, `displayName`, `email`).
- `signedInAs(permissions, role?)`: the handlers for `/api/roux/auth/me` and `/api/roux/users/me`, signed in (`null`: signed out)
  with those permissions and that role id (`me.role`; `null` when left out).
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
- Find a field by role and exact name: `getByRole("textbox", { name: "Name", exact: true })` (text,
  number, money, date and time fields are `textbox`; search `searchbox`; `Select` `combobox`). Never
  `getByLabel`: a required label holds its `*`, so an exact match finds nothing and a loose one
  matches "Display name" too.
- `make verify`, fastest first: static checks (Go's and the front end's, `npm run typecheck`
  included), the tests (Go, Vitest), `make build`, then the suite. With `DATABASE_URL` and `TEST_DATABASE_URL` set it needs no Docker.

## Check

`cd frontend && npm run coverage`; coverage must be 100%.

## Pitfalls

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
- A surface's `Select`/`MultiSelect` is a combobox, not a `<select>`: `selectOptions` fails. Click
  `getByRole("combobox", { name })`, then `findByRole("option", { name })` inside its dialog; the box
  then shows the label. A `MultiSelect` chip is removed by `Remove <label>` (`Remove Kay (inactive)`
  when inactive). In Playwright: `.getByRole("combobox", { name }).click()`, then the option.
- `validateSearch` returns every key (`undefined` when bad): a key left out lets the raw URL value
  through. Test a typed bad URL.

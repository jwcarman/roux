# Northside Plumbing: a services-business example

Status: approved to build from (2026-12-01; James pre-approved building overnight from this document, with every
call marked *call* here or logged in the example's FINDINGS.md for his review).

## Intent

A second example app beside Roux The Day: a small plumbing business run by its owner. Its job is to find the
primitives roux is missing for the apps small and medium businesses will run on it (roux's goal: SMB clients,
delighted, using their app daily), charts first. A team planner never meets estimates, money that adds up,
documents that can't change once sent, numbering, due dates, payments, or a customer acting through an emailed
link; a services business meets all of them.

The app is built in rounds, as Roux The Day was. Whatever is hard, missing or clunky goes in its `FINDINGS.md`,
and what any roux app would need is built into roux (a catalog primitive, a Go package, a generator rule), with
roux's tests, 100% mutation score, guides and skill: never worked around in the app.

## Goals

- Real business rules, exercised end to end: a price book, estimates with lines and tax, accept/decline, jobs
  scheduled and assigned, plumbers checking in and out, invoices that can't change once sent, numbered in
  sequence, due and overdue, payments and balances.
- Charts: the catalog gains chart primitives, proven on this app's dashboard.
- New ground for roux: pages that need no sign-in, a customer acting through a token, emailed links, a
  printable document, a second role with a phone-first page.
- Made the way a client app is made: from `create-roux-app`, with the roux skill, so friction is real.

## Non-goals

- Card processing or online payment (the owner records payments).
- A customer portal or customer accounts (the emailed links are the customer's whole view).
- Time and materials pricing, parts inventory, multiple tax rates, multiple currencies.
- Dispatch optimisation, maps, routing, GPS.

## Anti-goals

- A plumbing app that works by side doors: hand-written React screens where a surface should draw, rules in
  handlers the contract should state, SQL the paginator should own. Each such spot is a finding, fixed in roux.
- Primitives shaped to plumbing. Anything extracted must serve any services business (a chef, a cleaner).

## Who uses it

- **The owner** (`OWNER`), at a desk, laptop-first: everything.
- **Plumbers** (role `PLUMBER`), on their phones: today's jobs, "I'm here", "I'm done". Nothing about prices,
  invoices or other plumbers' jobs.
- **Customers**, no account: emailed links to an estimate or an invoice.

## The business

**Customers and properties.** A customer has a name, email and phone; one or more properties (service
addresses). *call:* a property is an address line, city, postal code and a note ("gate code 4411").

**Price book.** Services with a name, description, fixed price (money) and taxable flag. Retired, never deleted,
so old documents read right. *call:* plumber-flavoured seed items.

**Estimates.** For a customer and one of their properties. Lines are picked from the price book (name, price and
taxable copied in at that moment) or typed free-form; each has a quantity. Subtotal, tax (one rate,
`ORG_TAX_RATE`-style setting or a stored organization setting: *call* in round 1, logged), and total are computed
on the server. States: draft → sent → accepted | declined; sent expires 30 days after sending (*call*). Only a
draft's lines change. Accepting makes a job.

**Jobs.** From an accepted estimate (*call:* also a job with no estimate, for emergencies, later if it costs
little). Scheduled on a day and time with an expected duration, assigned to one plumber. States: scheduled →
on site → done (or cancelled).

**Check-in.** The plumber taps "I'm here" and later "I'm done", each recording now or an earlier time they pick.
Rules: neither in the future; done after here; no earlier than the start of the job's scheduled day in the
organization's zone; both the claimed time and the moment of tapping are kept, and the owner's view marks a
back-dated one ("arrived 8:40, entered 9:15"). After "done" only the owner can change either time. Hours on site
feed "estimated against actual".

**Invoices.** Made from a done job: the estimate's lines plus anything added (*call:* the owner adds lines while
it is a draft). Sent: immutable, numbered in sequence (`INV-0001`, no gaps among sent invoices: the number is
given at sending, not drafting), due 30 days after sending (*call*), overdue after. A mistake is voided (kept,
marked void, its number not reused) and reissued.

**Payments.** Recorded by the owner on a sent invoice: amount, date, method (cash, check, card). Partial allowed,
never more than the balance. Balance = total − payments. Paid when the balance is zero.

**Emailed links.** Send (estimate or invoice) emails the customer a link carrying a long random token, good for
that one document. The page needs no sign-in, shows the business's name and look, the lines, tax, total, and a
printable version. An estimate's page has Accept (asks the customer's name as a signature) and Decline (optional
reason); once chosen it shows the outcome. An invoice's page shows due date, payments, balance, overdue. Opening
a link is recorded ("viewed by customer"). Re-sending makes a new token and kills the old one; a link stops
working when its estimate expires or its invoice is voided.

**Charts (the dashboard).** Money by month (invoiced, paid), estimates won against lost, work booked ahead (jobs
per week), what's owed by age (current, 1–30, 31–60, 60+ days overdue), estimated against actual hours by
plumber. Which arrive in which round follows the data that exists.

## Charting library

*call* (James asked for open source, great-looking, React; settled overnight, his to overrule): **Chakra's own
`@chakra-ui/charts`, on Recharts** (both MIT). It is the same version line as roux-web's Chakra (3.38), draws with
the theme's tokens (the organization's palette, light and dark, its fonts) with no theming of its own, and is what
Chakra documents, so agents know it. Weighed and set aside: Nivo (handsome, but a theming system of its own to keep
in step), visx (low level: every chart hand-built), ECharts (canvas, large, not React-native), Tremor (Recharts too,
but Tailwind). The catalog's chart primitives wrap it; an app never imports it.

## Rounds

1. **Customers, price book, estimates** (owner screens; estimate lines and totals; send/accept/decline without
   email yet: the owner marks them) and seed data.
2. **The dashboard and charts**: chart primitives in the catalog, on estimate data (won/lost, value by month).
3. **Jobs and check-in**: schedule (Calendar), assignment, the plumber's phone page, back-dating rules.
4. **Invoices and payments**: numbering, immutability, void, balances, overdue; more charts (owed by age, money
   by month).
5. **Emailed links**: tokens, public pages, accept/decline by the customer, printable documents, viewed-at.

Each round ends green (roux `make check`, web gates with 100% coverage and mutation, the app's `make check`,
front-end gates and Playwright), with FINDINGS.md updated, screenshots kept for review, and a push to main.

## Approaches

- **A new example from create-roux-app, extracting into roux as it goes** (chosen): the real path a client app
  takes; friction is real; what is missing shows up in context.
- **Grow Roux The Day into a business app**: rejected; a team planner has no customers or money, and bending it
  would blur both examples.
- **Design the primitives first (charts, line items, public pages), then the app**: rejected; roux grows from use,
  and primitives designed in advance fit the imagined app, not the real one.

## Constraints

- roux's rules: one way; the wrong way fails loudly; exact names; errors say what to do; small surface; proven
  by CI; guides and skill change together; no suppressed warnings; no star imports; no license headers.
- The example lives at `examples/plumbing`, made by the starter (`create-roux-app`, built from the repository's
  template: no release needed), then linked to roux and roux-web in the repository as Roux The Day is (`replace` in
  go.mod, `file:` in package.json, roux's plugin in `.claude/settings.json` instead of a copy of the skill), and a CI
  job like Roux The Day's. *call:* the template's ports, so it and Roux The Day don't run at once (each has its own
  database volume); the repointing by hand is a finding.
- Migrations are edited in place while the example is young (as Roux The Day's are).
- Push to main after each green round; never a release.

## Left to the builder

The exact screens and their layout, the seed data, names inside the app, how each missing primitive is shaped
(by roux's rules and its neighbours), and anything this document marks *call*.

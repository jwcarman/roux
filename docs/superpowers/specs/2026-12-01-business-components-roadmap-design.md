# The business components' roadmap

Status: draft for review (2026-12-01)

## Why

The [catalog's roadmap](2026-11-30-catalog-roadmap-design.md) gives builders the UI parts a business screen is drawn
with. Businesses also need the same *features* over and over: customers, addresses, notes, attachments, a job's status,
quotes and invoices. Today every app would build each of these itself, from contract to Go to surface. A business
component is one of these features, built once in roux and turned on by an app.

roux already has a few without the name: users, the activity log, money, organization and Calendar. This roadmap makes
them a pattern and adds the rest, proven on a services business.

## What a business component is

One feature, full stack, turned on by an app in one place:

- a Go package and its tables (migrations);
- its queries and commands in the contract;
- its activity kinds and permissions;
- one or more catalog components, already bound to its own queries and commands. A builder places
  `{"component": "Notes", "record": {"@path": "/job/id"}}` and writes no binding for it;
- a test kit;
- a guide in `docs/guides/` and a section of the skill.

An app that hasn't turned a business component on has none of its tables, endpoints or catalog components.

## Progressive disclosure (a must)

Token spend matters, and the catalog grows from 14 components to about 80. Nothing about a component reaches an agent
until that agent needs it.

- **The drawing agent sees an index, always.** One line per component: name, kind and a one-line summary. It lists
  only what the app has turned on. A definition gains a summary beside `.describe()`; the translation gains a
  `promptIndex`.
- **It fetches a component's detail when it places one.** Schema, rules and an example, one component per call
  (`describe_component(name)`). `promptEntries`, the whole catalog at once, goes.
- **The skill works the same way.** `references/surfaces.md` keeps the rules and the index; details move to a
  reference file per kind (`catalog-inputs.md`, `catalog-business.md`, ...).
- **Budgets that fail the build.** A summary over ~25 tokens, a detail over ~400 or the full index over its cap fails
  CI, naming the component and the fix. `check-guides.mjs` requires every component in both the index and a detail
  file and holds each reference file to its budget.
- **Measured.** Each phase records what the drawing agent spends to a green screen: prompt tokens, describe calls and
  cost. If agents fetch most details on most screens, the summaries are rewritten.

## The proving ground: a services business

A second example app beside Roux The Day: a small field-service company (plumbing, HVAC, cleaning, ...). Roux The Day is
a to-do list and can't exercise customers or money documents; a services business needs nearly everything on this
roadmap, in a natural order. Its name is open.

| Page | Exercises |
|---|---|
| Customers: people and companies, each with service sites | Contacts, Address, contact picker, tags, notes |
| Jobs: list, board by status, a job's page | Status and workflow, assignment, attachments (photos), activity feed, row selection with an ActionBar |
| Schedule: technicians' days and weeks | Calendar, booking, time entries; a technician's own day on a phone |
| Quotes: line items, sent, accepted becomes a job | Products and price list, line-item editor, document numbering, sending by email |
| Invoices and payments: from a job, paid, overdue | Invoice, payment, reminders |
| Dashboard: revenue, overdue, jobs this week | Charts, saved views, export |

Roles: owner (administrator), office (dispatch, quotes, invoices) and technician (their jobs and schedule).

The rule Roux The Day follows holds here too: its pages are surfaces with no hand-written React. A page that can't be
drawn names the missing component, and that component is the next work.

## Order

0. **The pattern and progressive disclosure.** The spec of a business component, the index and detail split, app
   scoping and the budgets. Users and the activity log are retrofitted to the pattern to prove it.
1. **Catalog tier 1** as the catalog's roadmap plans it, contract-driven forms first. Everything below is drawn with it.
2. **What every app needs**, with the app's Customers and Jobs pages: notes and comments, attachments (FileUpload and
   storage), status and workflow (states and transitions in the contract), a record's activity feed, tags,
   assignment.
3. **People and places**, with Customers: Contacts (people and companies), Address, the contact picker (a Combobox
   that can add one).
4. **Money documents**, with Quotes and Invoices: products and a price list, the line-item editor (quantity × price,
   discount, tax, totals), quote, invoice, payment, numbering, a document's PDF and its email.
5. **Time and work**, with Schedule: booking, time entries, reminders (scheduled email).
6. **Insight**, with the Dashboard: charts (the catalog has none), saved views and filters, export, simple reports.

The catalog's tiers 2 and 3 are pulled forward by whichever phase first needs a component, not done as blocks of their
own. Each phase gets its own design and plan.

## Decided for now

- Business components are the full-stack layer above the catalog, not more catalog components.
- Only roux apps render roux's catalog (`surfaceComponents`). Other A2UI hosts are out of scope until one asks.
- Every catalog component takes A2UI's standard-catalog name where the idea is the same, as the catalog's roadmap says.

## Open

- The services app's name.
- Catalog versioning once components come and go with business components: one `CATALOG_VERSION`, or a version per
  business component.
- How an app turns a business component on (a Go option, the contract file, or both), settled in phase 0.

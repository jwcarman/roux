# Line items: roux owns a document's lines

## Intent

Northside Plumbing's estimates and invoices repeat one idea: lines copied from a price book or typed, a
subtotal, tax on the taxable lines rounded once, and a total. That repetition covers a table, two views, add,
remove and copy code, and the paging of the lines. Any services business needs the same thing: a chef's quote,
a cleaner's invoice. roux takes the lines over, so an app writes none of that SQL or Go and gets it right the
first time. (FINDINGS round 4.)

## Goals

- A document's lines live in roux's table, and roux does the arithmetic: amount, subtotal, tax, line count.
- An app adds, removes, copies and pages lines with one call each, behind its own rule ("only a draft
  changes").
- A contract names roux's line row the way it names `users.Member`.
- Plumbing's estimates and invoices move onto it, with no change in behaviour.

## Non-goals

- Fractional quantities (hours). *call:* whole quantities, 1 to 9999, as today. Logged as a finding.
- Reordering lines, editing a line in place, discounts, more than one tax rate.
- The surface JSON (the dialogs, the table, the totals card) stays in each surface. A way to share a piece of a
  surface is its own round.

## Anti-goals

- A plumbing-shaped API: no price book in roux. The app looks up its own items and hands roux a `Line`.
- Rules in roux about when lines may change: that is the document's, and the app checks it first.

## Approaches

- **roux owns the lines** (chosen by James): one table keyed by the document's id. The app writes no line SQL.
  Cost: no foreign key from a line to its estimate or invoice.
- roux writes the app's own tables (generated DDL): keeps the foreign keys, but the SQL is out of sight.
- Go helpers over the app's tables: the SQL still repeats, and a wrong table name fails only when it runs.
- Surface fragments first: helps the UI only.

## Design

Package `github.com/jwcarman/roux/lineitems`.

- **`lineitems.Migration`** (`roux-lineitems`), listed by each feature that has lines, in its own
  `Migrations()`. Two features listing the same migration is one migration: `pgdb` accepts one migration
  given twice and still refuses two different migrations with one name.
- **Table `roux_line_item`**: `id`, `document_id` (the estimate's or invoice's id), `position`, `item_id` (the
  app's catalogue item, no foreign key), `name` (1 to 120), `description` (up to 500), `unit_price_minor_units`
  (not negative), `currency`, `quantity` (1 to 9999), `taxable`; unique on (`document_id`, `position`).
- **SQL for an app's views**: `roux_line_item_totals` (`document_id`, `subtotal`, `taxable_subtotal`, `line_count`,
  in minor units), and `roux_line_item_tax(taxable_subtotal bigint, rate numeric) bigint`, the taxable sum at the
  rate rounded half away from zero, once. A document's list view left joins the totals.
- **Go**:
  - `Line{ItemID *uuid.UUID; Name, Description string; UnitPrice money.Money; Quantity int64; Taxable bool}`;
  - `Add(ctx, tx, document, line) (uuid.UUID, error)` adds at the end, refusing an amount in another currency
    than the document's lines;
  - `DocumentOf(ctx, db, line) (uuid.UUID, error)`, a 404 when there is no such line;
  - `Remove(ctx, tx, line) error`;
  - `Copy(ctx, tx, from, to) error`, which copies every line in order (an invoice made from an estimate);
  - `Count(ctx, db, document) (int, error)`;
  - `Page(ctx, db, req, document, removable bool) (page.Page[Row], error)`, in the order the lines were
    added.
- **`lineitems.Row`**: `id`, `name`, `description`, `quantity`, `unitPrice`, `amount`, `taxable`, `canRemove`
  (`removable`, the document's rule, passed in). A contract names it as a query's `row`, as it names
  `activity.Entry`. Such a query's sorts are `["POSITION"]`, its default `POSITION`; `make generate` refuses
  others, naming the fix.
- Docs: a guide section and a skill section, by task; CHANGELOG and upgrading.

## Plumbing

The `estimate_line` and `invoice_line` tables and their line-list views go. The amounts views join
`roux_line_item_totals` and `roux_line_item_tax`; the services call `lineitems`; `EstimateLineRow` and `InvoiceLineRow`
become `lineitems.Row`. The seed writes `roux_line_item`. Its tests, e2e and the screens behave as before.

## Left to the builder

Error wording, the Go names inside the package, the order of the work.

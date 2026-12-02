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

## Round one: customers, the price book, estimates

- **A prop the catalog refuses passed `npm run surfaces` and crashed the page.** `"type": "search"`
  on an InputField generated types happily, then the page showed "Something went wrong" (the A2UI
  validator refused it at runtime). *Fixed in roux:* `roux-surface-types` checks every component
  against the catalog's schema, naming the component and the prop
  (`search (InputField) is not what the catalog allows: type: ...`).
- **No search or URL input.** roux-web's `InputField` takes `search` and `url`, the catalog didn't.
  *Fixed in roux:* the catalog's InputField takes them.
- **No number column.** A count (`propertyCount`) was typed as text, so the binding refused the
  query's answer. *Fixed in roux:* a DataTable column takes `"format": "number"`.
- **A hint that misleads.** A FilterChips without a label said: bind it, e.g. `"label": {"@path":
  "/priceItemsArgsArgs/label"}`: a doubled `Args`, and a path where the literal `"label": "Show"`
  is what anyone means. *roux could:* suggest a literal for a label.
- **Every new surface is the same shell by hand.** The route file, the binding, the nav entry and
  most of the JSON (a table with the query's sorts, a search box, an add form whose fields follow
  the command's input kinds) are written out again for each page, though the contract already says
  them. *roux could:* `roux new surface <name> --query <q> --command <c>`, writing a shell that
  passes the gates, for the agent to reshape (James asked for this on 2026-12-01).
- **A yes/no column.** The price book's taxable flag has no column: a boolean shows as `true`.
  *roux could:* a `check` (or `yesNo`) column format.
- **Amounts are left-aligned in a table.** Prices read better right-aligned. *Fixed in roux:* a
  DataTable's money and number columns line up at the end, heading and all; a hand-written table's
  column takes `meta: { align: "end" }`.
- **No email kind in the contract.** A customer's email was `text`, checked in `Validate` with
  `emaillink.IsAddress`, and the browser couldn't check it before sending. *Fixed in roux:* the
  contract's `email` and `phone` kinds, checked by one rule on both sides (`problem.Email`,
  `problem.Phone`, the browser's `email()` and `phone()`; `contracts/email.json`). James: "a
  no-brainer", and then "what about a phone number kind?". The customer's `Validate` is empty now.
- **The add form sat under the table, always open.** A list page is for finding a record; adding
  one is now and then. James asked whether adding belongs in a dialog. *Fixed in roux:* the catalog's
  `Dialog`, a button in the page header that opens the add Form and closes once its command
  succeeds (a refusal keeps it open, under the field).
- **No way to act on a row.** Retiring a service needed a page of its own or a form with an id.
  *Fixed in roux:* a DataTable's `actions`, buttons at the end of each row sending its fields, shown
  only where a yes-or-no field of the row says so (`canRetire`, `canRestore`).
- **A detail page's command couldn't reach the route's id.** Adding a property on
  `/customers/$customerId` needs the customer's id, but a `build` saw only the event's context, and a
  context path to `/customer/id` is refused, since nothing on the surface shows it. *Fixed in roux:*
  `build(context, route)` reads the page's `$params` by name (`route.customerId`); one the route lacks
  sends nothing and says so.
- **A detail page had no way to show its record.** A Text bound to an optional phone is a type error,
  and labelled values are what every detail page shows. *Fixed in roux:* the catalog's `DataList`
  (0.10.0): a record's fields as labelled values with a DataTable column's formats, a dash for a
  missing one.
- **Only a cell's link opened a record.** James expected to click a row to open it. *Fixed in roux:*
  a click anywhere on a DataTable's row opens its first link column's route (`TanstackTable`'s
  `onRowClick`); buttons and links in the row keep their own clicks.
- **A detail page's commands showed when they couldn't run.** An estimate's Send, Accept and Decline
  and its add buttons depend on its status; a disabled button leaves the owner guessing why. *Fixed in
  roux:* a Button's or Dialog's `when`, bound to the record's `canSend`, `canDecide`, `canEdit`: the
  server says what may be done and the page shows only that. A hidden button's slot takes no space.
- **A card's add button had nowhere to go.** The customer page has two child lists (estimates,
  properties); one "New" button in the page header can't say which. *Fixed in roux:* a Card's
  `actions`, at the right of its title. And a Row inside a Row kept the 16rem a field's slot keeps, so
  "Send to customer" stopped short of the right edge; a nested Row now takes its children's width.
- *call:* an estimate's number shows as a text `reference` (`1001`), not a `number` column: it is a
  name, not an amount, so it reads at the start of its cell, not lined up at the end like a count.
- *call:* `scripts/seed.sql` gives a fresh database five customers, their properties and a price
  book, so the pages show something on a first look. roux could seed through the app's own commands;
  noted.
- **`make db-reset` reset the wrong database.** It dropped `app` (the template's name), but
  `scripts/dev.sh` runs plumbing on `plumbing`, so two examples on one machine don't share a
  database. After a migration was edited in place the dev server refused to start ("modified after
  it was applied"). *Fixed here:* `db-reset` drops `plumbing`. The template is consistent; the slip
  was renaming the database in one place.
- *call:* the price-book picker labels each service with its price ("Drain cleaning ($189.00)"), so
  the owner sees what a line costs before adding it; the label is built by the lookup, in Go.
- **No way back from a detail page but the sidebar.** *roux could:* a breadcrumb above a detail
  page's heading ("Customers / Dana Diaz"), from the route and the record's name.
- *call:* the customers list calls the first property's column "Property" and the add dialog's line
  "Property address", in the trade's words (James: "Let's use domain language").
- **Changing a customer needs a form filled from a lookup.** A surface's form starts from a `local`
  value; nothing starts it from a lookup's answer (with its version, for a 409). Customers can be
  added, not edited, this round. Already on the catalog roadmap's first tier.
- *call:* the tax rate is a setting (`TAX_RATE`, a percentage) copied onto each estimate when it
  is made, so a change later leaves old estimates as they were. A setting the owner edits on a
  page needs the form above.
- **The business can't use its own logo.** The logo is code (`shell/Logo.tsx`, `public/favicon.svg`)
  a developer replaces; the owner's Appearance page has colours, corners and font, not a logo, and
  roux keeps no uploaded files at all. An SMB wants its logo in the sidebar, the tab, and above all
  on what customers see: emailed estimates and invoices, the link pages, printouts. *roux could:*
  uploads (a stored file, served by roux, checked for type and size), then a logo on the Appearance
  page that the shell, emails and public pages use, falling back to Logo.tsx. James asked
  (2026-12-01); planned with round five, where customers first see the business's brand.

## Round 2: the dashboard and charts

- **No chart in the catalog.** *Fixed in roux:* `BarChart` (catalog 0.11.0) on `@chakra-ui/charts`: bars per
  label from a lookup's list, `format` money or number, `series` with tones (accent, then a badge's), `stacked`.
  The dashboard is a surface and one Go lookup; no React.
- **Recharts' own axis read $950, $1.9K, $2.85K.** It keeps five ticks and steps by whatever divides the range.
  *Fixed in roux:* the chart computes its axis, a step of 1, 2, 2.5 or 5 of a power of ten from zero to just above
  the tallest bar, in whole currency units, written short ($1.25K, three digits).
- **Recharts' legend sorts alphabetically** ("Lost, Won"). *Fixed in roux:* series order.
- **A chart is a picture a screen reader can't read.** *Fixed in roux:* each chart holds its numbers in a table
  only a screen reader sees; the drawing is `aria-hidden` and takes no focus.
- **Recharts made every surface page 430 kB heavier.** *Fixed in roux:* the drawing loads on first use; a page
  with no chart never downloads it (Roux The Day pays nothing).
- *call:* the Dashboard is the start page for whoever may read estimates (nav allows one start place, and Home
  can't sit beside it); others still open on Home.
- *call:* a month on the chart is a first-of-month date (`xFormat: "month"`), and the lookup makes every month in
  range a row, at zero when nothing happened, so a quiet month shows as a gap, not a missing bar.
- *call:* won and lost count in the month the customer decided; sent in the month it was sent; "open" is sent
  and not yet expired.
- **Testing a chart in jsdom draws nothing** (no layout). The chart tests stub `clientWidth` and `clientHeight`,
  and Recharts draws a real SVG to assert on.
- *roux could:* a `percent` Stat format (a win rate); a LineChart for trends; a chart's click opening a filtered
  list.


## Round 3: jobs and check-in

- **A contract `number`'s `min` and `max` must be whole** (`min: 0.5` fails to load). A job's length became a
  choice (30m to 8h), which reads better on a phone anyway. *roux could:* allow decimal bounds on `number`.
- **Only one start place in the navigation.** The owner opens on the Dashboard, a plumber on Today. *Fixed in
  roux:* a `start` place per role; a caller opens on the first one they may open, and a start place after one
  everyone may open throws, naming both.
- **A Dialog always showed a plus**, wrong on Schedule and Correct times, which change the job rather than add
  one. *Fixed in roux:* `adds: false` drops it, and `variant` makes the second action outline.
- **A CardList card couldn't open its record**: Today's jobs are cards on a phone. *Fixed in roux:* CardList
  `link`, the whole card a tap target.
- **No way to show an instant** (arrived at 9:32 AM) on a list or a DataList. *Fixed in roux:* a `moment` format,
  written in the organization's zone. CardList lines take `time` and `moment` too.
- **A plumber picker listed the owner and the office.** `users.ActiveMembers` is everyone. *Fixed in roux:*
  `users.ActiveMembersWith(ctx, db, permission)` and `users.MustBeActiveWith`, so only those whose role holds
  `jobs.work` can be sent on a job.
- **BarChart skipped every other week's label**, and a full date was too long under a narrow bar. *Fixed in
  roux:* every label shown, a date axis written short (`Nov 29`), the full date for the screen reader.
- *call:* a check-in keeps both the time claimed and the moment it was entered. "I got here earlier" may go back
  to the start of the job's day, never into the future; one entered more than five minutes after the time claimed
  shows on the owner's job page as "entered late". The owner corrects both times in one dialog.
- *call:* accepting an estimate makes its job ("To schedule"); a job is scheduled whole (day, time, length,
  plumber) or not at all.
- *call:* Today is the plumber's jobs for today plus any still on site from an earlier day.
- **The Schedule dialog starts empty when rescheduling.** A surface Form's draft is local, not the lookup's
  answer. *roux could:* a Form drafted from a record (edit forms), the next gap for a detail page. *Done in
  round 8:* Schedule and Correct times open on the job as it is.
- **A DataList item has no `when`**: "Cancel reason" shows a dash on every job that wasn't cancelled. *roux
  could:* per-item `when`. *Done in round 5:* an item's `hideWhenEmpty`.
- *roux could:* ask for a cancel reason (the command takes one; the page sends none yet, as the Button has no
  Form).
- **A plumber couldn't be invited.** PLUMBER exists (a migration makes it) but `INVITABLE_ROLES` defaults to
  `USER`, so the invite form offered only User, silently; the e2e test found it. Each place the app runs
  (dev.sh, compose.yaml, e2e/run.sh) now sets `INVITABLE_ROLES=USER,PLUMBER`. *roux could:* which roles may be
  invited is the app's, not the deployment's: declare it with the role (its migration, or the Users module in
  code), so a role no one can be invited to fails loudly.

## Round 4: invoices and payments

- **Estimate and invoice lines are the same idea twice**: a lines table copying name, price and taxable; a view of
  amounts with tax rounded once on the sum; add from the price book, add custom, remove while a draft; the same two
  dialogs on each page. About 200 lines of Go, SQL and surface JSON repeated. *roux could:* a line-items piece (the
  table, the totals view and a surface fragment) any services business reuses: a chef's quote, a cleaner's invoice.
- **A gapless number takes a counter row, not a sequence.** A sequence skips the numbers of transactions that roll
  back; invoices may not have gaps. *call:* `invoice_counter`, one row locked by each sending. *roux could:* a
  `pgdb` helper for a gapless per-organization counter, since invoices, receipts and credit notes all need one.
- **Overdue depends on today in the organization's zone**, which a view can't know, so the list's status is fixed
  up in Go after the page is read, and the filter passes today as an argument. Estimates' "Expired" has the same
  shape and was left out of their list. *roux could:* let a paginator's view read the organization's today (a
  session setting roux sets per request), so a status like Overdue or Expired is plain SQL.
- **A contract `money` input can't say "more than zero".** The generated check allows zero; a payment's `Validate`
  refuses it with `money.Positive`. *roux could:* `{ "type": "money", "min": "positive" }` in the contract.
- **A number field shown as text doesn't type-check** (`jobNumber` as a `text` column): the surface types refused
  it, as they should. A job number as `number` reads "2,002". *call:* the invoice carries the job's reference as
  text. *roux could:* an `id`-like number format with no grouping.
- **Five Stat cards in a Row wrapped the fifth across the whole width.** *call:* four stats (dropped the open
  estimates count; "Waiting on customers" carries it). *roux could:* a Row of Stats that wraps into equal columns.
- *call:* the Invoices page lists "Ready to invoice" (done jobs with no invoice standing) with a Make invoice row
  action, as Jobs lists "To schedule"; the jobs package needs to know nothing of invoices.
- *call:* a draft copies its estimate's lines and tax rate; the owner adds or removes lines; sending fixes it,
  numbers it (INV-0001) and makes it due 30 days later. Paid is a balance of zero, Overdue a sent invoice past its
  due day with a balance.
- *call:* a sent invoice with no payments may be voided (it keeps its number); one with payments may not. Reissuing
  copies the void one's lines into a new draft and links the two. A payment is from the day sent through today.
- **The dev server had applied the first draft of the invoices migration**, so editing it in place stopped startup
  ("modified after it was applied … make db-reset"): the message named the fix, and `make db-reset` then the seed
  took a minute. Fine for a young app.

## Round 5: emailed links

- **Nothing in roux sent an app's own email, or waited for a commit.** Sending an estimate must email the customer,
  and only if the send is kept. *roux did:* `mail.Define` (two template files in the feature's `emails/`, rendered
  with a sample at start-up, panicking with the fix) and `Send`, which renders now and delivers after the commit
  through `pgdb.AfterCommit`; `k.Mail`, and `a.Emails()` in tests. The emails wear roux's card and the app's brand
  colour, with no layout of the app's own.
- **Nothing opened a record without a sign-in.** *roux did:* `links` (`Issue` replaces the record's earlier link,
  `Revoke`, the token stored hashed, the first view recorded) and the contract's `"link": "estimate"` in place of a
  permission: the handler gets the `links.Link`, the TypeScript a `token`, a dead token is a 410, and a surface
  shows a 410 as "This link no longer works" with no Retry. `PublicFrame` draws the page: the business's name, a
  Print button, a sheet that prints alone.
- **The customer's change has no person for the who-columns.** *call:* `modified_by` (and jobs' `created_by`) are
  nullable, null meaning "the customer, by the link"; the estimate records `signed_by`, the name they typed.
  *roux could:* a principal for a link (`By(link)`), so who-columns stay not null.
- **The template's root `Layout` knows only signed in and signed out.** A customer's page needed a third case
  (`/customer/...` gets a bare `<Outlet />`, then `routes/customer.tsx` draws `PublicFrame`). *roux could:* the
  template's Layout and a `public` route folder, so a public page is one file.
- **The surface runtime always sends an `Idempotency-Key`**, and link commands have no command log to keep one in.
  *roux did:* a link command ignores the key; its own rules refuse a repeat (an estimate is decided once).
- **A link's page lists the record's lines**, and a DataTable wants a query's page, so the customer's lines are a
  `LinkQuery` too. Fine: the same table as the owner's, read by token.
- **The token is in the page's path**, where telemetry records `url.path` (the query string it leaves out). *call:*
  the path, as the route's `$token`. *roux could:* scrub a `/customer/...` token from spans.
- **Dates in an email are English only** (`January 2, 2006`), where money uses the organization's locale. *roux
  could:* a locale-aware long date for emails.
- **Every test that builds a Service by hand had to gain `Mail`** (estimates, jobs and invoices tests): a field
  left out is a nil mailer and a refused send. *roux could:* nothing needed; the error names it.
- **`//go:embed emails/*.txt` read nothing `Define` expected.** *roux did:* `Define` reads `emails/<name>` and its
  panic names `//go:embed emails`.
- *call:* a customer with no email address can't be sent an estimate or an invoice ("Marcus Reed has no email
  address: add one on their page, then send"); the e2e jobs test now gives its customer one.
- *call:* an estimate's link stops when it expires (a 410 naming the date) and an invoice's when it is voided;
  sending again (Send again, on a sent estimate or invoice, paid ones too) makes a new link and kills the old.
- **Blank items on a record that isn't decided yet** ("Accepted by", "Decided", "Reason") looked unfinished.
  *roux did:* a DataList item's `hideWhenEmpty` (catalog 0.13.0); and a long label ("Viewed by customer") no longer
  pushes its value out of line: the labels share one column.
- **Vite kept roux-web's old build** after `npm run build` in `web/`: a new export (`PublicFrame`) was "not
  provided" until `node_modules/.vite` was cleared and dev restarted. Only roux's own examples hit it (an app gets
  roux-web from npm).

## Round 6: texting

- **A customer expects a text, and nothing in roux sent one.** SMS has no common protocol, as SMTP is for mail.
  *roux did:* package `sms`, shaped as `mail`: `sms.Define` (one file in the feature's `texts/`, rendered with a
  sample at start-up, panicking past 320 characters) and `Send` after the commit; an `sms.Sender` with Twilio
  behind it (REST over `net/http`, no SDK); `app.SMSFromEnv(email)` and `k.SMS`; `a.Texts()` and `a.TextIn` in tests.
  Mail got the same shape: `mail.Message`, `mail.Sender` and `mail.SMTP` moved out of sign-in.
- **Carriers require STOP.** *roux did:* Twilio's signed webhook at `/api/roux/sms/twilio` keeps opt-outs (STOP,
  START, HELP answered with the business's name); `Send` to an opted-out number is `sms.ErrOptedOut`, so an app
  can never text one.
- **Development needs no Twilio account.** *call:* with no `SMS_PROVIDER`, texts go to Mailpit as emails to
  `<number>@sms.localhost`, so the e2e reads a text as it reads an email. A deployed app (an `https://` PUBLIC_URL)
  that defines a text refuses to start without a provider.
- **A number arrives as people type it** (`614-555-0142`). *call:* the phone kind stays as typed; `Send` reads it in
  the organization's country (`ORG_LOCALE`) with nyaruka/phonenumbers and sends E.164.
- **Consent is the app's.** *call:* a customer's "Send texts" checkbox; estimates and invoices are texted as well as
  emailed to one who agreed, only emailed after STOP, and refused with neither way. The two features share it as
  `customers.Contact.Send`.
- **"On my way"**: the plumber picks a drive (15, 30, 45 minutes) and the customer gets "Rosa Diaz from Northside
  Plumbing is on the way, arriving about 2:15 PM", rounded up to five minutes in the organization's zone. *call:* no
  maps; nothing is recorded, so the owner doesn't see that it was sent. *roux could:* a sent-texts list on a record
  (`roux_sms_message` already has them).
- **No way to edit a record on a surface.** Northside has never had an edit-customer page: `local(...)` starts a
  draft from a constant, so a Dialog can't open prefilled with the record. "Send texts" is therefore only on the add
  form, and the refusal's "add one on their page" can't be done yet. *roux could:* a draft that starts from a
  query's answer (`local(from(d.customer))`), the edit dialog that follows. The biggest gap this round found.
  *Done in round 8:* `draft(query(...))` and the customer's Edit dialog.
- **A yes or no showed `true` or `false`**, and `npm run surfaces` typed a DataList's boolean as text. *roux did:*
  booleans show `Yes`/`No`, and `format: "boolean"` types the field.
- **A Dialog's title and a toast can't name the record** ("Texted Dana Diaz"): both are fixed words. *roux could:*
  a value in a toast (`{ toast: "Texted {customerName}" }`).
- **Playwright's `getByLabel("Send texts").check()` hung** on the CheckboxField (Chakra hides the input); clicking
  its label works. *roux could:* say so in the testing guide, or make the input checkable.
- **The test fixtures had to gain `SMS: k.SMS`** wherever a service is built by hand, as with `Mail` last round;
  the nil texter's error named the fix (`Kit.SMS is set by the SMS module`), and it took one run to find.
- **Mailpit is an outside tool to look in.** *roux could (James, 2026-12-01):* a development outbox behind
  `mail.Sender` and `sms.Sender`: every email and text kept in a roux table and shown on a page inside the app (a dev
  console), what people look at while they build. Mailpit stays where roux's SMTP sender is tested against a real
  SMTP server.
- **Left for later rounds:** signing in by text (`smslink`, inviting a plumber by phone); a conversation thread
  of replies on a customer; and carrier registration (A2P 10DLC), which is a step in setting up a client's
  Twilio number before going live, now in the guide.

## Round 7: delivery

- **A DataList item has no tone for plain text.** "Why not delivered: Email to dana@example.com bounced" reads
  plain; only the Delivery badge beside it is red. *roux could:* `tone` on a DataList item (danger, warning), as a
  Card and a Stat have. *Done differently:* the reason moved behind the value (`detail`, below), and a
  not-delivered value's button is an alert icon in its tone.
- **Delivery was missing, and now isn't.** Before this round an estimate said "Sent" when roux had handed the
  email to SMTP, and a bounce was invisible: the owner learned of a typo when the customer called. Now each
  message carries the record it is about (`outbox.About`), its status lands in `roux_message`, and the estimate
  and invoice views left join `roux_delivery`: three columns and a badge, no Go. A bounced address is refused
  on the next send (`mail.ErrSuppressed`), and Northside's `Contact.Send` falls back to a text.
- **The roll-up belongs in roux, the words in the app.** `roux_delivery` says `delivered`, `sent`, `sending` or
  `not_delivered`; Northside's view turns them into "Delivered" and "Not delivered". A second app will write the
  same `case`. *roux could:* a `delivery` kind in the contract whose badge and words are roux's. *Done:* the
  contract's `delivery` kind and the catalog's `delivery` format (0.14.0); the view selects `d.state` as it is.
- **The catalog has no "status with a reason".** Delivery is three DataList items (the badge, "Why not
  delivered", "Delivery note"), each `hideWhenEmpty`. One item that shows a badge with its reason beneath would
  read better and cost one line. *roux could:* a DataList item `detail` path shown under its value. *Done:* a
  `detail` opens in a popover from a button after the value (beneath it read cluttered); `roux_delivery` gives
  one `note`, so delivery is one item.
- **River costs tests something.** `Assemble` starts River, so every test that assembles modules must drain the
  kit (`t.Cleanup(k.Drain)`) or River outlives the test database and logs "pool is closed". rouxtest polls
  every 25ms without LISTEN, and `a.Emails()` waits for the queue to settle; the suite got no slower that we
  could measure, but a test that forgets to drain fails noisily, not loudly. *roux could:* have
  `rouxtest`/`app` tests register the drain themselves. *Done:* `app.Assemble` drains what it started when a
  later start fails, and roux's app tests assemble through one helper that registers the drain.
- **Ties on a frozen clock.** Tests freeze time, so two messages queued in one test share `queued_at`, and
  "latest" was a coin toss: resend-then-decline flaked. `roux_message.seq` breaks the tie; any roux table read
  as "latest" under a frozen clock needs one.
- **Mailpit was one more container and one more API.** The inbox replaces it for dev and e2e: the same page
  for a person and JSON for Playwright, and its buttons play the provider (bounce, deliver, reply STOP), which
  Mailpit could not.

## Round 8: editing a record

- **A draft is a copy of a record, named once.** `contactDraft: draft(query("customer", { id: param("customerId") }))`
  beside the `customer` the page shows: react-query asks once, and the draft is copied when the record comes, when
  its Dialog opens, and on a reset. The customer's Edit dialog, Schedule and Correct times are each one binding
  line and a Dialog; the job binding lost its `NO_SCHEDULE` and `NO_TIMES` constants.
- **The record's fields are not the fields' values.** A job's `time` is `14:30:00`, its price `{minorUnits,
  currency}`, a missing phone `null`; the inputs hold `14:30`, `"189.00"` and `""`. Copying the record whole
  showed seconds and a blank where the price was. *roux did:* each field is copied as its component holds it;
  the rest of the record, the version among it, as it is.
- **The version had no place on a surface.** `npm run surfaces` refused `/contactDraft/version` because nothing
  shows it. *roux did:* a context may read `version` beside the fields it edits, typed a number. A `local(...)`
  draft that sends a version its first value lacks is refused at render, naming `draft(...)` as the fix.
- **A Dialog's Cancel didn't drop the edit.** Reopening showed what had been typed. *roux did:* a Dialog that
  edits a draft copies it again each time it opens.
- **A job had no length or plumber to prefill from.** The `job` lookup gained `length` and `plumberId`;
  Schedule and Correct times now send the job's version, so a change made meanwhile is a 409, not a silent
  overwrite.
- **A command with no `result` said "there is no type named : add it".** *roux did:* "command editCustomer has
  no result: name the type it answers", with the `XChanged` convention as the example.
- **Every list and record page began as a copy of its neighbour.** Customers, the price book, estimates, jobs,
  invoices: each list was the same heading, search, DataTable and New dialog, retyped from the nearest one, with
  its own small drift (a missing `emptyText`, a column format guessed). *roux did:* `roux new surface` writes a
  list or a record page, its binding, route and route test from the contract; it refuses a fixed-order query, a
  list that needs a parent's id (a Card on the parent's page) and an edit without a version, naming the fix. The
  recipe's labels pages are written by it.

## Round 9: measured on Haiku

- **One session that builds a whole feature crosses 100K.** The eval case `app-customers-jobs` (customers, a
  record page, jobs with a date, money and a status) on main, one Haiku run: 102 turns, $0.61, peak context
  187K, 48 of its 62 requests over 100K. It was at 82K by its seventh request (the system prompt, SKILL.md and
  eight references) and grew about 2K a request from the files it wrote and the builds it read. A smaller
  skill lowers the floor; it cannot keep a whole feature in one session under the line. Open: the server and
  its pages as separate sessions (Fabio's two blueprints), or the pages handed to a subagent.
- **A lookup that reads a `date` into the contract's string fails at run time.** The run's `job` lookup
  selected `scheduled_on` and scanned it into the generated `string`: pgx refuses ("cannot scan date ... into
  *string"), a 500. A list's view says `to_char(day, 'YYYY-MM-DD')` (`lists.md`); nothing says it where a
  lookup is written, and the sandbox's agent can't run the Go test that caught it. Open: the generated type
  scans a date itself, or the recipe's lookup shows the `to_char`.

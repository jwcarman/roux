# Delivery: River as the outbox, and did the customer get it?

Date: 2026-12-01. Round 7 of the Northside Plumbing example.

## Intent

Northside's owner sends an estimate or an invoice by email and, when the customer takes texts, by text.
Today roux hands each message to the provider after the command commits and only logs a failure.
Nobody can tell whether Dana got her estimate, and a restart mid-send loses the message.

This round:

- `Send` queues the message in a River job inside the command's transaction. **River is the outbox.**
- A River worker hands the message to a provider, retrying failures. Providers sit on the other side
  of the outbox: Resend, SMTP, Twilio, or the inbox in development and test.
- Each message is recorded as **what was sent, not its content**: "we sent estimate 1042 to Joe
  Shmoe by text". The record holds a status that the provider's webhooks move forward.
- The record the message is about (the estimate, the invoice) shows what happened: delivered, or not
  delivered with the fix.
- In development and test the provider is the **inbox**: it writes the message to a table, and a
  page shows it, like Mailpit does today, with buttons that play the provider's webhooks. Mailpit is
  no longer needed to run an app.

James, 2026-12-01:

- "the providers are the things that sit on the other side of that outbox"
- On River: "If it's the de facto standard, why not use it?"
- On the inbox: "our test sms provider simply writes stuff down to a table instead of sending a text
  message"
- On the message: "It's not the full contents of the message, but the concept of the message 'we sent
  an estimate to Joe Shmoe via text message'"
- "push for feature completeness, not necessarily robustness under any perturbation": MVP, not
  production hardening.

## Goals

- **One path in every environment:** `Send` → message row plus River job, both in the command's
  transaction → River worker → provider → webhooks → status. The app never knows which provider is on
  the other side.
- **Status per message, never per record:** `queued → sent → delivered | bounced | failed`. It only
  moves forward.
- **A rollup** (`roux_delivery`) that every app joins to show delivery on its own record.
- **Email suppression:** a hard bounce or a complaint suppresses the address. `Send` to it is
  `mail.ErrSuppressed`, handled like `sms.ErrOptedOut`.
- **Providers:** Resend (new, native API), SMTP (as today), Twilio (as today), inbox (new).
- **The inbox page,** `/dev/inbox`: every email and text the inbox received, newest first, with
  Delivered, Bounce and Fail buttons, and Reply on texts.
- **Sign-in and notice emails go through River and get message rows too.** One way for every message.
- **Northside:** estimate and invoice pages show delivery. e2e reads from the inbox, not Mailpit.
- **Docs:** guides and skill (`email.md`), CHANGELOG, upgrading, FINDINGS round 7.

## Non-goals

- An owner-facing "Messages" page in production.
- Opens and clicks tracking, delivery-delayed events, soft-bounce handling.
- River UI, priorities, scheduled sends.
- Pruning the inbox (a test database gets reset).

## Anti-goals

- An app keeping delivery state of its own. roux owns the message; the app only joins.
- Status that goes backwards. A late "sent" after "delivered" must not undo it.
- Production quietly falling into the inbox. On an `https://` `PUBLIC_URL`, an unset provider stops
  startup.
- Message content (sign-in links, customer links) lingering in the production database after it's
  sent.

## Approaches

- **A. River as the outbox, plus a message table without content (chosen).**
  - The River job's arguments carry the whole rendered message.
  - roux's table records what was sent and its status, which webhooks update after River has finished
    with the job.
  - Durability, retries, restart and shutdown handling are River's, not code roux writes.
- **B. A roux outbox table holding the content, with River jobs pointing at it.** Dropped: it is two
  outboxes ("River isn't the outbox?").
- **C. roux's own table plus the after-commit goroutine and a startup sweep, no River.** Dropped:
  roux would write the dispatch, sweep and drain itself and still have no retries. River is the
  standard.
- **D. Status kept on River's job row.** Dropped: River prunes finished jobs, and keeping them would
  keep their content.

## Design

### Package `outbox` (new, `github.com/jwcarman/roux/outbox`)

The contract between the app's `Send` and the providers: River's client and workers, the message
table, the inbox. mail and sms use it, and neither imports the other.

- `outbox.About{Kind string; ID uuid.UUID}`: the record a message is about, as in `links.Issue`.
  - Required on every app Send; a zero `About` is an error naming the fix.
  - Sign-in and notice emails use `About{Kind: "account", ID: <identity id>}`.
- Table `roux_message` (`outbox.Migration`): what was sent, never its content.

  ```sql
  create table roux_message (
      id           uuid        primary key,          -- made in Go before the insert
      about_kind   text        not null,
      about_id     uuid        not null,
      channel      text        not null check (channel in ('email', 'text')),
      name         text        not null,             -- the Define name: estimate-sent, sign-in
      to_address   text        not null,             -- the address as given, or the number in E.164
      provider     text,                             -- resend, smtp, twilio, inbox; set when sent
      provider_id  text,
      status       text        not null default 'queued'
                   check (status in ('queued', 'sent', 'delivered', 'bounced', 'failed')),
      reason       text,                             -- why bounced or failed, in the provider's words
      queued_at    timestamptz not null,
      updated_at   timestamptz not null
  );
  create index on roux_message (about_kind, about_id);
  ```

  `roux_sms_message` is dropped; edit the sms migration in place.
- **The River job carries the content.** Its args are `{MessageID, To, Subject, Text, HTML}` for an
  email and `{MessageID, To, Body}` for a text. Completed and discarded jobs are kept only briefly:
  `CompletedJobRetentionPeriod` and `DiscardedJobRetentionPeriod` of 1 minute. So content, links
  included, leaves the database soon after delivery.
- `outbox.Update(ctx, db, id uuid.UUID, status, reason)` moves the status forward only
  (`queued 0 < sent 1 < delivered/bounced/failed 2`). Terminal states never change.
  - Webhooks find the message by **roux's id**, carried out with the message and echoed back:
    - Twilio: `?message=<id>` on the status callback URL, which Twilio signs.
    - Resend: a tag `roux_message=<id>`. Verify that Resend echoes tags in webhooks. If it doesn't,
      match `email_id` against `provider_id`.
  - A webhook can therefore arrive before the worker records "sent". An unknown id is ignored and
    logged at DEBUG.
- **The River client:**
  - `outbox.New(Config{Pool, Clock, Email EmailProvider, Text TextProvider})` builds it and registers
    workers `roux_email` and `roux_text`.
  - A worker:
    - calls the channel's provider with the args,
    - on success, sets the provider, the provider id and `sent`,
    - on error, returns it, and River retries with backoff (`MaxAttempts` 8, about an hour).
  - A permanent refusal (a 4xx from the provider: invalid address or number) is
    `river.JobCancel(err)`. The final failure, cancelled or out of attempts, sets `failed` with the
    reason.
- **Enqueueing:** `outbox.Enqueue(ctx, tx, about, channel, name, to, args)` inserts the message row and
  calls `client.InsertTx` in `tx`. mail's and sms's `Send` call it. emaillink, outside any command,
  calls it in a short transaction of its own.
- **Migrations:** `rivermigrate` (pgx v5 driver) runs with roux's migrations at startup.
- **Lifecycle:** the client starts when the outbox module mounts and stops on shutdown (`Drain`).
  `Stop` finishes the jobs in hand.
- The rollup view `roux_delivery`: one row per `(about_kind, about_id)`, over each channel's
  **latest** message.
  - `state` is the best any channel reached, in this order:
    - `delivered`: any is delivered.
    - `sent`: any is sent (SMTP and the inbox may report nothing more).
    - `sending`: any is queued.
    - `not_delivered`: only when every latest message bounced or failed.
  - `warning`: for each channel whose latest message bounced or failed while the state is better,
    e.g. `Email to dana@exmaple.com bounced`, joined with `; `.
  - `failure`: when `not_delivered`, the same words for every channel.
  - No messages means no row; the app's left join gives null, and the page hides delivery.
  - Sending again makes new latest messages, so the state follows the newest send.

### mail

- `Email.Send(ctx, tx pgx.Tx, m *Mailer, to string, about outbox.About, values Values) error`.
  - The suppression check (`roux_mail_suppression`, lower-cased address) runs in `tx`.
  - The message is rendered now and enqueued in `tx`.
- `mail.Provider` (it replaces `mail.Sender`): `Send(ctx, Message) (providerID string, err error)`.
  - `mail.Message` gains `ID uuid.UUID` (the message id).
  - Implementations:
    - `mail.SMTP`: returns the `Message-ID` it sets.
    - `mail.Resend`: new.
    - The inbox.
- `mail.ErrSuppressed`, with the error `mail: dana@exmaple.com is suppressed: an earlier email bounced
  (<reason>); correct the address`.
  - Table `roux_mail_suppression(address primary key, at, reason)` (`mail.Migration`).
  - Changing the customer's address is the way out.
- `mail.Resend{APIKey, From, BaseURL}`.
  - It POSTs `https://api.resend.com/emails` with Bearer auth, a JSON body (`from`, `to`, `subject`,
    `text`, `html`, `tags`) and `Idempotency-Key: <message id>`, so a retried job is not sent twice.
  - It returns `id`. A 4xx is permanent; a 5xx or network error is retried.
- `mail.ResendWebhook` at `POST /api/roux/mail/resend`.
  - It verifies Svix (`svix-id`, `svix-timestamp`, `svix-signature`; HMAC-SHA256 over
    `id.timestamp.body` with the base64 part of `whsec_…`). A bad signature, or a timestamp more than
    5 minutes off by the injected clock, is a 403.
  - `email.sent` → sent; `email.delivered` → delivered.
  - `email.bounced` (permanent) → bounced, and the address is suppressed.
  - `email.complained` → suppressed, status unchanged.
  - Other events → 200, ignored.
- emaillink enqueues sign-in and notice emails and no longer calls a sender itself. A failed delivery
  no longer deletes the token: the request succeeds, and the failure is on the message.
- Settings:
  - `MAIL_PROVIDER`: `resend`, `smtp` or `inbox`.
  - `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, `MAIL_FROM`.
  - The `SMTP_*` settings, as today, when `MAIL_PROVIDER=smtp`.
  - Unset on `http://` means `inbox`. Unset on `https://` stops startup, listing the choices. An
    unknown value stops startup, naming the ones that exist. Each missing Resend or SMTP setting stops
    startup, naming it.
  - `SMTP_ADDR` no longer defaults to Mailpit.

### sms

- `Text.Send(ctx, tx, texter, to, about outbox.About, values)`. The opt-out check stays in `tx`, and
  the text is enqueued in it.
- `sms.Provider` (it replaces `sms.Sender`): `Send(ctx, Message) (providerID, error)`. `sms.Message`
  gains `ID`.
- `sms.Twilio` appends `?message=<id>` to its `StatusURL`.
- Twilio's status callback → `outbox.Update`:
  - `queued`/`sending`/`sent` → sent.
  - `delivered` → delivered.
  - `undelivered`/`failed` → failed, with `ErrorCode` as the reason.
- Settings: `SMS_PROVIDER` is `twilio` or `inbox`, with the same unset rules as mail. `sms.ToMail`
  (texts into Mailpit) is removed.

### The inbox (development and test provider)

- `outbox.Inbox`: one value that is both the email and the text provider.
  - Its `Send` writes the full message (channel, to, subject, text, HTML, message id, at) to
    `roux_inbox` and returns `inbox-<uuid>`.
  - The table is part of `outbox.Migration`: present everywhere, empty in production.
- `GET /dev/inbox` (page) and `GET /api/roux/inbox` (JSON, newest first, `?to=` filter) are mounted
  only when either provider is the inbox. No sign-in, since sign-in emails are read there.
  - Startup logs a WARN: `the inbox shows every email and text, sign-in links included, to anyone who
    can reach this server: use it only with test data`.
- A plain roux page, styled by the catalog. Per message:
  - **Delivered**, **Bounce** and **Fail** call the same code as the provider webhooks
    (`outbox.Update`; a bounce also suppresses).
  - **Reply** (texts only) runs the words through the same code as Twilio's incoming webhook (STOP,
    START, HELP).
  - The actions are `POST /api/roux/inbox/{id}/delivered|bounced|failed|reply`, mounted under the
    same condition.

### rouxtest

- Apps run with the inbox.
  - `a.Emails()` and `a.Texts()` read it, after waiting until River holds no available or running job.
  - Return types are unchanged, so app tests don't change.
- New: `a.EmailBounced(address)`, `a.EmailDelivered(address)`, `a.TextDelivered(number)`,
  `a.TextFailed(number)`. Each acts on the latest message to that address through the same code as
  the inbox buttons.
- River in tests:
  - poll-only (no LISTEN connection), 2 workers, a short fetch interval;
  - must pass with `pool_max_conns=4`;
  - no sleeps: waiting is "poll until the queue is empty", bounded by the test's deadline.

### Northside

- The send commands for estimates and invoices pass `outbox.About{Kind: "estimate"|"invoice", ID}` to
  the email and the text. On my way passes `About{Kind: "job", ID}`, which no view joins this round.
- The estimate and invoice views left join `roux_delivery` and expose:
  - `delivery`: `Sending`, `Sent`, `Delivered` or `Not delivered`;
  - `deliveryWarning`;
  - `deliveryFailure`.
- Surfaces:
  - A Delivery item next to Status and Viewed, hidden when null (a draft).
  - The failure shows in the danger style, the warning in the warning style, using whatever the
    catalog offers. If it offers nothing, add a finding, not a new component.
- `sendEstimate` and `sendInvoice` to a suppressed address refuse, naming the customer and the fix (a
  new suffix in `customers/contact.go`). If a text also goes, they carry on, as with opt-out.
- e2e helpers read sign-in and texted links from `/api/roux/inbox`, in Northside, Roux The Day and
  the template.
- Mailpit leaves their compose files. It remains only in roux's own SMTP provider test.
- Tests:
  - Go: bounced → not delivered with failure; email bounced plus text delivered → delivered with a
    warning; suppressed → refused; resend after a bounce → sending.
  - e2e: send an estimate, see `Sent`; press Bounce in the inbox, see `Not delivered`.

## Constraints

- No warning suppressions, no star imports, no license headers. Guides and skill change together;
  `check-guides.mjs` and `check-recipe.sh` pass.
- Go tests pass with `pool_max_conns=4`. A test helper that holds a transaction gives it back at
  once.
- Deterministic tests: the clock is injected (`Config.Clock`), and so is the Svix timestamp check. No
  sleeps.
- Breaking `Send` and `Sender` signatures is fine before 1.0. The upgrading guide lists every change:
  signatures, settings, Mailpit leaving compose, e2e helpers.
- River is a new dependency. Use its current release, checked against its docs when coding
  (`InsertTx`, `rivermigrate`, `JobCancel`, poll-only, retention periods).

## Left to the builder

- The exact SQL of `roux_delivery`.
- River's exact config names, and how rouxtest detects an empty queue.
- Resend's bounce payload fields and whether it echoes tags. Check against their docs.
- The inbox page's layout within the catalog.
- How the worker knows a job's final attempt, in order to set `failed`.

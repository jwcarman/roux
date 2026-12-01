# Delivery: did the customer get it?

Date: 2026-12-01. Round 7 of the Northside Plumbing example.

## Intent

Northside's owner sends an estimate or an invoice by email and, when the customer takes texts, by text.
Today roux hands each message to the provider after the command commits and only logs a failure.
Nobody can tell whether Dana got her estimate. This round makes delivery visible on each message, and
on the record the message is about:

- Each email and text is a message row with a status, updated by the provider's webhooks.
- The estimate (and the invoice) shows what happened: delivered, or not delivered with the fix.
- An address that hard-bounced is not emailed again until it is changed.
- Resend becomes a native email provider (`MAIL_PROVIDER=resend`), because SMTP reports nothing past
  "sent".

**MVP, not production hardening** (James, 2026-12-01): "push for feature completeness, not
necessarily robustness under any perturbation". Northside is an example that finds missing roux
primitives.

## Goals

- `roux_message`: one row per email or text an app sends with `mail.Define`/`sms.Define`. Each row
  holds the record it is about, the channel, the address, the status and the provider's id.
- Status per message, never per record: `queued → sent → delivered | bounced | failed`. It only
  moves forward. James chose per-message delivery ("I like the idea of delivery on the actual
  message").
- A rollup roux gives every app to join. It answers "did it get through?" and carries a warning for a
  channel that failed (see Rollup).
- Email suppression: a hard bounce or a complaint suppresses the address. `Send` to it is then
  `mail.ErrSuppressed`, handled like `sms.ErrOptedOut`.
- Resend provider: sends through its API, and its signed webhook reports delivered, bounced and
  complained.
- Twilio's status callback (already wired) feeds the same table: delivered, undelivered/failed →
  `failed`.
- Northside: estimate and invoice pages show delivery. The e2e and Go tests cover it.
- Docs: guides and skill (`email.md`), CHANGELOG, upgrading, FINDINGS round 7.

## Non-goals

- **River, and retries.** Approach B (below) was chosen. A failed send stays failed. A crash between
  commit and send leaves a row "queued", which shows as "Sending". River can later become the
  dispatcher of queued rows with no change to app code or the table.
- **A dev outbox page.** My call: Mailpit already shows every email and text, including sign-in
  emails, which this log does not hold. An outbox page would show less than Mailpit does. Revisit
  when sign-in emails move into the log.
- **Sign-in and notice emails in the log.** emaillink keeps sending synchronously through
  `mail.Sender`. With Resend they go through Resend, but they get no row and no status.
- An owner-facing "Messages" page, opens and clicks tracking, delivery-delayed events, soft-bounce
  handling.

## Anti-goals

- An app keeping delivery state of its own. roux owns the message; the app only joins.
- Status that goes backwards. A late "sent" webhook after "delivered" must not undo it.
- A Send that returns success for an address roux knows bounced.

## Approaches

- **A. River now.** The command inserts a River job in its transaction; River delivers and retries.
  Durable, but it brings a new dependency, River's migrations, a client to run, and asynchronous
  tests in every sending package.
- **B. The message table is the outbox; today's goroutine delivers (chosen).** `Send` inserts the
  row "queued" in the command's transaction. After commit the existing in-flight goroutine sends it
  and marks it "sent" with the provider id, or "failed" with the error. Webhooks move it on.
  Everything visible, little machinery, synchronous tests. No retries.
- C. The status lives only in River's job table: dropped. Webhooks arrive after the job is done, so
  roux needs its own row regardless.

James picked B ("yes, go with B").

## Design

### Package `message` (new, `github.com/jwcarman/roux/message`)

Shared by mail and sms; neither imports the other for this.

- `message.About{Kind string; ID uuid.UUID}`: the record a message is about, as in `links.Issue`
  (`kind`, `subject`). Required on every Send. A zero `About` is refused with an error naming the
  fix, so an app can't forget it.
- `message.Migration`, table `roux_message`:

  ```sql
  create table roux_message (
      id           uuid        primary key default gen_random_uuid(),
      about_kind   text        not null,
      about_id     uuid        not null,
      channel      text        not null check (channel in ('email', 'text')),
      to_address   text        not null,   -- the email address, or the number in E.164
      name         text        not null,   -- the Define name: estimate-sent
      provider_id  text        unique,     -- null until sent
      status       text        not null default 'queued'
                   check (status in ('queued', 'sent', 'delivered', 'bounced', 'failed')),
      reason       text,                   -- why bounced or failed, in the provider's words
      queued_at    timestamptz not null,
      updated_at   timestamptz not null
  );
  create index on roux_message (about_kind, about_id);
  ```

  `roux_sms_message` is dropped: its rows move into this table. Edit the sms migration in place.
  Before 1.0 nothing is deployed that needs a data migration.
- Forward-only update: `message.Update(ctx, db, id uuid.UUID, status, reason)` changes the row only
  when the new status ranks higher (`queued 0 < sent 1 < delivered/bounced/failed 2`). Terminal
  states never change. Updates are keyed by **roux's row id, not the provider's id**. The row id is
  made in Go (`uuid.New()`) before the insert, so it exists before the provider is called. It travels
  out with the message and back in the webhook:
  - Twilio: the status callback URL carries `?message=<id>`. Twilio signs the full URL, query
    included.
  - Resend: a tag `roux_message=<id>`, which Resend echoes in each webhook's `data.tags`. Verify this
    against Resend's docs. If tags are not echoed, fall back to matching the `email_id` against
    `provider_id`.

  So a webhook that arrives before the goroutine has written "sent" still finds its row. A webhook
  with no known id is ignored and logged at DEBUG: a sign-in email, or one from before this table.
  (My call, from the builder check.)
- The rollup, view `roux_delivery`. One row per `(about_kind, about_id)`, over each channel's
  **latest** message for that record:
  - `state`: the best that any channel reached, in this order:
    - `delivered`: any is delivered.
    - `sent`: any is sent, none delivered. This is the dev and SMTP case, where no webhook ever
      comes.
    - `sending`: any is queued.
    - `not_delivered`: only when every latest message bounced or failed.

    Bounced email plus queued text is therefore `sending` with a warning. A record with no messages
    has no row: the app's left join gives null, which the page hides. (My call.)
  - `warning`: text, or null. For each channel whose latest message bounced or failed while the
    state is `delivered`/`sent`, it says what happened, e.g. `Email to dana@exmaple.com bounced`.
    Several warnings are joined with `; `.
  - `failure`: when `not_delivered`, the same words for every channel.

  Sending again makes new latest messages, so the state follows the newest send. Same rule as a new
  link restarting "viewed".

### mail

- `Email.Send(ctx, tx pgx.Tx, m *Mailer, to string, about message.About, values Values) error`.
  `tx` is new and mirrors sms. The suppression check and the queued row are written in it.
- `mail.Sender.Send(ctx, Message) (providerID string, err error)`. The id is new. `SenderFunc`, the
  rouxtest capture and every test sender change with it. Call sites of `mail.Define`/`sms.Define`
  Send are only in Northside (estimates, invoices, jobs); Roux The Day sends none.
- `mail.Message` gains `ID uuid.UUID` (zero for sign-in emails), which carries the row id to the
  provider (Resend's tag and idempotency key).
  - SMTP returns the `Message-ID` header it now sets (`<uuid@MAIL_FROM's domain>`).
  - emaillink ignores the id.
- Addresses are stored as given. Suppression and rouxtest matching compare `lower()` of both sides.
  (My call.)
- `mail.ErrSuppressed`, with the error `mail: dana@exmaple.com is suppressed: an earlier email
  bounced (<reason>); correct the address`. Table `roux_mail_suppression(address primary key, at,
  reason)`, keyed by the lower-cased address. A changed address is a different key, so changing the
  customer's email is the way out.
- `mail.Migration` (new) holds the suppression table. The email module brings `message.Migration`
  and `mail.Migration`.
- `mail.Resend{APIKey, From, BaseURL}`, a `Sender`.
  - It POSTs `https://api.resend.com/emails` with Bearer auth, a JSON body (`from`, `to`, `subject`,
    `text`, `html`) and an `Idempotency-Key` (the message row's id when there is one).
  - It returns the response's `id`. An error names Resend's `name`/`message`.
- `mail.ResendWebhook(mailer, secret)` at `POST /api/roux/mail/resend`.
  - It verifies the Svix signature (`svix-id`, `svix-timestamp`, `svix-signature`; HMAC-SHA256 over
    `id.timestamp.body` with the base64 part of `whsec_…`). A bad signature or a timestamp more than
    5 minutes off is a 403.
  - `email.sent` → sent; `email.delivered` → delivered.
  - `email.bounced` with a permanent bounce → bounced, and the address is suppressed. A transient
    bounce is ignored.
  - `email.complained` → suppressed; the status stays as it is. The record shows nothing; the owner
    learns at the next send. (My call: MVP.)
  - Other event types → 200, ignored.
- The email module (`app.EmailLinkFromEnv`) builds the Sender from `MAIL_PROVIDER`. It mounts the
  Resend webhook route only when the provider is Resend.
- Settings: `MAIL_PROVIDER` (`resend`, or unset: SMTP as today), `RESEND_API_KEY`,
  `RESEND_WEBHOOK_SECRET`, `MAIL_FROM` (a Resend-verified sender). Each missing Resend setting stops
  startup, naming it. An unknown `MAIL_PROVIDER` stops startup, listing the ones that exist.

### sms

- `Text.Send(ctx, tx, texter, to, about message.About, values)`: `about` is new. It writes the
  queued row in `tx`, as the opt-out check already does.
- `sms.Message` gains `ID uuid.UUID`. Twilio appends `?message=<id>` to its `StatusURL` for each
  send; the webhook reads it back.
- Twilio's status callback → `message.Update`:
  - `queued`/`sending`/`sent` → sent.
  - `delivered` → delivered.
  - `undelivered`/`failed` → failed, with `ErrorCode` as the reason.
- The Mailpit dev sender (`ToMail`) returns its `dev-…` id as today. Dev texts stop at `sent`.
- `Texter.Status` is replaced by `message.Update`.

### Delivery after commit (both packages)

The queued insert in the command's `tx` uses the Go-made id, so it can't hit a unique conflict. The
suppression and opt-out checks before it are plain selects. A refused Send leaves `tx` usable, so the
command can carry on with the other channel. The row id goes into the after-commit closure with the
rendered message. Resend's `Idempotency-Key` is that id.

After commit, the in-flight goroutine (unchanged mechanism) calls the Sender with a timeout:

- Success: the row becomes sent, with the provider id.
- Error: the row becomes failed, with the error's text as the reason. It is still logged at ERROR.

The command's answer never carries the delivery outcome. It is on the record when the page next
loads.

### rouxtest

- `a.Emails()` and `a.Texts()` are unchanged.
- New: `a.EmailBounced(address)`, `a.EmailDelivered(address)`, `a.TextDelivered(number)`,
  `a.TextFailed(number)`. Each plays the provider webhook, signed as the provider signs it, for the
  latest message to that address. This proves the webhook path in every app test that uses them.
- rouxtest's capture sender returns a fresh id per message.

### Northside

- `sendEstimate`/`resendEstimate` and the invoice's send commands pass
  `message.About{Kind: "estimate", ID: id}` (`"invoice"`) to both the email and the text.
- On my way passes `About{Kind: "job", ID: <the job's id>}`. No view joins `job` this round.
- The estimate and invoice views left join `roux_delivery` (`kind`, `id`) and expose
  `delivery` (`Sending`, `Sent`, `Delivered`, `Not delivered`), `deliveryWarning` and
  `deliveryFailure`.
- Contract and surfaces:
  - The estimate page shows a Delivery item next to Status and Viewed.
  - Not delivered shows the failure under it, in the page's danger style. A warning shows in its
    warning style.
  - Hidden while the estimate is a draft (nothing sent).
- `sendEstimate` to a suppressed address refuses, naming the customer and the fix (a new suffix in
  `customers/contact.go`, like `RepliedStopSuffix`). If a text also goes, it carries on, as opt-out
  does.
- Tests:
  - Go: bounced → not delivered with failure; email bounced plus text delivered → delivered with a
    warning; send to a suppressed address refused; resend after a bounce → sending.
  - e2e: a sent estimate shows `Sent` (Mailpit gives no webhook).

## Constraints

- No warning suppressions, no star imports, no license headers. Guides and skill change together;
  `check-guides.mjs` and `check-recipe.sh` pass.
- Go tests pass with `pool_max_conns=4`. A test helper that holds a transaction must give it back at
  once.
- Deterministic tests: the clock is injected (`Config.Clock`, as sms has). The Svix timestamp check
  uses it.
- Breaking `Send` signatures is fine before 1.0. The upgrading guide lists them.

## Left to the builder

- Exact SQL of `roux_delivery` (window or `distinct on` per channel).
- The Svix verification details and Resend's exact bounce payload field names: verify them against
  Resend's current docs before coding.
- How `About` is validated: a zero kind or a nil id is an error naming the fix.
- How the surface styles warning and danger, using whatever the catalog already offers. If it offers
  nothing, add a finding rather than a new component.

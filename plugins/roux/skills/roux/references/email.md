# Email and texts

roux sends the emails sign-in needs, finished: each names the app, uses its brand colour, and comes
as plain text and HTML. The app writes none of them; it may reword any by overriding its templates.
The app's own emails (an estimate to a customer) are `mail.Define` and `Send`; a link in one can
open a record to its customer, no sign-in (`links`). Every email and text goes through the outbox:
queued in the command's transaction, delivered after it commits by the provider `MAIL_PROVIDER`
names (Resend, SMTP, or the inbox in development), its status joinable per record
(`roux_delivery`). The app's texts are the same shape: `sms.Define` and `Send`, through Twilio.

## Contents

- Rules — what the app may send and how
- Names — roux's own emails
- The app's own emails (package `github.com/jwcarman/roux/mail`) — templates, sending, the outbox
- Texts (package `github.com/jwcarman/roux/sms`) — text messages
- Emailed links (package `github.com/jwcarman/roux/links`) — a customer's page opened by a link
- Steps: reword an email — changing roux's wording
- Check — how to know it is done
- Pitfalls — what goes wrong, and the fix

## Rules

- Don't send sign-in links or codes from the app's own code: ask roux (the sign-in page; an
  invitation through `POST /api/roux/users/invitations` or `users.Service.Invite`).
- Never put a password or a sign-in token in an email of the app's own. The one token it carries is
  a record's link, from `links.Issue`.
- An app's own email is `mail.Define` plus `Send` from a command's `Run`, with its `tx` and the
  record it is about (`outbox.About{Kind: "estimate", ID: id}`); never SMTP or a provider by hand,
  never outside a command (`pgdb.ErrNoTransaction`).
- Handle `mail.ErrSuppressed` (`errors.Is`): the address bounced or marked an email as spam. Refuse
  naming the person and the fix ("Dana Diaz's email address bounced: correct it on their page"), or
  carry on when a text also goes.
- To show whether a record's emails and texts arrived, left join `roux_delivery` in its view; never
  read `roux_message` or River's tables yourself.
- An app's text is `sms.Define` plus `Send` from a command's `Run`, only to a person who agreed to
  texts (a yes-or-no on the record, "Send texts"). Handle `sms.ErrOptedOut`: name the person and the
  other way ("Dana Diaz has asked for no texts: send by email").
- To change an email's wording or language, copy roux's template files for it into
  `cmd/server/emails/` and edit them; never build or send the email yourself.

## Names

| Email | Sent when | Subject |
| --- | --- | --- |
| Sign-in | someone asks for a link | `Sign in to Team Planner` |
| Invitation | someone is invited (`users.md`) | `You've been invited to Team Planner` |
| Address confirmation | an address is added or changed | `Confirm your email address for Team Planner` |
| Address changed | to the old address | `Your Team Planner email address was changed` |
| Address added | to the account's other addresses | `An email address was added to your Team Planner account` |
| Notices | a passkey or API key added, a provider's account linked | a notice naming it |

- `MAIL_PROVIDER`: `resend` (production: `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET` (whole, `whsec_` and base64, or startup stops), and `MAIL_FROM`
  on a domain verified in Resend; add the webhook `PUBLIC_URL/api/roux/mail/resend` for
  `email.sent`, `email.delivered`, `email.bounced`, `email.complained`), `smtp` (`SMTP_ADDR`
  required, port `465` TLS from the first byte, any other STARTTLS; `SMTP_USERNAME`/`SMTP_PASSWORD`
  both or neither; `SMTP_ALLOW_PLAINTEXT=true` for a trusted relay; statuses stop at `sent`), or
  `inbox` (nothing sent; see Check). Unset is the inbox on an `http://` `PUBLIC_URL` and stops
  startup behind `https://`, listing `resend, smtp, inbox`.
- Other settings: `MAIL_FROM` (default `no-reply@localhost`), `EMAIL_RESEND_INTERVAL` (`60s`),
  `EMAIL_TOKEN_TTL` (`5m`), `PUBLIC_URL` (links point to `PUBLIC_URL/signin/link#token=...`).
- The app's name is `APP_NAME`, or the owner's saved theme's; the colour is the theme's brand
  colour.
- Statuses (`outbox.Status`): `outbox.Queued`, `outbox.Sent`, `outbox.Delivered`, `outbox.Bounced`
  (the address is suppressed), `outbox.Failed` (refused, or every try failed over about an hour).
  They only move forward; the provider's webhook moves them from `sent`. Delivery is at least once:
  a try cut off after the provider took it is tried again (Resend dedupes; SMTP and Twilio may not). `roux_message` keeps the
  status, never the content.
- `roux_delivery` (by `about_kind`, `about_id`): `state` `delivered`, `sent`, `sending` or
  `not_delivered` (the best of the record's latest email and text), `note` (each bounced or failed
  channel, a line each; null when none). A feature that joins it lists
  `After: []string{"roux-outbox"}` on its migration. No row until sent: contract
  `"delivery": "delivery?"`, `"deliveryNote": "text?"`; one DataList item
  `{label: "Delivery", field: "delivery", format: "delivery", detail: "deliveryNote", hideWhenEmpty: true}`.

  ```sql
  d.state as delivery, d.note as delivery_note
  ...
  left join roux_delivery d on d.about_kind = 'estimate' and d.about_id = e.id
  ```

- `app.EmailLinkFromEnv(appName, emails)` builds the outbox and the provider from the environment
  (`k.Outbox`, `k.Mail`); sign-in's `emaillink.Config.Templates` is the app's wording.
- An invitation stands even if its email fails: `linkSent` says it was queued. Messages queued
  before shutdown go out on the next start.

## The app's own emails (package `github.com/jwcarman/roux/mail`)

- Files: `internal/<feature>/emails/<name>.txt` (`{{define "subject"}}...{{end}}` then the text)
  and `<name>.html` (`{{define "body"}}...{{end}}`, framed by the card). They read `.App`,
  `.BrandColor` and `.Values.<Field>`.
- Define once, at package level, with a sample of every value:

  ```go
  //go:embed emails
  var emails embed.FS

  var estimateSent = mail.Define(emails, "estimate-sent", SentEmail{CustomerName: "Dana Diaz", Link: "https://example.test/e"})
  ```

  `mail.Define` renders the sample at start-up and panics naming the file and the fix (no file, no
  subject or body, a `.Values.X` the type lacks). The embed is `//go:embed emails`, the folder.
- Send from the command's `Run`:
  `estimateSent.Send(ctx, tx, s.Mail, address, outbox.About{Kind: "estimate", ID: id}, SentEmail{...})`.
  `s.Mail` is the service's `*mail.Mailer`, set from `k.Mail` when the module mounts (and in tests
  from `a.Kit().Mail`). It renders now and queues in `tx`: a refused command sends nothing. A
  suppressed address is `mail.ErrSuppressed`, nothing queued.
- `pgdb.AfterCommit(ctx, fn)` runs the app's own work after the command commits, never on rollback.
  `pgdb.WithAfterCommit` is cqrs's, not the app's.
- Dates and money are text in `Values`: `money.Money.Format(locale)`, `t.Format("January 2, 2006")`.
- Tests: `a.Emails()` (`rouxtest`) is every email sent, oldest first (`To`, `Subject`, `Text`,
  `HTML`). `a.EmailBounced(address)` bounces the latest email to it and suppresses the address;
  `a.EmailDelivered(address)` marks it delivered.

## Texts (package `github.com/jwcarman/roux/sms`)

- File: `internal/<feature>/texts/<name>.txt`, a `text/template` reading `.App` and `.Values.<Field>`;
  no subject, no HTML; trimmed.
- Define once, at package level, with a sample of every value:

  ```go
  //go:embed texts
  var texts embed.FS

  var estimateTexted = sms.Define(texts, "estimate-sent", SentText{Title: "Estimate 1042", Link: "https://example.test/e"})
  ```

  `sms.Define` renders the sample at start-up and panics naming the file and the fix (no file, a
  `.Values.X` the type lacks, a sample past `sms.MaxLength`, 320 characters: two texts).
- Send from the command's `Run`: `estimateTexted.Send(ctx, tx, s.SMS, phone, about, SentText{...})`
  (`tx`, the command's transaction: the opt-outs are read and the text queued in it). `s.SMS` is the
  service's `*sms.Texter`, set from `k.SMS` when the module mounts (in tests `a.Kit().SMS`). Renders
  now, queues in `tx`; its status joins `roux_delivery` beside the email's. The number is
  North American with its area code (`614-555-0142`) or `+` and its country code
  (`+44 20 7946 0958`), what the contract's `phone` kind takes; anything else (`555-0142`, a number
  stored before the rule) is `sms.ErrNotAPhoneNumber`: refuse naming the person and the fix.
  `sms.Number(raw)` returns E.164 (`+16145550142`).
- Opt-outs: a reply STOP (STOPALL, UNSUBSCRIBE, CANCEL, END, QUIT) makes `Send` to that number
  `sms.ErrOptedOut` (`errors.Is`), nothing sent; START (YES, UNSTOP) opts back in; HELP (INFO) is
  answered with the app's name and "Reply STOP to stop". Other replies are dropped. They arrive at
  `/api/roux/sms/twilio`, signed by Twilio (unsigned is a 403). Tables: `roux_sms_message`,
  `roux_sms_opt_out` (`sms.Migration`, the module's).
- Module: `app.SMSFromEnv(email)`, listed after the email module:
  `mods = append(mods, email, texts, members, cqrs.Module{})`. It sets `k.SMS` before other modules
  mount. Settings: `SMS_PROVIDER` (`twilio` or `inbox`; unset is the inbox on `http://`), `TWILIO_ACCOUNT_SID`,
  `TWILIO_AUTH_TOKEN`, `SMS_FROM` (the Twilio number, E.164), `PUBLIC_URL` (Twilio posts
  to `PUBLIC_URL/api/roux/sms/twilio`). Each Twilio setting missing stops startup, naming it; an app on
  an `https://` `PUBLIC_URL` that defines a text stops without `SMS_PROVIDER`; one with no texts has
  texting off there.
- Twilio's status callbacks move the text to `delivered`, or `failed` with its error code.
- Going live: register the business's number (A2P 10DLC through Twilio, or a verified toll-free
  number) before sending: carriers block unregistered texts. Point the number's incoming messages at
  `PUBLIC_URL/api/roux/sms/twilio` (POST).
- Tests: `a.Texts()` (`rouxtest`) is every text sent, oldest first (`To` in E.164, `Body`);
  `a.TextIn("+16145550142", "STOP")` is a reply as Twilio delivers it; `a.TextDelivered(number)` and
  `a.TextFailed(number)` are Twilio's reports. rouxtest reads numbers as US.

## Emailed links (package `github.com/jwcarman/roux/links`)

- `links.Issue(ctx, tx, now, kind, id)` returns the record's new token and kills its earlier link
  (sending again). Call it in the sending command; the email's link is
  `app.PublicURL() + "/customer/<kind>/" + token`.
- `links.Revoke(ctx, tx, now, kind, id)` when the record no longer stands (an invoice voided).
- `links.Open` and `links.Link` (`Kind`, `Subject`) are what cqrs uses for a `"link"` endpoint
  ("The endpoints a link opens", below); the app's handler just receives the `links.Link`.
- Table `roux_link` (cqrs's module brings it): `kind`, `subject`, `first_viewed_at`. Left join it to
  show the owner "Viewed by customer".
- The page: `routes/customer.tsx` draws `PublicFrame` (`appName`, `logo`; `app-setup.md`), and
  `routes/customer/estimate.$token.tsx` a `Surface` whose data declares `"token": {"param": "token"}`. A 410
  shows "This link no longer works", no Retry.

### The endpoints a link opens

An endpoint for whoever holds an emailed link names the link's kind
in place of a permission: `"link": "estimate"`, on a query, lookup or command.

- Its handler gets `link links.Link` in place of `caller`: `link.Subject` is the record's id. Read
  or change that record only.

  ```go
  CustomerEstimate(ctx context.Context, db page.Querier, link links.Link) (CustomerEstimate, error)
  CustomerAcceptEstimate(ctx context.Context, tx pgx.Tx, link links.Link, in CustomerAcceptEstimate) (EstimateChanged, error)
  ```

- The generated TypeScript adds `token: string` to its args or input: the surface passes `/token`
  in each query's `args` (`"args": {"token": "/token"}`) and each event's context
  (`"token": {"@path": "/token"}`).
- A token that opens nothing of the kind is a `410` before the handler runs. A record that no
  longer takes its link (an estimate past its date) is the handler's own 410
  (`problem.New(http.StatusGone, ...)` naming when).
- No command log: an `Idempotency-Key` is ignored, so a link command's rules refuse a repeat
  themselves (accepted once). Who-columns (`modified_by`) are null for the customer's change.
- Runtime names, for reading the generated code: `cqrs.LinkQuery[A, R]`, `cqrs.LinkLookup[A, R]`,
  `cqrs.LinkCommand[I, O]` (`Link` in place of `Permission`), and `Description.Link`.

## Steps: reword an email

1. Copy roux's `<name>.txt` and `<name>.html` from `authn/emaillink/templates` in the roux module
   (`$(go env GOMODCACHE)/github.com/jwcarman/roux@<version>/`) into `cmd/server/emails/`. The
   names: `sign-in`, `invitation`, `address-confirmation`, `passkey-added`, `account-linked`,
   `api-key-made`, `address-added`, `address-changed`; `layout.html` is the card around every
   HTML body.
2. Edit them. `.txt` is `{{define "subject"}}...{{end}}` then the text body (`text/template`);
   `.html` is `{{define "body"}}...{{end}}` (`html/template`: values are escaped, so never
   pre-escape them). Values: `.App`, `.BrandColor` in all; `.Link`, `.Code`, `.ExpiresIn` in
   the three link emails (`.Change` in `address-confirmation`); `.Passkey`, `.Provider`,
   `.APIKey`, `.Address` (masked) in the notices.
3. Run the server (or `go test ./cmd/server`): every email renders at startup, and a bad one
   stops it naming the file.

## Check

In development (`MAIL_PROVIDER=inbox`, the default on `http://`) nothing is sent: every email and
text is at `PUBLIC_URL/api/roux/inbox` (the startup WARN names it), newest first; click one to read it
whole and open its links. Its buttons mark it Delivered, Bounced (suppresses the address) or Failed,
and Reply to a text (STOP). `/api/roux/inbox/messages?to=<address>` is the JSON the Playwright suite
reads sign-in links from; `bounce(request, address)` in `e2e/tests/helpers.ts` bounces the latest
email.

## Pitfalls

- `CODE_SECRET` is required: without it the app does not start.
- An `SMTP_ADDR` that is not `host:port`, or a `MAIL_FROM` that is not an address, stops startup.
- With `smtp`, roux checks the mail server at startup in the background (connect, TLS, sign in;
  nothing sent): `mail server ready` at INFO, or an ERROR naming the cause. The startup log says who
  delivers (`delivery email=... texts=...`). Read it after changing mail settings; the sign-in page
  never says the mail failed.
- A deployed app (`https://` `PUBLIC_URL`) without `MAIL_PROVIDER` does not start.
- `mail.ErrSuppressed` returned as a 500: catch it and refuse naming the person and the fix.
- A record's view that reads `roux_delivery` without `After: []string{"roux-outbox"}` on its
  migration can run before the view exists.
- A file in `cmd/server/emails/` named after no email (`signin.txt`) stops startup: name it as
  above. Other files (the folder's `README.md`) are ignored.
- Copying only the `.txt` changes the subject and text; the HTML stays roux's. Copy both.
- A mail server off this machine without STARTTLS refuses to send unless `SMTP_ALLOW_PLAINTEXT=true`.
- A `PUBLIC_URL` that browsers cannot reach makes every link in every email dead.
- `//go:embed emails/*.txt` or a path other than the folder: `mail.Define` panics naming
  `//go:embed emails`.
- A customer with no email address: the sending command must refuse, naming them; there is nobody
  to send the link to.
- A text to a customer who has not agreed to texts, or a text sent outside a command: send only when
  the record's "Send texts" is set, from `Run`.
- An `sms.ErrOptedOut` returned as a 500: catch it with `errors.Is` and refuse naming the person, or
  carry on when an email also went.

# Email and texts

roux sends the emails that sign-in needs, finished: each names the app, wears its brand colour,
and comes as plain text and as HTML. The app writes none of them, and may reword any of them. The
app's own emails (an estimate sent to a customer) are two template files and one `Send`, in the same
card; a link in one can open a record to its customer with no sign-in. Each is queued in the
command's transaction and delivered after it commits, by the provider the environment names (Resend,
SMTP, or the inbox in development), and the app can show whether it arrived ([Delivery](#delivery)).
The app's texts are written and sent the same way, one file and one `Send`, through Twilio
([Texts](#texts)).

## The emails

| Email | Sent when | Subject |
| --- | --- | --- |
| Sign-in | Someone asks for a link on the sign-in page | `Sign in to Team Planner` |
| Invitation | An owner invites someone ([Users](users.md)) | `You've been invited to Team Planner` |
| Address confirmation | Someone adds or changes an address on their account | `Confirm your email address for Team Planner` |
| Address changed | An address was changed, to the old address | `Your Team Planner email address was changed` |
| Address added | An address was added, to the account's other addresses | `An email address was added to your Team Planner account` |
| Passkey added, API key made, account linked | A passkey or an API key is added, or a provider's account linked | a notice naming what was added |

A sign-in, invitation or confirmation email carries a link and a short code: the person opens the
link, or types the code on the page they asked from. Both expire (`EMAIL_TOKEN_TTL`, five minutes
by default) and work once. The text names the app first and ends with "You got this email from
Team Planner."; the HTML is a single card of tables with inline styles, so mail clients show it
alike, with the brand colour as its accent.

## Your own wording

Each email is two Go templates in roux (`authn/emaillink/templates`): `<name>.txt`, a
`{{define "subject"}}` then the text body (`text/template`), and `<name>.html`, a
`{{define "body"}}` placed in `layout.html`, the card every email's HTML sits in (`html/template`,
which escapes every value). To reword one, copy roux's two files for it into the app's
`cmd/server/emails/` folder and change them. A file there replaces roux's file of the same name;
the emails you don't copy stay roux's. The template embeds the folder and hands it to
`app.EmailLinkFromEnv(k.AppName, emails)` (`emaillink.Config.Templates`).

| Email | Its values, beside `.App` and `.BrandColor` |
| --- | --- |
| `sign-in`, `invitation` | `.Link`, `.Code`, `.ExpiresIn` ("5 minutes") |
| `address-confirmation` | `.Link`, `.Code`, `.ExpiresIn`, and `.Change` (true when the address replaces the old one) |
| `passkey-added` | `.Passkey`, the passkey's name |
| `account-linked` | `.Provider`, such as `google` |
| `api-key-made` | `.APIKey`, the key's name |
| `address-added`, `address-changed` | `.Address`, the other address, masked: `n***@example.com` |

```text
{{define "subject"}}Your link for {{.App}}{{end -}}
Hello from {{.App}}. Sign in: {{.Link}}

Or type {{.Code}}. Both work once, for {{.ExpiresIn}}.
```

The server renders every email once as it starts. A file named after no email (`signin.txt`), a
`.txt` without a subject, an `.html` without a body, or a value that doesn't exist (`{{.Name}}`)
stops startup with an error naming the file. A subject is always one line. The emails are sent in
one language: the app's templates choose it.

## The app's own emails

An email the app sends itself (an estimate to a customer, a reminder) belongs to the feature that
sends it: package `github.com/jwcarman/roux/mail`. Each is two files in the feature's `emails/`
folder, written as roux's are, and one `mail.Define`:

```text
internal/estimates/emails/estimate-sent.txt    {{define "subject"}}...{{end}} then the text body
internal/estimates/emails/estimate-sent.html   {{define "body"}}...{{end}}, framed by the layout
```

```text
{{define "subject"}}{{.Values.Title}} from {{.App}}: {{.Values.Total}}{{end -}}
Hello {{.Values.CustomerName}},

See your estimate, and accept or decline it, here: {{.Values.Link}}
```

```go
//go:embed emails
var emails embed.FS

// SentEmail is what the estimate-sent email says.
type SentEmail struct {
	CustomerName, Title, Total, Link string
}

var estimateSent = mail.Define(emails, "estimate-sent", SentEmail{
	CustomerName: "Dana Diaz", Title: "Estimate 1042", Total: "$1,234.00", Link: "https://example.test/e",
})
```

Templates read `.App` and `.BrandColor`, as roux's do, and `.Values`, what the email is sent with.
`mail.Define` reads `emails/<name>.txt` and `emails/<name>.html` and renders both with the sample
`Values` once, as the server starts: a missing file, a missing subject or body, or a value the
sample doesn't have (`{{.Values.Totl}}`) panics, naming the file and the fix, so a broken email
never reaches a customer. The HTML sits in the same card as roux's emails (the app's own
`layout.html` in `cmd/server/emails/`, when it has one).

`Send` sends it, from a command's `Run`:

```go
about := outbox.About{Kind: "estimate", ID: estimateID}
err := estimateSent.Send(ctx, tx, s.Mail, customerEmail, about, SentEmail{...})
```

`tx` is the command's transaction, which `Run` is given. `s.Mail` is the app's `*mail.Mailer`,
`k.Mail` on the Kit, handed to the feature's service when it mounts, as `k.Pool` is. `about` is the
record the email is about (`outbox.About`, from package `github.com/jwcarman/roux/outbox`): its kind
and id, which is how the app later shows whether the email arrived ([Delivery](#delivery)). An
`About` without a kind or an id is refused.

`Send` renders the email at once (so one that cannot render fails the command) and queues it in the
command's transaction: it goes out once the transaction commits, and a refused or failed command
sends nothing. A slow or down mail service never holds a command up: the outbox delivers in the
background and tries again (eight tries over about an hour). An address that is not one is refused.
An address that bounced before, or whose owner marked an email as spam, is `mail.ErrSuppressed`, and
nothing is queued: test for it with `errors.Is` and tell the user what to do ("Dana Diaz's email
address bounced: correct it on their page"). Called without a transaction it is
`pgdb.ErrNoTransaction`.

`pgdb.AfterCommit(ctx, fn)` is the same wait for an app's own work that must not happen unless the
change is kept: `fn` runs once the transaction commits and never if it rolls back. cqrs gives every
command's `Run` the context for it (`pgdb.WithAfterCommit`, which an app never calls).

Dates and money in an email are the app's to write, as text in `Values`: `money.Money.Format` with
the organization's locale, and a `time.Time`'s `Format("January 2, 2006")`.

In tests, `rouxtest.App`'s Kit delivers to the inbox, and `a.Emails()` returns every email sent so
far, oldest first (`To`, `Subject`, `Text`, `HTML`), once its command committed
([Testing](testing.md#emails-and-texts)).

## Emailed links

A link in an email can open one record to whoever holds it, with no sign-in: a customer's estimate,
which they accept by typing their name; an invoice, which they read and print. Package
`github.com/jwcarman/roux/links`:

- `links.Issue(ctx, tx, now, kind, id)` makes the record's link and returns its token, a 256-bit
  URL-safe value; the record's earlier link stops working, so sending again kills the old email's
  link. Call it in the command that sends the record, and put the token in the email's link:
  `app.PublicURL() + "/customer/estimate/" + token`.
- `links.Revoke(ctx, tx, now, kind, id)` stops the record's link: when the record no longer stands
  (an invoice voided).
- Only the token's hash is stored (`roux_link`, which cqrs's module brings), with when it was issued
  and when it was first opened (`first_viewed_at`): join it to show the owner "Viewed by customer".

The customer's page reads and acts through contract endpoints that name the link's kind in place of
a permission ([Queries and commands](cqrs.md#emailed-links)): `"link": "estimate"`. Their handlers
get the `links.Link` the token opens (`Kind`, `Subject`, the record's id) in place of the caller,
and a token that opens nothing (never issued, replaced, revoked) is a `410 Gone`: "This link no
longer works: ask whoever sent it for a new one". A handler refuses with its own 410 when the record
no longer takes the link (an estimate past its date). A link's page shows a 410 as "This link no
longer works", with no Retry.

The page itself is a route outside the signed-in ones (`routes/customer/estimate.$token.tsx`), with
the token in its path, drawn in `PublicFrame` ([The shell](shell.md#a-customers-page)): the app's
name and logo, a Print button, and the record as a sheet that prints without the frame.

## Delivery

Every email and text, sign-in's and the app's own, goes through the outbox: `Send` queues it in the
command's transaction, and once that commits a background worker (River, on the app's database)
hands it to the provider. The outbox is `k.Outbox` on the Kit (an `*outbox.Outbox`, which the email
module builds and starts; an app never builds one). roux keeps each message's status, never its
content, in `roux_message`:

| Status | What it means |
| --- | --- |
| `outbox.Queued` | Waiting to go out, or being tried again. |
| `outbox.Sent` | The provider took it. |
| `outbox.Delivered` | The provider reports it arrived. |
| `outbox.Bounced` | The address does not exist (a hard bounce): it is suppressed, and the next `Send` to it is `mail.ErrSuppressed`. |
| `outbox.Failed` | The provider refused it, or every try failed; the reason is kept. |

A status only moves forward. The provider's reports (webhooks) move it from `sent` on.

Delivery is at least once: a message whose try was cut off after the provider took it (the server
stopped, the database dropped the update) is tried again. Resend sees the same idempotency key and
sends nothing twice; an SMTP server or Twilio may deliver it twice. That is rare, and safer than a
message lost.

**Showing delivery on a record.** The view `roux_delivery` rolls up every message about a record,
by `about_kind` and `about_id` (the `outbox.About` it was sent with), to one row: `state` is
`delivered`, `sent`, `sending` or `not_delivered` (the best of the record's latest email and latest
text), and `note` names each channel that bounced or failed, a line each ("Email to dana@example.com
bounced: mailbox does not exist"), or is null when none did. Left join it in the record's view, and list the
outbox's migration before the feature's (`After: []string{"roux-outbox"}`):

```sql
select e.id, ...,
       d.state as delivery, d.note as delivery_note
  from estimate e
  left join roux_delivery d on d.about_kind = 'estimate' and d.about_id = e.id;
```

The record has no row there until it is sent, so `delivery` is null. In the contract it is
`"delivery": "delivery?"` (the `delivery` type word is `roux_delivery.state`'s four values) and
`"deliveryNote": "text?"`. A DataList shows both in one item: `format: "delivery"` shows the state in
roux's words and tones (Delivered, Sent, Sending, Not delivered), `detail` puts the note behind a
button after it (an alert icon when the state is Not delivered), and `hideWhenEmpty` leaves it out
until the record is sent:

```json
{ "label": "Delivery", "field": "delivery", "format": "delivery", "detail": "deliveryNote", "hideWhenEmpty": true }
```

### The provider

`MAIL_PROVIDER` names who delivers the emails:

| `MAIL_PROVIDER` | What it is |
| --- | --- |
| `resend` | Resend's API. Statuses come back by webhook: delivered, bounced, marked as spam. The one to use in production. |
| `smtp` | Any SMTP server. Statuses stop at `sent`: SMTP reports nothing back. |
| `inbox` | Nothing is sent: each email and text is kept for [the inbox](#the-inbox), for development and test servers. |
| unset | The inbox, on an `http://` `PUBLIC_URL`; refused behind `https://`, so a real customer's email never goes to the inbox. |

| Variable | What it is |
| --- | --- |
| `MAIL_FROM` | The address every email is sent from (default `no-reply@localhost`; required with `resend`, on a domain verified there). |
| `RESEND_API_KEY` | With `resend`: the API key (a secret). |
| `RESEND_WEBHOOK_SECRET` | With `resend`: the webhook's signing secret (`whsec_...`, a secret). |
| `SMTP_ADDR` | With `smtp`: the mail server, `host:port` (required). On port `465` the connection is TLS from the first byte; on any other port (`587`, the usual one) it is upgraded with STARTTLS. |
| `SMTP_USERNAME`, `SMTP_PASSWORD` | With `smtp`: the server's login, both or neither. It is sent only over TLS, or to this machine. |
| `SMTP_ALLOW_PLAINTEXT` | With `smtp`: `true` to send without STARTTLS to a server off this machine, on a network you trust. |
| `EMAIL_RESEND_INTERVAL` | The least time between two sign-in emails to one address (default `60s`). |
| `EMAIL_TOKEN_TTL` | How long a sign-in link and code stay valid (default `5m`). |
| `PUBLIC_URL` | Where links point: `PUBLIC_URL/signin/link#token=...`; `app.PublicURL()` gives it to the app's own links. Resend's webhook is `PUBLIC_URL/api/roux/mail/resend`. |

A missing setting stops startup, naming it and the fix. The startup log says who delivers:
`delivery email=resend texts=twilio` at INFO.

An invitation stands even if its email fails: the answer says it was queued (`linkSent`), and the
message's status says whether it arrived. Messages queued a moment before the server stops are
delivered when it starts again.

### Sending with Resend

1. **Verify the domain.** In Resend, add the sending domain and the DNS records it asks for (SPF,
   DKIM, and a DMARC policy). Mail from an unverified domain is refused.
2. Set `MAIL_PROVIDER=resend`, `RESEND_API_KEY`, and `MAIL_FROM` on that domain
   (`"Northside Plumbing <hello@northside.example>"`).
3. **Add the webhook.** In Resend, add the endpoint `PUBLIC_URL/api/roux/mail/resend` for the events
   `email.sent`, `email.delivered`, `email.bounced` and `email.complained`, and set its signing
   secret, whole (`whsec_` and base64), as `RESEND_WEBHOOK_SECRET`; one that is not stops startup.
   roux refuses a request Resend didn't sign, or signed more than
   five minutes ago.

Each email carries its message's id to Resend, as the idempotency key (a retried try is never sent
twice) and as a tag, which the webhook brings back. A permanent bounce marks the message `bounced`
and suppresses the address; a complaint (marked as spam) suppresses the address. A temporary bounce
changes nothing: Resend tries again.

### Sending through SMTP

Any other email service (Postmark, SendGrid, Mailgun, Amazon SES and the like) is an SMTP server too,
so it is four settings and no code; its statuses stop at `sent`.

```sh
MAIL_PROVIDER=smtp
SMTP_ADDR=smtp.postmarkapp.com:587       # the service's SMTP host; 587 (STARTTLS) or 465 (TLS)
SMTP_USERNAME=<the service's SMTP user>   # often an API key or token, per the service's SMTP page
SMTP_PASSWORD=<its SMTP password>         # a secret: from the deployment's secret store
MAIL_FROM=no-reply@yourdomain.com         # an address or domain the service has verified
```

- **Verify the sender first**, as for Resend.
- **Read the startup log.** An `SMTP_ADDR` that is not `host:port`, or a `MAIL_FROM` that is not
  an address, stops startup. Then, without holding startup up, roux connects to the mail server,
  secures the connection and signs in, sending nothing: `mail server ready` at INFO, or an ERROR
  naming what is wrong (`smtp: connect to ...`, `smtp: auth: the server refused SMTP_USERNAME and
  SMTP_PASSWORD`, an untrusted certificate, no STARTTLS). A mail server that is down does not stop
  the app; the outbox tries each email again until it goes or its tries run out.
- A server that offers neither TLS nor STARTTLS is refused, so a link never crosses the network in
  the clear: on a relay inside a network you trust, `SMTP_ALLOW_PLAINTEXT=true`.

### The inbox

With `MAIL_PROVIDER=inbox` (or unset, in development) nothing is sent: every email and text is kept
whole for the inbox page, `PUBLIC_URL/api/roux/inbox`, which the startup log names in a WARN. It
lists the newest first, each with who it went to, its subject and its first words; click one to read
it whole, links and all, and sign in from it. Its buttons play the provider's part: **Delivered**,
**Bounced** (which suppresses the address, as a real bounce does), **Failed**, and, for a text,
**Reply** (STOP, START, HELP) as from the customer's phone.

`GET /api/roux/inbox/messages?to=<address or number>` is the same as JSON, newest first: what the
end-to-end tests read a sign-in link from ([Testing](testing.md#playwright)).

The inbox shows sign-in links to anyone who can reach the server: use it only with test data.

## Texts

A customer often expects a text, not an email: "Your plumber is on the way", "Your estimate is
ready". An app's texts are written and sent the way its own emails are, from package
`github.com/jwcarman/roux/sms`: one file in the feature's `texts/` folder, one `sms.Define`, one
`Send` from a command. A text has no subject and no HTML, and the number it goes to can say STOP.

```text
internal/estimates/texts/estimate-sent.txt
```

```text
{{.App}}: your estimate {{.Values.Title}} for {{.Values.Total}} is ready: {{.Values.Link}}
```

```go
//go:embed texts
var texts embed.FS

// SentText is what the estimate-sent text says.
type SentText struct {
	Title, Total, Link string
}

var estimateTexted = sms.Define(texts, "estimate-sent", SentText{
	Title: "Estimate 1042", Total: "$1,234.00", Link: "https://example.test/e",
})
```

The file is a `text/template` that reads `.App` and `.Values`; the text is trimmed of the blank
lines around it. `sms.Define` reads `texts/<name>.txt` and renders it with the sample as the server
starts: a missing file, a value the sample doesn't have, or a sample past `sms.MaxLength` (320
characters, two texts' worth, which keeps the cost of each one known) panics, naming the file and
the fix. A text sent with longer values than the sample's still goes, and the log warns.

`Send` sends it, from a command's `Run`:

```go
err := estimateTexted.Send(ctx, tx, s.SMS, customerPhone, about, SentText{...})
```

`tx` is the command's transaction, which `Run` is given; the text reads the opt-outs in it.
`s.SMS` is the app's `*sms.Texter`, `k.SMS` on the Kit, handed to the feature's service when it
mounts, as `k.Mail` is. As for an email, `Send` takes the record it is about (`outbox.About`),
renders the text now and queues it in the transaction, so a refused command sends nothing, and its
status shows in `roux_delivery` beside the email's. The number may be written as people write it: a North American one with its area code
(`614-555-0142`), any other with `+` and its country code (`+44 20 7946 0958`), the numbers the
contract's `phone` kind takes. One no text can go to (not a number, `555-0142` with no area code, or
`020 7946 0958` without its country code) is `sms.ErrNotAPhoneNumber`: refuse naming the person and
the fix, so the owner hears of it now. A `phone` field refuses these already, so it comes only from
a number stored before the rule. `sms.Number(raw)` is that reading, and returns the number in E.164
(`+16145550142`). A
provider that doesn't answer within 30 seconds is tried again later.

**Opt-outs.** A person who replies STOP (or STOPALL, UNSUBSCRIBE, CANCEL, END, QUIT) gets no more
texts, as the carriers require: `Send` to their number returns `sms.ErrOptedOut`, and nothing is
sent. Test for it with `errors.Is` and tell the user what to do instead ("Dana Diaz has asked for
no texts: send by email"). START (or YES, UNSTOP) opts them back in. HELP (or INFO) is answered
"<App>: texts about your work with us. Reply STOP to stop." Any other reply is not kept. The
replies, and each text's delivery status, arrive at `/api/roux/sms/twilio`, which refuses a request
Twilio didn't sign; roux keeps the texts it sent and the opt-outs (`roux_sms_message`,
`roux_sms_opt_out`, the SMS module's migration, `sms.Migration`).

**Consent.** Text only a person who agreed to texts: a phone number may be a landline, and US rules
want consent. An app keeps that as a yes-or-no on the person ("Send texts"), and sends only when it
is set.

### The SMS module

`app.SMSFromEnv(email)` is the module: it sets `k.SMS` before the other modules mount, from the
variables below. The template lists it after the email module, whose outbox it queues in:

```go
texts, err := app.SMSFromEnv(email)
// ...
mods = append(mods, email, texts, members, cqrs.Module{})
```

| Variable | What it is |
| --- | --- |
| `SMS_PROVIDER` | `twilio`, or `inbox` (nothing is sent: each text is kept for [the inbox](#the-inbox)). Unset is the inbox on an `http://` `PUBLIC_URL`. |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` | The Twilio account's, from the Twilio console. |
| `SMS_FROM` | The business's Twilio number, in E.164 (`+16145550100`). |
| `PUBLIC_URL` | Twilio sends replies and delivery status to `PUBLIC_URL/api/roux/sms/twilio`. |

With `SMS_PROVIDER=twilio`, each of the other three is required and stops startup, naming it. An
app deployed behind an `https://` `PUBLIC_URL` that defines any text stops at startup without
`SMS_PROVIDER`, so a real customer's text never goes to the inbox. An app with no texts needs none of
this: behind `https://`, unset `SMS_PROVIDER` is texting off, and the inbox is served only when
`MAIL_PROVIDER=inbox` chose it.

Twilio reports each text's delivery to the same webhook: delivered moves it to `delivered`;
undelivered or failed moves it to `failed`, with Twilio's error code as the reason.

### Sending for real

1. **Register before going live.** US carriers deliver a business's texts only from a registered
   number: register the business and its use (A2P 10DLC) through Twilio, or verify a toll-free
   number. It takes days, and unregistered texts are blocked. It is a step in setting up the
   business, not in the app.
2. Set `SMS_PROVIDER=twilio`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` (a secret: from the
   deployment's secret store) and `SMS_FROM`.
3. In the Twilio console, point the number's incoming messages at
   `PUBLIC_URL/api/roux/sms/twilio` (POST), so STOP reaches the app.

### In tests

`rouxtest.App`'s Kit texts into the inbox: `a.Texts()` returns every text sent so far, oldest first
(`To`, in E.164, and `Body`), once its command committed. `a.TextIn(from, body)` is a reply from a
number, as Twilio delivers it: `a.TextIn("+16145550142", "STOP")`, after which the app's next text
to that number is `sms.ErrOptedOut`. rouxtest reads numbers as US ones. `a.TextDelivered(number)` and
`a.TextFailed(number)` are Twilio's reports ([Testing](testing.md#emails-and-texts)).

## Don't

- Don't send sign-in links or codes from the app's own code: ask roux (the sign-in page, an
  invitation through `users.Service.Invite`).
- Don't put a password or a sign-in token in an email of the app's own. The one token an app's email
  carries is a record's link, from `links.Issue`.
- Don't send an app's email from outside a command, or straight to a provider: `mail.Email.Send`
  queues it in the command's transaction.
- Don't text a number that hasn't agreed to texts, and don't send a text outside a command:
  `sms.Text.Send` queues it in the transaction, as for an email.

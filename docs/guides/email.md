# Email and texts

roux sends the emails that sign-in needs, finished: each names the app, wears its brand colour,
and comes as plain text and as HTML. The app writes none of them, and may reword any of them. The
app's own emails (an estimate sent to a customer) are two template files and one `Send`, in the same
card; a link in one can open a record to its customer with no sign-in. Delivery is SMTP, configured
from the environment. The app's texts are written and sent the same way, one file and one `Send`,
through a provider (Twilio) that the environment names ([Texts](#texts)).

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
err := estimateSent.Send(ctx, s.Mail, customerEmail, SentEmail{...})
```

`s.Mail` is the app's `*mail.Mailer`, `k.Mail` on the Kit, handed to the feature's service when it
mounts, as `k.Pool` is. `Send` renders the email at once (so one that cannot render fails the
command) and delivers it after the command's transaction commits: a refused or failed command sends
nothing, and a slow mail server never holds a command up. An address that is not one is refused; a
failed delivery is logged as an ERROR, and the change stands. Called outside a command it is
`pgdb.ErrNoTransaction`: there is no commit to wait for.

That wait is `pgdb.AfterCommit(ctx, fn)`, which `Send` uses and an app may too, for any work that
must not happen unless the change is kept: `fn` runs once the transaction commits and never if it
rolls back. cqrs gives every command's `Run` the context for it (`pgdb.WithAfterCommit`, which an
app never calls).

Dates and money in an email are the app's to write, as text in `Values`: `money.Money.Format` with
the organization's locale, and a `time.Time`'s `Format("January 2, 2006")`.

In tests, `rouxtest.App`'s Kit sends to an outbox in memory, and `a.Emails()` returns every email
sent so far, oldest first (`To`, `Subject`, `Text`, `HTML`), once its command committed.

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

Every email, sign-in's and the app's own, is a `mail.Message` (`To`, `Subject`, `Text`, `HTML`) handed to
a `mail.Sender`: SMTP in an app, set up from the variables below, and a capture in `rouxtest`. An app
never builds one.

| Variable | What it is |
| --- | --- |
| `SMTP_ADDR` | The mail server, `host:port` (default `localhost:1025`: Mailpit, from `compose.yaml`). On port `465` the connection is TLS from the first byte; on any other port (`587`, the usual one) it is upgraded with STARTTLS. |
| `MAIL_FROM` | The address every email is sent from (default `no-reply@localhost`). |
| `SMTP_USERNAME`, `SMTP_PASSWORD` | The mail server's login (SendGrid, SES, Postmark and the like give one), both or neither. It is sent only over TLS, or to this machine. |
| `SMTP_ALLOW_PLAINTEXT` | `true` to send without STARTTLS to a server off this machine, on a network you trust. Without it, such a server must offer STARTTLS. |
| `EMAIL_RESEND_INTERVAL` | The least time between two emails to one address (default `60s`). |
| `EMAIL_TOKEN_TTL` | How long a link and code stay valid (default `5m`). |
| `PUBLIC_URL` | Where links point: `PUBLIC_URL/signin/link#token=...`; `app.PublicURL()` gives it to the app's own links. |

An email is sent after the change that causes it commits (an invitation stands even if its email
fails, and the answer says whether it went: `linkSent`). Emails accepted a moment before the server
stops still go out: the modules drain them during shutdown.

In development, Mailpit catches every email; read them, and open their links, at
<http://localhost:8025>. The end-to-end tests read the sign-in link from Mailpit's API
([Testing](testing.md#playwright)).

### Sending for real

An email service (Postmark, SendGrid, Mailgun, Amazon SES, Resend and the like) is an SMTP server
too: every one of them offers SMTP beside its own API, and roux speaks SMTP, so a service is four
settings and no code:

```sh
SMTP_ADDR=smtp.postmarkapp.com:587       # the service's SMTP host; 587 (STARTTLS) or 465 (TLS)
SMTP_USERNAME=<the service's SMTP user>   # often an API key or token, per the service's SMTP page
SMTP_PASSWORD=<its SMTP password>         # a secret: from the deployment's secret store
MAIL_FROM=no-reply@yourdomain.com         # an address or domain the service has verified
```

- **Verify the sender first.** A service sends only from an address or domain you have verified
  with it (the DNS records it asks for: SPF, DKIM, and a DMARC policy), and mail from an
  unverified one is refused or lands in spam.
- **Read the startup log.** An `SMTP_ADDR` that is not `host:port`, or a `MAIL_FROM` that is not
  an address, stops startup. Then, without holding startup up, roux connects to the mail server,
  secures the connection and signs in, sending nothing: `mail server ready` at INFO, or an ERROR
  naming what is wrong (`smtp: connect to ...`, `smtp: auth: the server refused SMTP_USERNAME and
  SMTP_PASSWORD`, an untrusted certificate, no STARTTLS). A mail server that is down does not stop
  the app, and the readiness probe does not watch it; an email that fails to send later is logged
  as an ERROR too, while the person is told only to check their email, as for any address.
- A server that offers neither TLS nor STARTTLS is refused, so a link never crosses the network in
  the clear: on a relay inside a network you trust, `SMTP_ALLOW_PLAINTEXT=true`.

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
err := estimateTexted.Send(ctx, tx, s.SMS, customerPhone, SentText{...})
```

`tx` is the command's transaction, which `Run` is given: unlike an email, a text reads the opt-outs
first, in it. `s.SMS` is the app's `*sms.Texter`, `k.SMS` on the Kit, handed to the feature's
service when it mounts, as `k.Mail` is. As for an email, `Send` renders the text now and delivers it after the
command commits, so a refused command sends nothing; a failed delivery is logged as an ERROR, and
the change stands. The number may be written as people write it (`614-555-0142`) or with its
country (`+16145550142`): it is read in the organization's country (`ORG_LOCALE`'s, `en-US` reads
US numbers). One no text can go to (not a number, or `555-0142`, with no area code) is
`sms.ErrNotAPhoneNumber`: refuse naming the person and the fix, so the owner hears of it now.
`sms.Number(raw, region)` is that reading, and returns the number in E.164 (`+16145550142`). A
provider that doesn't answer within 30 seconds is given up on, and the text logged as not sent.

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
variables below. The template lists it after the email module, whose mail server it uses in
development:

```go
texts, err := app.SMSFromEnv(email)
// ...
mods = append(mods, email, texts, members, cqrs.Module{})
```

| Variable | What it is |
| --- | --- |
| `SMS_PROVIDER` | `twilio`, or unset: in development each text goes to Mailpit, as an email. |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` | The Twilio account's, from the Twilio console. |
| `SMS_FROM` | The business's Twilio number, in E.164 (`+16145550100`). |
| `ORG_LOCALE` | Its country is where a number written without `+` is read. |
| `PUBLIC_URL` | Twilio sends replies and delivery status to `PUBLIC_URL/api/roux/sms/twilio`. |

With `SMS_PROVIDER=twilio`, each of the other three is required and stops startup, naming it. An
app deployed behind an `https://` `PUBLIC_URL` that defines any text stops at startup without
`SMS_PROVIDER`, so a real customer's text never goes to Mailpit. An app with no texts needs none of
this.

In development, Mailpit (<http://localhost:8025>) shows each text as an email to
`<number>@sms.localhost` (`16145550142@sms.localhost`), its subject `Text: ` and the text's start;
the end-to-end tests read a texted link from Mailpit's API as they read an email's.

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

`rouxtest.App`'s Kit texts into memory: `a.Texts()` returns every text sent so far, oldest first
(`To`, in E.164, and `Body`), once its command committed. `a.TextIn(from, body)` is a reply from a
number, as Twilio delivers it: `a.TextIn("+16145550142", "STOP")`, after which the app's next text
to that number is `sms.ErrOptedOut`. rouxtest reads numbers as US ones.

Below the Kit, a text is an `sms.Message` (`To`, `Body`) handed to an `sms.Sender`, the provider; a
`Texter` holds the provider and the database. An app never builds either.

## Don't

- Don't send sign-in links or codes from the app's own code: ask roux (the sign-in page, an
  invitation through `users.Service.Invite`).
- Don't put a password or a sign-in token in an email of the app's own. The one token an app's email
  carries is a record's link, from `links.Issue`.
- Don't send an app's email from outside a command, or straight through SMTP: `mail.Email.Send`
  waits for the commit.
- Don't text a number that hasn't agreed to texts, and don't send a text outside a command:
  `sms.Text.Send` waits for the commit, as for an email.

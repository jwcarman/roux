# Email and texts

roux sends the emails sign-in needs, finished: each names the app, uses its brand colour, and comes
as plain text and HTML. The app writes none of them; it may reword any by overriding its templates.
The app's own emails (an estimate to a customer) are `mail.Define` and `Send`; a link in one can
open a record to its customer, no sign-in (`links`). Delivery is SMTP, set by the environment. The
app's texts are the same shape: `sms.Define` and `Send`, through Twilio (Mailpit in development).

## Rules

- Don't send sign-in links or codes from the app's own code: ask roux (the sign-in page; an
  invitation through `POST /api/roux/users/invitations` or `users.Service.Invite`).
- Never put a password or a sign-in token in an email of the app's own. The one token it carries is
  a record's link, from `links.Issue`.
- An app's own email is `mail.Define` plus `Send` from a command's `Run`; never SMTP by hand, never
  outside a command (`pgdb.ErrNoTransaction`).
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

- Settings: `SMTP_ADDR` (default `localhost:1025`, Mailpit; port `465` is TLS from the first byte,
  any other is upgraded with STARTTLS), `MAIL_FROM` (default
  `no-reply@localhost`), `SMTP_USERNAME` and `SMTP_PASSWORD` (the server's login, both or neither),
  `SMTP_ALLOW_PLAINTEXT` (`true` to send without STARTTLS to a server off
  this machine), `EMAIL_RESEND_INTERVAL` (`60s`), `EMAIL_TOKEN_TTL` (`5m`), `PUBLIC_URL` (links
  point to `PUBLIC_URL/signin/link#token=...`).
- An email service (Postmark, SendGrid, Mailgun, SES, Resend) is used through its SMTP endpoint:
  `SMTP_ADDR=<its host>:587`, its SMTP login in `SMTP_USERNAME`/`SMTP_PASSWORD`, and a `MAIL_FROM`
  the service has verified. No code, and no sender of the app's own.
- The app's name is `APP_NAME`, or the owner's saved theme's; the colour is the theme's brand
  colour.
- Delivery is package `github.com/jwcarman/roux/mail`'s: `mail.Message` (`To`, `Subject`, `Text`, `HTML`)
  goes out through a `mail.Sender` (`Send(ctx, m)`), SMTP in an app and a capture in `rouxtest`.
  `app.EmailLinkFromEnv(appName, emails)` builds it from the environment (sign-in's
  `emaillink.Config.Templates` is the app's wording); an app rarely names these.
- An email goes after the change that causes it commits: an invitation stands even if its email
  fails, and the answer says so (`linkSent`). Emails accepted just before shutdown still go out.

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
- Send from the command's `Run`: `estimateSent.Send(ctx, s.Mail, address, SentEmail{...})`.
  `s.Mail` is the service's `*mail.Mailer`, set from `k.Mail` when the module mounts (and in tests
  from `a.Kit().Mail`). It renders now and delivers after the commit (`pgdb.AfterCommit`): a
  refused command sends nothing. A failed delivery is logged; the change stands.
- `pgdb.AfterCommit(ctx, fn)` runs `fn` after the command commits, never on rollback; outside a
  command it is `pgdb.ErrNoTransaction`. `pgdb.WithAfterCommit` is cqrs's, not the app's.
- Dates and money are text in `Values`: `money.Money.Format(locale)`, `t.Format("January 2, 2006")`.
- Tests: `a.Emails()` (`rouxtest`) is every email sent, oldest first (`To`, `Subject`, `Text`,
  `HTML`).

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
- Send from the command's `Run`: `estimateTexted.Send(ctx, tx, s.SMS, phone, SentText{...})` (`tx`, the
  command's transaction: the opt-outs are read in it). `s.SMS` is the
  service's `*sms.Texter`, set from `k.SMS` when the module mounts (in tests `a.Kit().SMS`). Renders
  now, delivers after the commit; a failed delivery is logged, the change stands. The number is read
  in `ORG_LOCALE`'s country (`614-555-0142` or `+16145550142`); not a number, or one with no area
  code (`555-0142`), is `sms.ErrNotAPhoneNumber`: refuse naming the person and the fix.
  `sms.Number(raw, region)` returns E.164 (`+16145550142`).
- Opt-outs: a reply STOP (STOPALL, UNSUBSCRIBE, CANCEL, END, QUIT) makes `Send` to that number
  `sms.ErrOptedOut` (`errors.Is`), nothing sent; START (YES, UNSTOP) opts back in; HELP (INFO) is
  answered with the app's name and "Reply STOP to stop". Other replies are dropped. They arrive at
  `/api/roux/sms/twilio`, signed by Twilio (unsigned is a 403). Tables: `roux_sms_message`,
  `roux_sms_opt_out` (`sms.Migration`, the module's).
- Module: `app.SMSFromEnv(email)`, listed after the email module:
  `mods = append(mods, email, texts, members, cqrs.Module{})`. It sets `k.SMS` before other modules
  mount. Settings: `SMS_PROVIDER` (`twilio`, or unset: Mailpit), `TWILIO_ACCOUNT_SID`,
  `TWILIO_AUTH_TOKEN`, `SMS_FROM` (the Twilio number, E.164), `ORG_LOCALE`, `PUBLIC_URL` (Twilio posts
  to `PUBLIC_URL/api/roux/sms/twilio`). Each Twilio setting missing stops startup, naming it; an app on
  an `https://` `PUBLIC_URL` that defines a text stops without `SMS_PROVIDER`.
- Development: Mailpit shows each text as an email to `16145550142@sms.localhost`, subject `Text: ...`;
  e2e reads texted links from Mailpit's API.
- Going live: register the business's number (A2P 10DLC through Twilio, or a verified toll-free
  number) before sending: carriers block unregistered texts. Point the number's incoming messages at
  `PUBLIC_URL/api/roux/sms/twilio` (POST).
- Tests: `a.Texts()` (`rouxtest`) is every text sent, oldest first (`To` in E.164, `Body`);
  `a.TextIn("+16145550142", "STOP")` is a reply as Twilio delivers it. rouxtest reads numbers as US.
- Below the Kit: an `sms.Message` (`To`, `Body`) goes through an `sms.Sender` (the provider); a
  `Texter` holds it and the database. An app never builds one.

## Emailed links (package `github.com/jwcarman/roux/links`)

- `links.Issue(ctx, tx, now, kind, id)` returns the record's new token and kills its earlier link
  (sending again). Call it in the sending command; the email's link is
  `app.PublicURL() + "/customer/<kind>/" + token`.
- `links.Revoke(ctx, tx, now, kind, id)` when the record no longer stands (an invoice voided).
- `links.Open` and `links.Link` (`Kind`, `Subject`) are what cqrs uses for a `"link"` endpoint
  (`cqrs.md`, "Emailed links"); the app's handler just receives the `links.Link`.
- Table `roux_link` (cqrs's module brings it): `kind`, `subject`, `first_viewed_at`. Left join it to
  show the owner "Viewed by customer".
- The page: `routes/customer.tsx` draws `PublicFrame` (`appName`, `logo`; `app-setup.md`), and
  `routes/customer/estimate.$token.tsx` a `Surface` whose binding sends `param("token")`. A 410
  shows "This link no longer works", no Retry.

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

In development, Mailpit (<http://localhost:8025>) shows every email; the Playwright suite reads the
sign-in link from Mailpit's API.

## Pitfalls

- `CODE_SECRET` is required: without it the app does not start.
- An `SMTP_ADDR` that is not `host:port`, or a `MAIL_FROM` that is not an address, stops startup.
- At startup roux checks the mail server in the background (connect, TLS, sign in; nothing sent):
  `mail server ready` at INFO, or an ERROR naming the cause. A failed send is an ERROR too. Read
  the log after changing mail settings; the sign-in page never says the mail failed.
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

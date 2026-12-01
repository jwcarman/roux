# Texting: roux sends texts the way it sends email

## Intent

A plumbing customer expects a text, not an email: "Your plumber is on the way, arriving 2:00–2:30", "Your
estimate is ready: <link>". The plumbers live on their phones. Texting is a key capability for the small
businesses roux serves, and it is the first capability with no common protocol: SMTP works with every mail
provider, but every SMS provider has its own API. So roux gets an interface with a provider behind it. Mail
gets the same shape while we're here, so the library reads as one design: an agent who has sent an email
can send a text without learning anything new.

## Goals

- An app sends a text exactly as it sends an email: a message defined from a file in the feature's folder,
  sent in the command's transaction, delivered after the commit.
- Mail and texts have the same structure: a `Sender` interface in the channel's own package, providers
  behind it, a capture for tests, a way to see what was sent in development.
- Twilio is the first SMS provider, chosen and configured per environment.
- A customer who texts STOP gets no more texts, as the carriers require.
- Northside texts its customers: estimate and invoice links, and the plumber's "on my way".

## Non-goals

- **Signing in by text.** Inviting a plumber by phone and a phone credential change roux's identity model
  (`users`, `authn`), which is built around email. *call:* it gets its own round right after this one, as
  `smslink`; this round only leaves room for it.
- **Two-way conversations.** Customer replies other than STOP, START and HELP are not stored or shown. *call:*
  a conversation thread on a customer is the next texting round, once sending is proven.
- More providers (Telnyx, Vonage), MMS (photos), bulk or marketing texts, scheduled reminders.
- Carrier registration (A2P 10DLC, toll-free verification): the business registers through its provider
  before going live; that's a step in setting up a client, not in the app.

## Anti-goals

- A false symmetry: no subject on a text, no HTML layout, no replies added to mail to match texts.
- Anything that lets an app text a number that has opted out.
- A Twilio SDK as a dependency: the provider is a few REST calls over `net/http`.

## Approaches

- **Same shape, one package per channel** (chosen by James): `mail` and `sms` each have `Define`, `Send`, a
  `Sender` interface and providers. Each package says what is particular to its channel.
- A single `notify` package over both channels: the app says "tell the customer" and roux picks a channel.
  It hides real differences (a subject, length, opt-out) and decides a business's preference for it.
- Texts only, mail left alone: quicker, but mail's provider interface would stay as `emaillink.Sender` in
  the sign-in package, and the two channels would look unrelated.

## Design

### Mail moves out of sign-in

`emaillink.Message`, `emaillink.Sender`, `emaillink.SenderFunc` and `emaillink.SMTPSender` move to `mail` as
`mail.Message`, `mail.Sender`, `mail.SenderFunc` and `mail.SMTP`. `emaillink` sends its sign-in link through
`mail`, like any feature. Apps never name these (`app.EmailLink` wires them), so no app code changes; the
upgrading guide still lists the move. SMTP stays mail's only provider.

### The `sms` package

Its app-facing names mirror `mail`'s:

| | Mail | Texts |
|---|---|---|
| The message | `mail.Define(files, name, sample)` → `mail.Email[V]` | `sms.Define(files, name, sample)` → `sms.Text[V]` |
| Its file | `emails/<name>.subject.txt`, `emails/<name>.txt` | `texts/<name>.txt` |
| Sending | `email.Send(ctx, k.Mail, to, values)` | `text.Send(ctx, k.SMS, to, values)` |
| Provider interface | `mail.Sender` | `sms.Sender` |
| Providers | `mail.SMTP` | `sms.Twilio` |
| Tests | `a.Emails()` | `a.Texts()` |

- **`Define`** renders the sample at startup, as mail does. It panics, naming the fix, when the file is
  missing, a value is missing, or the sample renders past 320 characters (two SMS segments). *call:* that
  limit keeps texts to one or two segments, which keeps the cost predictable.
- **`Send`** takes a number in E.164 (`+16145550142`). A malformed number is an error naming the format.
  Rendering happens now; delivery happens after the commit (`pgdb.AfterCommit`), as for mail, so a rollback
  sends nothing. A number that has opted out is not sent to; `Send` returns `sms.ErrOptedOut`, so the app
  can say so ("Dana Diaz has asked for no texts: send by email").
- **The provider** is set by `SMS_PROVIDER` (`twilio`). `sms.Twilio` reads `TWILIO_ACCOUNT_SID`,
  `TWILIO_AUTH_TOKEN` and `SMS_FROM` (the business's number, in E.164). Each missing or malformed setting
  stops startup, naming it, as `SMTP_ADDR` does. An app with no texts defined needs no settings.
- **Development and e2e:** *call:* with no `SMS_PROVIDER`, `make dev` and `e2e/run.sh` deliver each text as
  an email to Mailpit, addressed `+16145550142@sms.localhost`, its subject the first words of the text. That
  needs no new screen, and the e2e helpers that read Mailpit read texts too. A deployed app without
  `SMS_PROVIDER` refuses to start if any text is defined, so production never falls back to Mailpit.
- **Coming back:** one endpoint per provider, `/api/roux/sms/twilio`, checks Twilio's signature (a bad one
  is a 403) and turns what arrives into roux's terms. It handles two kinds of message:
  - Delivery status is recorded against the message.
  - STOP, START and HELP update `roux_sms_opt_out` (the number, when, and the word). HELP is answered with
    the business's name and "Reply STOP to stop". Any other reply is acknowledged and dropped (see
    non-goals).
- **Tables** (`sms.Migration`): `roux_sms_message` (the provider's id, to, the rendered text, when it was
  sent, its status) and `roux_sms_opt_out`.
- **Tests:** `rouxtest` captures texts like emails: `a.Texts()` returns what was sent, and `a.TextIn(from,
  body)` simulates a reply (STOP), so an app's test can prove an opted-out customer isn't texted. The
  Twilio provider is tested against an `httptest` server: its request, its signature check and its errors.

### The contract

The `phone` kind gives the handler E.164, so a number from a form reaches `Send` ready. *call:* a number
typed without a country code (`614-555-0142`) is read in the organization's country, as the browser's
locale already reads money; anything that isn't a phone number stays a field error.

### Northside

- **Customer:** a "Send texts" checkbox (consent) beside the phone number. *call:* texts go only to customers
  marked so, since a phone may be a landline and US rules want consent.
- **Estimate and invoice:** sending emails the link as today, and also texts it when the customer takes
  texts. A customer with neither email nor texts is refused, naming both ways.
- **"On my way":** a button on the plumber's Today job texts the customer "<plumber> from Northside
  Plumbing is on the way, arriving about 2:15". *call:* the arrival is now plus a drive the plumber picks
  (15, 30 or 45 minutes); no maps this round.
- Tests, e2e (the customer accepts from the texted link, read from Mailpit) and FINDINGS round 6.

### Docs

`docs/guides/email.md` becomes "Email and texts" (one guide, two channels, the same steps), with a skill
reference to match. CHANGELOG and upgrading list the mail move and the new settings. `check-guides` adds
`sms`.

## Left to the builder

Error wording, the Go names inside the packages, how status is stored, the order of the work.

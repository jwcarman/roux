# The container owns assembly

Status: parked, to revisit (2026-11-30). A draft kept for the record; the catalog comes first. Not approved: reread and decide before building any of it.

## Why

roux is the container a business app runs inside. It offers **capabilities** (sign-in, mail, the team, the
organization) through **providers** (sign-in by email link, passkeys, API keys, OIDC, JWT). Whoever runs the app
decides which providers are on, and with which settings, in each environment: Fabio for his builders
(the interactive designer, preview/acceptance, production), the person at the terminal for a Claude Code prototype.

Today that decision is code inside every app. `cmd/server/modules.go` (83 lines in the template and in Roux The Day)
calls `app.EmailLinkFromEnv`, `UsersFromEnv`, `PasskeysFromEnv`, `APIKeysFromEnv`, `OIDCFromEnv` and `JWTFromEnv`,
skips the nil ones, and hands the list to `app.Main`. The settings are about 30 environment variables, each read
deep inside roux (`PUBLIC_URL`, `CODE_SECRET`, `SMTP_*`, `PASSKEYS`, `PASSKEY_*`, `API_KEY_*`, `JWT_*`, `OIDC_*`,
`INVITABLE_ROLES`, `ORG_*`, `OWNER_*`, `EMAIL_*`). Nothing shows what an environment runs with short of
knowing every variable, and an environment can't be refused for running the wrong thing.

The aim, judged from the builder's side and the operator's:

- **The builder** writes their four files (contract, Go handlers, surface JSON, binding) and a one-line `main`.
  Turning sign-in providers on is not their job and not in their files.
- **The operator** (Fabio, or `make dev` for a prototype) hands the app one **assembly file** saying what is on,
  per environment. Starting the app checks it and refuses, saying what to fix, when it is incomplete or wrong
  for its environment.
- **The app never knows its environment.** Only roux reads the assembly's environment kind.

The designer runs the same container image as production, started with its own assembly, so an assembly read
once at start is enough: nothing switches while the app runs.

## Goals

- An app's `main` names only the app's own parts. The template's and Roux The Day's `modules.go` lose every
  stock-module line.
- One assembly file, JSON, describes an environment: its kind, the public URL, and each capability's
  providers with their settings. A provider listed is on; one not listed is off.
- Secrets are never written in an assembly: any string may be `${NAME}`, read from the environment (as the
  OIDC providers file does today), so an assembly is safe to commit and to show in a designer.
- Starting refuses an assembly that is malformed, refers to an unset variable, lacks a required capability, or
  turns on a provider its environment kind does not allow, naming the field and the fix.
- roux publishes the assembly's JSON Schema and a command that checks a file without starting the app
  (`go tool roux assembly check <file>`), so Fabio can validate an assembly before he starts a container.

## Non-goals

- **No needs declaration yet.** Every roux app today needs the same capabilities (sign-in by email link,
  mail, the team, the organization), so there is nothing for an app to declare. The first capability an
  app may go without (file storage, payments) brings the declaration with it. The assembly format leaves room:
  capabilities are top-level keys.
- **No switching at runtime.** An assembly is read once at start.
- **No new capabilities or providers in this work** beyond what roux has today, except as decided under
  "Open questions" for the test-user sign-in.
- **Not splitting roux into libraries.** This changes where wiring lives, not the module layout.
- **No compatibility path.** The `*FromEnv` constructors, `Config.Modules` and the settings variables go away
  (pre-1.0; the upgrading guide says what replaces each).

## Anti-goals

- An assembly that fails quietly: a misspelled key, an unknown provider, or a provider left half set up must
  stop the start, never be ignored.
- A second way to set the same thing: once a setting is in the assembly, its environment variable is gone.
- The app's code branching on the environment.

## Constraints

- roux's design rules: one way, the wrong way fails loudly, errors say what to do, small surface, every exported
  name documented in the guides and the skill (`check-guides.mjs`), examples built by `check-recipe.sh`.
- Go stays the runtime; the app stays its own binary.
- Guides and skill change together. Roux The Day and the template both move in this work.
- Gates as in CLAUDE.md, web and Go.

## Approaches considered

1. **The container owns assembly (picked).** The app hands roux its own parts; roux builds the capability
   modules from an assembly file. It removes a file builders should not own and gives operators the one hook
   they need per environment.
2. **Close the screen gaps first** (route params, CheckBox, pick-several, confirm, details, a users screen). The
   most direct gain for builders, but feature work, not modularity. Next, after this.
3. **roux-web's internal boundaries** (a layer rule, components declaring their own ports, `dates` not fetching
   the organization). Mostly helps maintainers. Folded into the other two where they touch it.

## The design

### What the app writes

```go
func main() {
	app.Main(app.Config{
		Name: "roux-the-day", DisplayName: "Roux The Day", Look: spa.Friendly, Frontend: web.Dist,
		Emails:  emails,                                      // the app's wording for roux's emails (cmd/server/emails)
		Modules: []app.Module{&appRoles{}, cqrs.Module{}, items.Module{}},
	})
}
```

- `Config.Modules` becomes a plain list of the app's own modules. The `func(k *Kit) ([]Module, error)` form goes:
  a module that needs the kit gets it in `Mount`.
- `Config.Emails fs.FS` replaces the argument `EmailLinkFromEnv` took.
- A Config module whose name is one of roux's capability modules (`email-link`, `users`, ...) is refused at
  start: roux adds those itself.
- The exported `EmailLink`, `Passkeys`, `APIKeys`, `JWT`, `OIDC` and `Users` module types and their `*FromEnv`
  constructors stop being exported: apps never build them.

### The assembly file

The operator names it with `ROUX_ASSEMBLY` (a path). There is no default: unset, the app refuses to start and
says to set it, naming the template's development assembly as an example.

```json
{
  "$schema": "https://jwcarman.github.io/roux/assembly/v1.json",
  "environment": "production",
  "publicUrl": "https://planner.example.com",
  "signIn": {
    "emailLink": { "codeSecret": "${CODE_SECRET}", "tokenTtl": "5m", "resendInterval": "60s" },
    "passkeys": { "relyingParty": "example.com", "origins": [] },
    "apiKeys": { "prefix": "rtd_", "header": "X-API-Key", "maxLifetime": "2160h" },
    "oidc": {
      "providers": [
        { "kind": "oidc", "id": "google", "name": "Google", "issuer": "https://accounts.google.com",
          "clientId": "${GOOGLE_CLIENT_ID}", "clientSecret": "${GOOGLE_CLIENT_SECRET}",
          "signUp": { "claim": "hd", "values": ["example.com"] } }
      ],
      "signUpRole": "USER", "successUrl": "/", "failureUrl": "/signin"
    },
    "jwt": { "issuer": "https://auth.example.com/", "audiences": ["planner"] }
  },
  "mail": {
    "smtp": { "addr": "smtp.example.com:587", "from": "planner@example.com",
              "username": "${SMTP_USERNAME}", "password": "${SMTP_PASSWORD}" }
  },
  "team": {
    "owner": { "email": "${OWNER_EMAIL}", "name": "${OWNER_NAME}" },
    "invitableRoles": ["USER"]
  },
  "organization": { "timeZone": "America/New_York", "locale": "en-US", "currency": "USD", "weekStart": "Monday" }
}
```

- **Keys** are the capability (`signIn`, `mail`, `team`, `organization`) and, inside one, its providers. A
  provider present is on, absent is off; `{}` turns one on with its defaults. Today's defaults keep their values
  (token TTL 5m, resend 60s, API key prefix `roux_`, header `X-API-Key`, max lifetime 365 days, locale `en-US`,
  time zone UTC, invitable roles `USER`, week start from the locale's region).
- **What it covers** is every setting that says what the app runs with: the ones `modules.go`'s constructors,
  `SecureCookies` and `Users.Mount`/`Start` read today, and `PUBLIC_URL`. `COOKIE_SECURE` becomes
  `"cookieSecure"` beside `publicUrl`, with today's rule (follows the URL's scheme; plain HTTP off this machine
  refused unless set `false`). OIDC's providers move inline; `OIDC_PROVIDERS_FILE` goes.
- **What stays in the environment** is process plumbing that platforms set by their own standards and that says
  nothing about what the app offers: `DATABASE_URL` (and service bindings, `SERVICE_BINDING_ROOT`), `ADDR`,
  `LOG_FORMAT`, `SHUTDOWN_DELAY`, `FRONTEND_DIR`, `OTEL_*`, `TRACE_TRUST_INBOUND`, `APP_NAME`. Service bindings
  keep filling `SMTP_*` variables, which an assembly reads as `${SMTP_ADDR}` and so on.
- **`${NAME}`** may stand for any whole string value. It is read after `.env` and service bindings are
  applied (`app.LoadEnv`). An unset or empty variable stops the start, naming the field and the variable.
- **Unknown keys are refused** (a misspelling is never ignored), as are wrong types, malformed durations, an
  unknown time zone, locale, currency or day.
- **Required:** `environment`, `publicUrl`, `signIn.emailLink` (every other way in builds on it, and the team
  needs it), `mail` with one provider, `team`. `organization` may be left out (UTC, en-US).

### Environment kinds

`environment` is one of `development`, `designer`, `preview`, `production`.

- Each provider declares the kinds it may run in. Every provider roux has today may run in all four.
- Rules that exist today become rules of a kind, so they're stated once and checked at start:
  - `production` refuses a `codeSecret` that is make dev's or the e2e's (today: refused behind an https
    `PUBLIC_URL`), and refuses `cookieSecure: false`.
  - `production` and `preview` refuse an `http://` `publicUrl` off this machine (today's `SecureCookies` rule).
- The app's code can't read the kind: it isn't on `Kit` or anywhere exported. roux logs it at start.

### What starting does

`app.Main`: `LoadEnv`, read and check `ROUX_ASSEMBLY`, build the capability modules from it, add the app's
`Config.Modules`, `Assemble` as today. The log line at start names the environment and what is on
("assembled for preview: sign-in by email link, passkeys, API keys; mail by SMTP smtp.example.com:587"), never a
secret.

### Where the code lives

- A new package `assembly` (repo root): the Go types, `Parse(r io.Reader, getenv func(string) (string, bool))
  (Assembly, error)`, the checks, and the schema, generated from the types and checked by a test that it matches
  the published file (as the catalog's document is).
- `app` builds the modules from an `assembly.Assembly`; `app.Run` takes one (`Run(ctx, cfg, asm)`), so tests and
  a program that runs the app without `Main` pass one directly.
- `go tool roux assembly check <file>` runs `Parse` with the process environment and prints each problem.

### Template, Roux The Day, scripts

- `deploy/assembly.dev.json` (`development`, Mailpit, every provider on as `make dev` has them today, Keycloak
  OIDC off) and `deploy/assembly.e2e.json` (`development`, the e2e's settings). `scripts/dev.sh`, `e2e/run.sh` and
  `compose.yaml`'s app service set `ROUX_ASSEMBLY`; their per-setting variables go, except the secrets the
  assemblies refer to (`CODE_SECRET`, `OWNER_EMAIL`, `OWNER_NAME`), which keep their defaults.
- `deploy/oidc-providers.dev.json` folds into a second development assembly with Keycloak on
  (`deploy/assembly.oidc.json`), used by the oidc compose profile.
- `cmd/server/modules.go` shrinks to the app's own modules, `appRoles` and `permissions()`; or folds into
  `main.go` (builder's call).

### Docs and skill

The guides that name the variables or `modules.go` (getting-started, features, email, users, roles, errors, cqrs,
upgrading, telemetry where it lists variables) and the skill's matching references change together. A new
guide, `docs/guides/assembly.md`, is the full reference of the file; the skill gets a reference for it. The
upgrading guide maps each removed variable and constructor to its assembly field.

## Calls made after the builder check

- **The owner stays both-or-neither, optional.** `team.owner` may be left out, as `OWNER_EMAIL`/`OWNER_NAME`
  may today; with none, the start still checks the database for an active owner (`authz.EnsureAdmin`) and
  refuses without one. `assembly check` can't see the database, so it checks only the file; that gap is fine
  because a second environment on an existing database must not need an owner.
- **Every setting variable keeps a field**; none are dropped. The sketch is not complete: `mail.smtp` also has
  `allowPlaintext`; `passkeys` has `relyingParty`, `origins`; `apiKeys` `prefix`, `header`, `maxLifetime`;
  `jwt` `issuer`, `audiences`, `jwksUrl`; `emailLink` `codeSecret`, `tokenTtl`, `resendInterval`; `team`
  `owner`, `invitableRoles`; `oidc` `providers`, `signUpRole`, `successUrl`, `failureUrl`, `linkUrl`. `PASSKEYS`
  and `API_KEYS` (on/off) become the provider being listed or not.
- **Mail is a capability with one provider, `smtp`.** `mail.smtp` builds the sender; the email-link provider
  takes the mail capability, as it owns the SMTP sender today. The provider shape is built now, so a second
  mail provider later is an added key, not a reshape.
- **make dev's and the e2e's secrets stay constants in roux**, and the production check runs on the resolved
  value, after `${...}` is read.
- **The check command** ships as `go tool roux assembly check`: the template's and Roux The Day's `go.mod`
  already list `roux` under `tool` (for `go tool roux generate`).
- **The schema** is published with the docs site, at `docs/assembly/v1.json` (served at the `$schema` URL).
  `Parse` accepts a `$schema` key and ignores its value.
- **Build order is roux's, fixed:** mail, email link, the other sign-in providers, users (which mounts first, as
  today), then the app's modules in its order.
- **Tests build an `assembly.Assembly` in Go.** `rouxtest` gains a minimal development assembly helper if any
  test helper needs one; the parsing tests use JSON fixtures.

## Sign in as this person

"Sign in as this person" is one of sign-in's providers (James, 2026-11-30): `signIn.signInAs`, beside
`emailLink`, `passkeys` and the rest, allowed in `development`, `designer` and `preview` and refused in
`production`. It is the first provider limited by environment kind, and the reason kinds exist.

This work reserves the key and builds the kind rule so that `signInAs` in a `production` assembly is refused
with a test. Until it's built, listing it in any other kind is refused too, saying it isn't available
yet. Building the provider itself (the sign-in screen's change, whom it lists, how they get there) is
the next project, with its own design (my call: it keeps this work about moving wiring out of apps).

## Left to the builder

- Field names inside each provider, where this document's sketch and the existing variable names disagree,
  following roux's naming rules.
- Whether `modules.go` stays as a file for the app's own modules or folds into `main.go`.
- How the schema is generated from the Go types.
- The exact wording of each refusal, in roux's "cause and fix" style.

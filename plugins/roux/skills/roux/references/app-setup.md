# App setup: a new app, settings, the root, the shell

For a new app, the wiring, the shell (theme, sign-in, navigation, CSP) and the session. A template
app already has all of it; read this when changing it.

## Contents

- Rules — versions, modules, settings
- Steps: a new app — `npm create @jwcarman/roux-app`, first run
- Names: the server — `cmd/server/main.go`, modules, the kit
- Names: settings (environment variables) — every `ORG_*`, mail and secret setting
- Names: the app root (`main.tsx`) — loading the organization, providers, router
- Names: the shell — the served page, CSP, theme, navigation, guards
- Check — how to know it is done
- Pitfalls — what goes wrong, and the fix

## Rules

- **Versions:** SKILL.md names the release this skill covers and how to tell the app's. roux 0.3.0
  and earlier were Spring Boot: nothing here applies to them.
- One stack: Go 1.27, `net/http`, pgx v5, PostgreSQL 17 with SQL migrations, React 19, Chakra UI
  v3, TanStack Router/Query/Form/Table, Zod 4, Vitest + MSW, Playwright.
- The SPA and the API share one origin (one binary, or edge routing). Separate origins are not
  supported.
- Import roux-web only from subpaths: `/problem`, `/api`, `/paging`, `/table`, `/feedback`, `/form`,
  `/dates`, `/theme`, `/auth`, `/signin`, `/session`, `/navigation`, `/money`, `/activity`,
  `/organization`, `/users`, `/testing`. No root import, nothing from its source.
- Settings are environment variables; secrets (`CODE_SECRET`) never go in the repository.
- Never write the theme, nonce or title into `index.html`, mount `ChakraProvider` or an Emotion
  `CacheProvider`, or hand-write sign-in calls.

## Steps: a new app

1. `npm create @jwcarman/roux-app team-planner` (Node 20+): the directory, the Go module and the npm
   name.
2. `make dev`: PostgreSQL, then the server under air (rebuilt and
   restarted when Go, a migration or an email template changes; a failed build prints the error) and
   Vite together, with development settings (owner `owner@example.com`; each setting gives way to the
   environment; emails and texts go to the inbox, <http://localhost:5173/api/roux/inbox>, not out).
   Open <http://localhost:5173>, the only address in development: Vite serves the pages
   (reloading as you edit) and passes `/api` to the server, which has `PUBLIC_URL` set to it, so
   sign-in links, passkeys and cookies work there. Do not run `npm run dev` yourself. One Ctrl-C
   stops both; if either exits, the other is stopped and `make dev` fails.
3. Sign in as the owner with the link from the inbox.
4. Add features with `feature.md`.

`make check` runs gofmt, `go vet`, golangci-lint (the Makefile's pinned version, downloaded once per machine, checked against its pinned SHA-256, into Go's bin directory) and the Go tests; `make e2e` the Playwright suite (after `make services`, or with the services' addresses: screen-tests.md); `make verify` all of them, front end included; `make build` the one-file binary
with the front end inside; `make image` the container image; `make up` that image beside Postgres (emails in the inbox) at
<http://localhost:8080>, the app as deployed (`make down` stops it; not while `make dev` runs: both use port 8080); `make db-reset`
drops and recreates the dev database (`app`), its data gone. `npm run lint`/`format` install
`frontend/lint-tools` when it is missing.

## Names: the server

- `cmd/server/main.go`: `app.Main(app.Config{Name, AppJSON: appjson.AppJSON, Frontend: frontend.Dist, Modules: modules})`;
  `appjson` is the module root's package (`appjson "roux-app"`), `app.gen.go`, from `app.json`
  (`app-json.md`).
- `cmd/server/modules.go`: `modules(k *app.Kit) ([]app.Module, error)`, roux's modules then the
  app's. `k.Roles` is `app.json`'s roles.
- Stock modules (the optional ones nil when turned off): `app.EmailLinkFromEnv(appName, emails)` (needs
  `CODE_SECRET`; `emails` is `cmd/server/emails`, `email.md`), `app.SMSFromEnv(email)` (texts, `email.md`), `app.UsersFromEnv(email)`, `app.PasskeysFromEnv(appName, email)`
  (on unless `PASSKEYS=false`), `app.APIKeysFromEnv(email)`, `app.OIDCFromEnv(email, members)`
  (`OIDC_PROVIDERS_FILE`), `app.JWTFromEnv(email)` (`JWT_ISSUER`).
- A module is any type with `Name() string`, plus what it needs:
  - `app.Migrator`: `Migrations() []pgdb.Migration`;
  - `app.Mounter`: `Mount(ctx, k) error`, its routes;
  - `app.Starter`: `Start(ctx, k) error`, after every module mounted (`list.Check`);
  - `app.Drainer`: `Drain()`, work to finish before exit;
  - `app.SignInProvider`: a way of signing in (roux's own modules).
- `app.Kit`: `Pool`, `AppName`, `Mux`, `Organization` (a func; the users module points it at the
  `ORG_*` settings before any other module mounts; UTC and `en-US` in an app without it), and the route methods `Handle`,
  `HandleSignedIn`, `HandlePublic`.
- `pgdb.Migration{Name, FS, Dir, After}`; `pgdb.Migrate` keeps checksums in `schema_history`.
  `pgdb.Connect(ctx, url)` is how `app.Main` opens the pool. `app.Getenv(key, fallback)` reads a
  setting with a default, for a module's own setting.

## Names: settings (environment variables)

| Variable | Notes |
| --- | --- |
| `DATABASE_URL` | PostgreSQL; required |
| `ADDR`, `PUBLIC_URL`, `COOKIE_SECURE` | where it listens (`:8080`), where browsers reach it (links point here; `https://` makes cookies Secure) |
| `APP_NAME` | the app's name, instead of `app.json`'s `name` |
| `CODE_SECRET` | ≥ 32 random characters, the same on every instance; required. Under about 128 bits (length × log2 of the character kinds used) logs a WARN: make one with `openssl rand -base64 32`. `make dev`'s secret is refused when `PUBLIC_URL` starts with `https://` |
| `SMTP_ADDR`, `MAIL_FROM`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_ALLOW_PLAINTEXT`, `EMAIL_RESEND_INTERVAL`, `EMAIL_TOKEN_TTL` | email (`email.md`) |
| `SUPERADMIN_EMAIL`, `SUPERADMIN_NAME` | the first superadmin, both or neither; required until one is active |
| `ORG_TIME_ZONE`, `ORG_LOCALE` | the organization's zone and locale (`dates.md`) |
| `ORG_WEEK_START` | the week's first day (`dates.md`); default from `ORG_LOCALE`'s region |
| `ORG_CURRENCY` | once the app has money (`money.md`) |
| `PASSKEYS`, `PASSKEY_RP_ID`, `PASSKEY_ORIGINS` | passkeys follow `PUBLIC_URL`; `false` turns them off; a parent domain; more origins |
| `API_KEYS`, `API_KEY_PREFIX`, `API_KEY_HEADER`, `API_KEY_MAX_LIFETIME` | API keys (`false` to turn off) |
| `OIDC_PROVIDERS_FILE` | OpenID Connect providers, a JSON list |
| `JWT_ISSUER`, `JWT_AUDIENCES`, `JWT_JWKS_URL` | bearer tokens for API-only callers |
| `FRONTEND_DIR`, `LOG_FORMAT`, `SHUTDOWN_DELAY`, `OTEL_*` | development and operations |

Where they come from, first wins (`app.LoadEnv`, which `app.Main` calls first; nothing is overwritten):
a variable set (empty counts as unset), then a service binding, then `.env` (this machine's
settings and secrets; never committed or in the image), then roux's defaults.

Service bindings (servicebinding.io): `SERVICE_BINDING_ROOT/<name>/` with a `type` file and one file
per entry; `bindings.Apply()` reads them (`app.LoadEnv` and `pgtest` call it).

| `type` | Entries | Sets |
| --- | --- | --- |
| `postgresql` | `uri`, or `host`, `port`, `database`, `username`, `password` (+ `sslmode`) | `DATABASE_URL`, `TEST_DATABASE_URL` |
| `smtp` | `host`, `port`; `username` + `password`, `from` | `SMTP_ADDR`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `MAIL_FROM` |

Other types are ignored; an unreadable binding, a missing entry, or two of one type stops startup.

## Names: the app root (`main.tsx`)

```tsx
const queryClient = createQueryClient();
await loadOrganization();
startDayWatch(queryClient);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <ConfirmProvider>
          <SessionProvider>
            <App />
          </SessionProvider>
        </ConfirmProvider>
        <Toaster />
      </ThemeProvider>
    </QueryClientProvider>
  </StrictMode>,
);
```

- `createQueryClient()` (never `new QueryClient()`); `shouldRetry` is its retry rule (no retry on
  a 4xx).
- `SessionProvider` / `useSession()` → `Session`: `me` (`Me`: `permissions`, `role` (an `app.json` id or `null`)...; from `/api/roux/auth/me`; `undefined` loading, `null`
  signed out), `profile` (`Profile`), `refresh`, `refreshProfile`, `signOut`, `currentMe()`.
- Guards for `beforeLoad`: `requireSignedIn(me)`, `requireSignedOut(me)`,
  `requirePermission(context.me, PERM)`.
- An app with its own session: `useClearQueriesOnIdentityChange(identityId)` and
  `onSessionLost(listener)` (`isSessionLost` tells a lost-session error).
- API location: defaults `/api` and `/api/roux/auth/me`; only behind a proxy that moves the API
  `configureApi({ baseUrl, sessionPathPrefix })` (`ApiSettings`, read back with `apiSettings()`).
- Lower-level calls: `get`/`send` (raw `Response`), `getJson`/`sendJson` with `RequestOptions`
  (`params`: `QueryParams`, `signal`).
- Every path is relative to the API: `"queries/items"` is `/api/queries/items`, roux's own `"roux/..."`. A path
  starting with `/` throws, naming the path to write.

## Names: the shell

- Server (package `spa`, no app code): serves `index.html` with `__APP_NAME__`, `__APP_THEME__`,
  `__APP_CONTEXT__` and `__CSP_NONCE__` filled; startup fails if one is missing. Every page URL
  gets the shell.
- CSP: strict, never `unsafe-inline`/`unsafe-eval`. `spa.Config.CSP` adds sources to a directive;
  `app.Run` uses the defaults alone, so an app that needs another source calls `app.Assemble` and
  `spa.Register` itself.
- Theme: `spa.Theme` (`appName`, `palette`, `brandColor`, `shape`, `depth`, `headingFont`, `bodyFont`), kept
  by the users module in `roux_theme` (`GET`/`PUT /api/roux/theme`, `theme.manage`); until the owner
  saves one, `Config.Look` (`spa.Clean` by default; or `spa.Friendly`, `spa.Bold`, `spa.Calm`,
  `spa.Classic`, or your own `spa.Look`) under the app's name.
- Browser (`/theme`): `ThemeProvider` (replaces `ChakraProvider`), `useShellTheme()` →
  `ShellThemeState` (`shown.appName`), `createThemeSystem`, `cspNonce()`, `AppearanceSettings` (the
  whole Appearance page, guarded by `theme.manage`); types `Palette`, `Shape`, `Depth`, `Font`.
- Navigation (`/navigation`): the sidebar is `app.json`'s `nav` (`app-json.md`); `APP` in
  `app.gen.ts` is an `AppDefinition` (`name`, `roles` of `AppRole`: `id`, `name`, `permissions`,
  `start`; `nav` of `NavEntry`, `to` a `NavTo`). `navItemsFor(APP, permissions)`;
  `startFor(APP, me.role, location.state)` in the index route's `beforeLoad` (the role's start, or
  `null`); `givableRoles(APP, me.permissions)` for the invite and change-role pickers;
  `roleName(APP, id)`; `Permissions` (a caller's list);
  `AppShell` (`AppShellProps`: `app`, `permissions`, `appName`, `logo`, `account` as an
  `AccountLayout`; every page gets its one `6xl` column), `NavLinks` (`NavLinksProps`), `RAIL_LABELS`; `AccountMenu` (`AccountMenuProps`)
  with `AccountMenuLink`, `AccountMenuItem`, `AccountMenuSwitch`, `AccountMenuSeparator`;
  `PageHeader` (`PageHeaderProps`: `title`, `back` `{to, label}` for a record's page, actions as children); `PublicFrame` (`PublicFrameProps`:
  `appName`, `logo`, `children`), a customer's page opened by an emailed link: the app's name, a
  Print button (`window.print()`), the page as a sheet that prints alone. Its routes sit beside
  `_signedIn` (`routes/customer.tsx` draws it around `<Outlet />`), and the root `Layout` returns
  `<Outlet />` first for `/customer/...` (`useRouterState`), signed in or not.
- Colour mode (`/theme`): `ColorModeProvider` around the app (system mode until the visitor
  picks), `ColorModeButton` (an icon button, in the sign-in frame's `tools`), `ColorModeSwitch`
  ("Dark mode" in the account menu). The owner's theme is a `ShellTheme`.
- The sign-in client (`/auth`): `createAuthClient(options?)` (`AuthClientOptions`) → `AuthClient`:
  `signInOptions()` (`SignInOptions`, `SignInProvider`), `signOut()`, `me` (`MyAccount`: `get`,
  `sessions` as `Sessions`, `passkeys` as `MyPasskeys`, `emailAddresses` as `EmailAddresses`,
  `accounts` as `Accounts`, `apiKeys` as `ApiKeys`), `email` (`Email`), `passkeys` (`Passkeys`),
  `oidc` (`Oidc`). Each call answers an `AuthResult`; `unwrap(result)` returns the value or throws
  `AuthError`. Use it only for a page the components don't cover.
- Its types: `Me`, `CredentialCounts`, `Session`, `Passkey`, `EmailAddress`, `ConfirmedAddress`,
  `LinkedAccount`, `PendingSignUp`, `ApiKey`, `ApiKeyRequest`, `NewApiKey` (its secret shows once),
  `SignedIn`. Its reasons: `SignInRequired`, `BrowserSessionRequired`,
  `InvalidRequest`, `LastCredential`, `EmailSignInFailure`,
  `ConfirmAddressFailure`, `ApiKeyCallerRefused`, `ApiKeyCannotManageKeys`; a dismissed browser
  prompt is a `PromptFailure` (`Cancelled`, `AlreadyRegistered`).
- Sign-in (`/signin`): `SignInFrame` (`SignInFrameProps`), `SignInCard` (`SignInCardProps`: `appName`,
  `logo`), `EmailSignIn`, `PasskeySignInButton`, `ProviderSignInButtons`, `ProviderSignInButton`
  (`ProviderSignInButtonProps`), `EmailLinkLanding` (at `/signin/link`), `PasskeySettings`
  (`PasskeySettingsProps`: `onSignedOut`), `passkeyLabelError`, `PASSKEY_LABEL_MAX`,
  `useSignInReturn`, `rememberSignInReturn`, `takeSignInReturn`, `isReturnable`.

## Check

The app starts (`make dev`): a bad setting stops startup naming it, and so does an edited
migration.

## Pitfalls

- A boolean setting other than `true` or `false`, or a duration without a unit (`30`): startup
  stops naming it.
- A `PUBLIC_URL` of `http://` for another host is refused unless `COOKIE_SECURE=false` says so.
- A CSP source like `*` or `'unsafe-inline'` stops the app from starting.

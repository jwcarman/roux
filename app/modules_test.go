package app_test

import (
	"bytes"
	"context"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/jwcarman/roux/api"
	"github.com/jwcarman/roux/app"
	"github.com/jwcarman/roux/authn"
	"github.com/jwcarman/roux/authz"
	"github.com/jwcarman/roux/pgtest"
	"github.com/jwcarman/roux/spa"
)

const secret = "0123456789abcdef0123456789abcdef"

// emailLink is the email module with sign-in on.
func emailLink(t *testing.T) *app.EmailLink {
	t.Helper()
	t.Setenv("CODE_SECRET", secret)
	e, err := app.EmailLinkFromEnv("Acme", nil)
	if err != nil || e == nil {
		t.Fatalf("%v %v", e, err)
	}
	return e
}

// wantError fails unless err is set and mentions every one of words.
func wantError(t *testing.T, err error, words ...string) {
	t.Helper()
	if err == nil {
		t.Fatalf("want an error mentioning %q, got none", words)
	}
	for _, w := range words {
		if !strings.Contains(err.Error(), w) {
			t.Fatalf("%q does not mention %q", err, w)
		}
	}
}

func TestGetenvFallsBackWhenUnsetOrEmpty(t *testing.T) {
	t.Setenv("ROUX_TEST_VALUE", "")
	if got := app.Getenv("ROUX_TEST_VALUE", "fallback"); got != "fallback" {
		t.Fatalf("empty: %q", got)
	}
	t.Setenv("ROUX_TEST_VALUE", "set")
	if got := app.Getenv("ROUX_TEST_VALUE", "fallback"); got != "set" {
		t.Fatalf("set: %q", got)
	}
}

func TestSecureCookiesFollowPublicURLUnlessSaid(t *testing.T) {
	for _, c := range []struct {
		secure, url string
		want        bool
	}{
		{"", "https://app.example.com", true},
		{"", "HTTPS://app.example.com", true},
		{"", "http://localhost:8080", false},
		{"", "", false},
		{"true", "http://localhost:8080", true},
		{"false", "https://app.example.com", false},
	} {
		t.Setenv("COOKIE_SECURE", c.secure)
		t.Setenv("PUBLIC_URL", c.url)
		if got, err := app.SecureCookies(); err != nil || got != c.want {
			t.Errorf("COOKIE_SECURE=%q PUBLIC_URL=%q: %v %v, want %v", c.secure, c.url, got, err, c.want)
		}
	}
	t.Setenv("COOKIE_SECURE", "yes")
	_, err := app.SecureCookies()
	wantError(t, err, "COOKIE_SECURE", `"yes"`)
}

func TestPlainHTTPForARealHostMustBeOnPurpose(t *testing.T) {
	t.Setenv("PUBLIC_URL", "http://team.example.com")
	t.Setenv("COOKIE_SECURE", "")
	_, err := app.SecureCookies()
	wantError(t, err, "PUBLIC_URL", "http://team.example.com", "https://", "COOKIE_SECURE=false")
	// Loopback is development: plain HTTP is fine there.
	for _, url := range []string{"http://localhost:8080", "http://127.0.0.1:8080", "http://[::1]:8080"} {
		t.Setenv("PUBLIC_URL", url)
		if secure, err := app.SecureCookies(); err != nil || secure {
			t.Errorf("%s: %v %v", url, secure, err)
		}
	}
	// Said on purpose, it runs.
	t.Setenv("PUBLIC_URL", "http://team.example.com")
	t.Setenv("COOKIE_SECURE", "false")
	if secure, err := app.SecureCookies(); err != nil || secure {
		t.Fatalf("%v %v", secure, err)
	}
}

func TestEmailLinkNeedsACodeSecret(t *testing.T) {
	t.Setenv("CODE_SECRET", "")
	_, err := app.EmailLinkFromEnv("Acme", nil)
	wantError(t, err, "CODE_SECRET is required", "openssl rand -base64 32")
}

func TestEmailLinkIsAModuleOfItsOwn(t *testing.T) {
	t.Setenv("EMAIL_RESEND_INTERVAL", "1s")
	t.Setenv("EMAIL_TOKEN_TTL", "10m")
	e := emailLink(t)
	if e.Name() != "email-link" || len(e.Migrations()) != 3 || e.SignIn() == nil {
		t.Fatalf("%s %d %v", e.Name(), len(e.Migrations()), e.SignIn())
	}
}

func TestEmailLinkRefusesWhatItCannotUse(t *testing.T) {
	t.Setenv("CODE_SECRET", secret)
	t.Setenv("EMAIL_RESEND_INTERVAL", "soon")
	_, err := app.EmailLinkFromEnv("Acme", nil)
	wantError(t, err, "EMAIL_RESEND_INTERVAL")

	t.Setenv("EMAIL_RESEND_INTERVAL", "")
	t.Setenv("EMAIL_TOKEN_TTL", "a while")
	_, err = app.EmailLinkFromEnv("Acme", nil)
	wantError(t, err, "EMAIL_TOKEN_TTL")

	t.Setenv("EMAIL_TOKEN_TTL", "")
	t.Setenv("CODE_SECRET", "short")
	_, err = app.EmailLinkFromEnv("Acme", nil)
	wantError(t, err, "CodeSecret")

	t.Setenv("CODE_SECRET", secret)
	_, err = app.EmailLinkFromEnv("Acme", fstest.MapFS{"signin.txt": {Data: []byte("Hi")}})
	wantError(t, err, "signin.txt", "sign-in")

	t.Setenv("MAIL_PROVIDER", "smtp")
	t.Setenv("SMTP_ADDR", "smtp.example.com:587")
	t.Setenv("SMTP_ALLOW_PLAINTEXT", "TRUE")
	_, err = app.EmailLinkFromEnv("Acme", nil)
	wantError(t, err, "SMTP_ALLOW_PLAINTEXT must be true or false", `"TRUE"`)

	t.Setenv("SMTP_ALLOW_PLAINTEXT", "true")
	t.Setenv("SMTP_USERNAME", "apikey")
	_, err = app.EmailLinkFromEnv("Acme", nil)
	wantError(t, err, "SMTP_USERNAME and SMTP_PASSWORD go together")

	t.Setenv("SMTP_PASSWORD", "s3cret")
	if e, err := app.EmailLinkFromEnv("Acme", nil); e == nil || err != nil {
		t.Fatalf("a mail server's login: %v %v", e, err)
	}
}

func TestAPIKeysAreTrueOrFalse(t *testing.T) {
	e := emailLink(t)
	t.Setenv("API_KEYS", "false")
	if k, err := app.APIKeysFromEnv(e); k != nil || err != nil {
		t.Fatalf("API_KEYS=false: %v %v", k, err)
	}
	t.Setenv("API_KEYS", "off")
	_, err := app.APIKeysFromEnv(e)
	wantError(t, err, "API_KEYS must be true or false", `"off"`)
}

func TestPasskeysAreOnUnlessTurnedOff(t *testing.T) {
	e := emailLink(t)
	if p, err := app.PasskeysFromEnv("Acme", e); p == nil || err != nil {
		t.Fatalf("by default, from PUBLIC_URL's default: %v %v", p, err)
	}
	t.Setenv("PASSKEYS", "false")
	if p, err := app.PasskeysFromEnv("Acme", e); p != nil || err != nil {
		t.Fatalf("PASSKEYS=false: %v %v", p, err)
	}
	t.Setenv("PASSKEYS", "no")
	_, err := app.PasskeysFromEnv("Acme", e)
	wantError(t, err, "PASSKEYS must be true or false")
}

func TestPasskeysFollowPublicURL(t *testing.T) {
	e := emailLink(t)
	t.Setenv("PUBLIC_URL", "https://app.example.com")
	if p, err := app.PasskeysFromEnv("Acme", e); p == nil || err != nil {
		t.Fatalf("%v %v", p, err)
	}
	t.Setenv("PUBLIC_URL", "app.example.com")
	_, err := app.PasskeysFromEnv("Acme", e)
	wantError(t, err, "PUBLIC_URL must be the address people use")
}

func TestPasskeysNeedEmailSignIn(t *testing.T) {
	_, err := app.PasskeysFromEnv("Acme", nil)
	wantError(t, err, "CODE_SECRET")
}

func TestPasskeysTakeTheirOrigins(t *testing.T) {
	e := emailLink(t)
	t.Setenv("PASSKEY_ORIGINS", "http://localhost:5173")
	p, err := app.PasskeysFromEnv("Acme", e)
	if err != nil || p == nil {
		t.Fatalf("%v %v", p, err)
	}
	if p.Name() != "passkeys" || len(p.Migrations()) != 1 || p.SignIn() == nil {
		t.Fatalf("%s %d %v", p.Name(), len(p.Migrations()), p.SignIn())
	}
	p.Drain() // nothing in flight: returns at once

	t.Setenv("PASSKEY_ORIGINS", "not an origin")
	_, err = app.PasskeysFromEnv("Acme", e)
	wantError(t, err, "not an origin")
}

func TestAPIKeysNeedSignInAndCanBeTurnedOff(t *testing.T) {
	if k, err := app.APIKeysFromEnv(nil); k != nil || err != nil {
		t.Fatalf("without sign-in: %v %v", k, err)
	}
	e := emailLink(t)
	t.Setenv("API_KEYS", "false")
	if k, err := app.APIKeysFromEnv(e); k != nil || err != nil {
		t.Fatalf("off: %v %v", k, err)
	}
}

func TestAPIKeysAreOnByDefault(t *testing.T) {
	e := emailLink(t)
	t.Setenv("API_KEY_MAX_LIFETIME", "2160h")
	k, err := app.APIKeysFromEnv(e)
	if err != nil || k == nil {
		t.Fatalf("%v %v", k, err)
	}
	if k.Name() != "api-keys" || len(k.Migrations()) != 1 || k.SignIn() == nil {
		t.Fatalf("%s %d %v", k.Name(), len(k.Migrations()), k.SignIn())
	}
	var drains app.Drainer = k // so shutdown waits for its "API key made" notices
	drains.Drain()             // nothing in flight: returns at once
}

func TestAPIKeysRefuseWhatTheyCannotUse(t *testing.T) {
	e := emailLink(t)
	t.Setenv("API_KEY_MAX_LIFETIME", "forever")
	_, err := app.APIKeysFromEnv(e)
	wantError(t, err, "API_KEY_MAX_LIFETIME")

	t.Setenv("API_KEY_MAX_LIFETIME", "")
	t.Setenv("API_KEY_PREFIX", "not a prefix!")
	_, err = app.APIKeysFromEnv(e)
	wantError(t, err, "Prefix")
}

func TestBearerTokensAreOffWithoutAnIssuer(t *testing.T) {
	t.Setenv("JWT_ISSUER", "")
	if j, err := app.JWTFromEnv(nil); j != nil || err != nil {
		t.Fatalf("%v %v", j, err)
	}
}

func TestBearerTokensNeedSignInAndAnAudience(t *testing.T) {
	t.Setenv("JWT_ISSUER", "https://issuer.example.com")
	_, err := app.JWTFromEnv(nil)
	wantError(t, err, "CODE_SECRET")

	e := emailLink(t)
	t.Setenv("JWT_AUDIENCES", "")
	_, err = app.JWTFromEnv(e)
	wantError(t, err, "Audiences")
}

func TestBearerTokens(t *testing.T) {
	e := emailLink(t)
	t.Setenv("JWT_ISSUER", "https://issuer.example.com")
	t.Setenv("JWT_AUDIENCES", "orders, billing")
	j, err := app.JWTFromEnv(e)
	if err != nil || j == nil {
		t.Fatalf("%v %v", j, err)
	}
	if j.Name() != "jwt" || len(j.Migrations()) != 1 || j.SignIn() == nil {
		t.Fatalf("%s %d %v", j.Name(), len(j.Migrations()), j.SignIn())
	}
}

// providers writes a provider file and points OIDC_PROVIDERS_FILE at it.
func providers(t *testing.T, content string) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "providers.json")
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
	t.Setenv("OIDC_PROVIDERS_FILE", path)
}

const keycloak = `[{"kind": "oidc", "id": "keycloak", "name": "Keycloak", "issuer": "http://localhost:8180/realms/acme",
  "clientId": "acme", "clientSecret": "s3cret", "signUp": {"open": true}}]`

func TestProviderSignInIsOffWithoutAProviderFile(t *testing.T) {
	t.Setenv("OIDC_PROVIDERS_FILE", "")
	if o, err := app.OIDCFromEnv(nil, nil); o != nil || err != nil {
		t.Fatalf("%v %v", o, err)
	}
}

func TestProviderSignInNeedsEmailAndUsers(t *testing.T) {
	providers(t, keycloak)
	e := emailLink(t)
	for _, c := range []struct {
		email *app.EmailLink
		users *app.Users
	}{{nil, app.UsersFromEnv(e)}, {e, nil}} {
		_, err := app.OIDCFromEnv(c.email, c.users)
		wantError(t, err, "CODE_SECRET")
	}
}

func TestProviderSignIn(t *testing.T) {
	providers(t, keycloak)
	e := emailLink(t)
	t.Setenv("OIDC_SIGNUP_ROLE", "user")
	o, err := app.OIDCFromEnv(e, app.UsersFromEnv(e))
	if err != nil || o == nil {
		t.Fatalf("%v %v", o, err)
	}
	if o.Name() != "oidc" || len(o.Migrations()) != 1 || o.SignIn() == nil {
		t.Fatalf("%s %d %v", o.Name(), len(o.Migrations()), o.SignIn())
	}
}

func TestProviderSignUpNeedsARoleNamed(t *testing.T) {
	providers(t, keycloak)
	e := emailLink(t)
	t.Setenv("OIDC_SIGNUP_ROLE", "")
	_, err := app.OIDCFromEnv(e, app.UsersFromEnv(e))
	wantError(t, err, "OIDC_SIGNUP_ROLE", "signUp")

	// No provider lets anyone sign up: no role is needed.
	providers(t, strings.Replace(keycloak, `, "signUp": {"open": true}`, "", 1))
	if _, err := app.OIDCFromEnv(e, app.UsersFromEnv(e)); err != nil {
		t.Fatal(err)
	}
}

func TestProviderSignUpRoleMustBeGivable(t *testing.T) {
	providers(t, keycloak)
	for _, role := range []string{"superadmin", "nobody"} {
		t.Run(role, func(t *testing.T) {
			e := emailLink(t)
			t.Setenv("OIDC_SIGNUP_ROLE", role)
			u := app.UsersFromEnv(e)
			if _, err := app.OIDCFromEnv(e, u); err != nil {
				t.Fatal(err)
			}
			err := u.Mount(context.Background(), kit())
			wantError(t, err, "OIDC_SIGNUP_ROLE", `"`+role+`"`, "user")
		})
	}
}

func TestProviderSignInRefusesWhatItCannotUse(t *testing.T) {
	e := emailLink(t)
	t.Setenv("OIDC_PROVIDERS_FILE", filepath.Join(t.TempDir(), "missing.json"))
	_, err := app.OIDCFromEnv(e, app.UsersFromEnv(e))
	wantError(t, err, "missing.json")

	providers(t, keycloak)
	t.Setenv("OIDC_SIGNUP_ROLE", "user")
	t.Setenv("PUBLIC_URL", "not a url")
	_, err = app.OIDCFromEnv(e, app.UsersFromEnv(e))
	wantError(t, err, "PublicURL")
}

// assemble is app.Assemble in a test: the kit drains when the test ends, so the outbox Assemble started
// stops before the test's database closes.
func assemble(t *testing.T, k *app.Kit, mods ...app.Module) error {
	t.Helper()
	t.Cleanup(k.Drain)
	return app.Assemble(context.Background(), k, mods...)
}

// assembled runs the users module, with email sign-in, against a database of its own.
func assembled(t *testing.T) (*app.Kit, error) {
	t.Helper()
	e := emailLink(t)
	k := kit()
	k.Pool = pgtest.Pool(t)
	return k, assemble(t, k, e, app.UsersFromEnv(e))
}

func TestTheUsersModuleSetsUpTheOrganizationAndTheFirstOwner(t *testing.T) {
	t.Setenv("ORG_TIME_ZONE", "America/New_York")
	t.Setenv("ORG_LOCALE", "en-GB")
	t.Setenv("ORG_CURRENCY", "EUR")
	t.Setenv("ORG_WEEK_START", "sunday")
	t.Setenv("SUPERADMIN_EMAIL", "owner@example.test")
	t.Setenv("SUPERADMIN_NAME", "Olive Owner")
	k, err := assembled(t)
	if err != nil {
		t.Fatal(err)
	}
	org := k.Organization()
	// en-GB's week starts on Monday; ORG_WEEK_START says otherwise.
	if org.TimeZone != "America/New_York" || org.Locale != "en-GB" || org.Currency == nil || *org.Currency != "EUR" || org.WeekStart != time.Sunday {
		t.Fatalf("%+v", org)
	}
	var owners int
	if err := k.Pool.QueryRow(context.Background(),
		`select count(*) from roux_user where display_name = 'Olive Owner'`).Scan(&owners); err != nil || owners != 1 {
		t.Fatalf("owners %d %v", owners, err)
	}
}

func TestTheUsersModuleRefusesToStartWithNobodyToManageIt(t *testing.T) {
	t.Setenv("SUPERADMIN_EMAIL", "")
	t.Setenv("SUPERADMIN_NAME", "")
	_, err := assembled(t)
	wantError(t, err, "SUPERADMIN_EMAIL", "SUPERADMIN_NAME")
}

func TestTheUsersModuleKeepsTheOwnerItHasWithoutOwnerSettings(t *testing.T) {
	t.Setenv("SUPERADMIN_EMAIL", "owner@example.test")
	t.Setenv("SUPERADMIN_NAME", "Olive Owner")
	k, err := assembled(t)
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("SUPERADMIN_EMAIL", "")
	t.Setenv("SUPERADMIN_NAME", "")
	e := emailLink(t)
	restarted := &app.Kit{Mux: api.NewMux(), AppName: "Acme", Pool: k.Pool, Roles: kitRoles}
	if err := assemble(t, restarted, e, app.UsersFromEnv(e)); err != nil {
		t.Fatalf("a restart once the owner exists: %v", err)
	}
}

func TestTheUsersModuleNeedsEmailSignIn(t *testing.T) {
	err := app.UsersFromEnv(nil).Mount(context.Background(), kit())
	wantError(t, err, "EmailLinkFromEnv")
}

func TestTheUsersModuleRefusesWhatItCannotUse(t *testing.T) {
	for _, c := range []struct{ name, key, value, words string }{
		{"app_users_bad_zone", "ORG_TIME_ZONE", "Mars/Olympus", "Mars/Olympus"},
		{"app_users_bad_currency", "ORG_CURRENCY", "XYZ", "ORG_CURRENCY"},
		{"app_users_bad_week_start", "ORG_WEEK_START", "Mon", "ORG_WEEK_START"},
		{"app_users_lone_owner", "SUPERADMIN_EMAIL", "owner@example.test", "SUPERADMIN_NAME"},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Setenv(c.key, c.value)
			_, err := assembled(t)
			wantError(t, err, c.words)
		})
	}
}

func TestAModuleWithMigrationsNeedsADatabase(t *testing.T) {
	err := app.Assemble(context.Background(), kit(), emailLink(t))
	wantError(t, err, "DATABASE_URL is required", "email-link")
}

// routeModule mounts one route needing permission.
type routeModule struct{ permission string }

func (routeModule) Name() string { return "notes" }
func (m routeModule) Mount(_ context.Context, k *app.Kit) error {
	k.Handle("GET /api/notes", m.permission, func(http.ResponseWriter, *http.Request) error { return nil })
	return nil
}

func TestARoutesPermissionMustBeOneSomeRoleHolds(t *testing.T) {
	t.Setenv("SUPERADMIN_EMAIL", "owner@example.test")
	t.Setenv("SUPERADMIN_NAME", "Olive Owner")
	e := emailLink(t)
	k := kit()
	k.Pool = pgtest.Pool(t)
	err := assemble(t, k, e, app.UsersFromEnv(e), routeModule{"users.raed"})
	wantError(t, err, `GET /api/notes needs "users.raed"`, "declare it in the feature's contract file")

	e = emailLink(t)
	k = kit()
	k.Pool = pgtest.Pool(t)
	if err := assemble(t, k, e, app.UsersFromEnv(e), routeModule{"users.read"}); err != nil {
		t.Fatalf("a permission superadmin holds: %v", err)
	}
}

// logged runs fn and returns what it logged.
func logged(t *testing.T, fn func()) string {
	t.Helper()
	var buf bytes.Buffer
	old := slog.Default()
	slog.SetDefault(slog.New(slog.NewTextHandler(&buf, nil)))
	t.Cleanup(func() { slog.SetDefault(old) })
	fn()
	return buf.String()
}

func TestAWeakCodeSecretIsWarnedAbout(t *testing.T) {
	// One character repeated, and 32 numerals (32 x log2(10) = 106 bits).
	for _, weak := range []string{strings.Repeat("a", 40), "01234567890123456789012345678901"} {
		t.Setenv("CODE_SECRET", weak)
		t.Setenv("PUBLIC_URL", "")
		out := logged(t, func() { _, _ = app.EmailLinkFromEnv("Acme", nil) })
		if !strings.Contains(out, "CODE_SECRET is weak") || !strings.Contains(out, "openssl rand -base64 32") {
			t.Errorf("%q: no warning in %q", weak, out)
		}
	}
}

func TestAStrongOrDevelopmentCodeSecretIsNotWarnedAbout(t *testing.T) {
	for _, ok := range []string{secret, "Qm9vZ2llIHdvb2dpZSBib29naWUgd29vZ2llIQ==", "development-only-code-secret-do-not-deploy"} {
		t.Setenv("CODE_SECRET", ok)
		t.Setenv("PUBLIC_URL", "http://localhost:8080")
		out := logged(t, func() {
			if _, err := app.EmailLinkFromEnv("Acme", nil); err != nil {
				t.Errorf("%q: %v", ok, err)
			}
		})
		if strings.Contains(out, "weak") {
			t.Errorf("%q: warned: %s", ok, out)
		}
	}
}

func TestTheDevelopmentCodeSecretIsRefusedForADeployment(t *testing.T) {
	t.Setenv("CODE_SECRET", "development-only-code-secret-do-not-deploy")
	t.Setenv("PUBLIC_URL", "https://team.example.com")
	_, err := app.EmailLinkFromEnv("Acme", nil)
	wantError(t, err, "development secret", "https://team.example.com", "openssl rand -base64 32")
}

func TestTheOwnersChoicesKeepWhileTheRestFollowTheLook(t *testing.T) {
	t.Setenv("SUPERADMIN_EMAIL", "owner@example.test")
	t.Setenv("SUPERADMIN_NAME", "Olive Owner")
	e := emailLink(t)
	k := kit()
	k.DefaultTheme = spa.Friendly.Theme("Acme")
	k.Pool = pgtest.Pool(t)
	if err := assemble(t, k, e, app.UsersFromEnv(e)); err != nil {
		t.Fatal(err)
	}
	th, err := k.ShellTheme(context.Background())
	if err != nil || th.Palette != "teal" || th.Shape != "round" || th.Depth != "raised" {
		t.Fatalf("until the owner chooses, the look: %+v %v", th, err)
	}
	if _, err := k.Pool.Exec(context.Background(), `update roux_theme set shape = 'square'`); err != nil {
		t.Fatal(err)
	}
	th, err = k.ShellTheme(context.Background())
	if err != nil || th.Shape != "square" || th.Depth != "raised" || th.Palette != "teal" {
		t.Fatalf("the owner's shape, the look's rest: %+v %v", th, err)
	}
}

func TestTheEmailModuleGivesTheKitItsMailerBeforeTheFeaturesMount(t *testing.T) {
	k, _ := mounted(t)
	if k.Mail == nil {
		t.Fatal("the kit has no mailer")
	}
}

func TestTheEmailModuleNeedsADatabase(t *testing.T) {
	err := emailLink(t).Mount(context.Background(), &app.Kit{Mux: api.NewMux()})
	wantError(t, err, "database", "DATABASE_URL")
}

func TestPublicURLIsWhereBrowsersReachTheAppWithNoTrailingSlash(t *testing.T) {
	t.Setenv("PUBLIC_URL", "")
	if got := app.PublicURL(); got != "http://localhost:8080" {
		t.Fatalf("default %q", got)
	}
	t.Setenv("PUBLIC_URL", "https://plumbing.example/")
	if got := app.PublicURL(); got != "https://plumbing.example" {
		t.Fatalf("got %q", got)
	}
}

// Someone holding a role app.json no longer declares stops startup, named, active or not: they would
// hold nothing, and reactivating them would leave them with nothing.
func TestStartRefusesPeopleHoldingAnUndeclaredRole(t *testing.T) {
	t.Setenv("SUPERADMIN_EMAIL", "owner@example.test")
	t.Setenv("SUPERADMIN_NAME", "Olive Owner")
	k, err := assembled(t)
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	for _, name := range []string{"Ada Lovelace", "Bo Diaz"} {
		id, err := authn.CreateIdentity(ctx, k.Pool, time.Now())
		if err != nil {
			t.Fatal(err)
		}
		if _, err := k.Pool.Exec(ctx, `insert into roux_user (id, version, display_name) values ($1, 0, $2)`, id, name); err != nil {
			t.Fatal(err)
		}
		if err := authz.Give(ctx, k.Pool, id, "manager"); err != nil {
			t.Fatal(err)
		}
		if name == "Bo Diaz" {
			if _, err := k.Pool.Exec(ctx, `update roux_identity set status = 'DEACTIVATED' where id = $1`, id); err != nil {
				t.Fatal(err)
			}
		}
	}
	e := emailLink(t)
	restarted := &app.Kit{Mux: api.NewMux(), AppName: "Acme", Pool: k.Pool, Roles: kitRoles}
	err = assemble(t, restarted, e, app.UsersFromEnv(e))
	wantError(t, err, `app.json no longer declares the role "manager", which Ada Lovelace, Bo Diaz hold`,
		"move them to another role on the users page, then remove it")
}

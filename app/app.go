// Package app assembles an application from modules. A module is one feature (email sign-in,
// passkeys, the users directory...): it says which migrations it owns, which sign-in method it
// contributes, how it mounts its routes and what it does at startup. main lists the modules the
// application wants and calls Assemble, so turning a feature on is adding a line, and no
// feature's wiring is spread across main.
//
// Dependencies between modules are plain Go: a module that needs another takes it as an
// argument (passkeys take the email module), so a missing dependency does not compile, and an
// application that leaves a feature out leaves out what needs it.
//
// Assemble runs in this order, whatever the order modules are listed in within each step:
//
//  1. every module's migrations run together (ordered by their own After/Before declarations);
//  2. every module's sign-in method is collected and who is registered with them, giving the Host;
//  3. each module is mounted, in the order listed (it can use Kit.Host), except that a module
//     that mounts first (the users module) is mounted before the others, so Kit.Organization and
//     Kit.ShellTheme are the application's own whatever the order of the list;
//  4. each module is started, in the order listed (the first owner, warm-ups).
package app

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"slices"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"go.opentelemetry.io/otel/metric"

	"github.com/jwcarman/roux/api"
	"github.com/jwcarman/roux/authn"
	"github.com/jwcarman/roux/authz"
	"github.com/jwcarman/roux/mail"
	"github.com/jwcarman/roux/organization"
	"github.com/jwcarman/roux/outbox"
	"github.com/jwcarman/roux/pgdb"
	"github.com/jwcarman/roux/sms"
	"github.com/jwcarman/roux/spa"
)

// Module is one feature of an application. It may also implement any of Migrator, SignInProvider,
// Mounter and Starter.
type Module interface {
	// Name identifies the module in errors and logs; names must be unique.
	Name() string
}

// Migrator is a module that owns database tables.
type Migrator interface{ Migrations() []pgdb.Migration }

// SignInProvider is a module that contributes a way of signing in (or authenticating a request).
type SignInProvider interface{ SignIn() authn.Method }

// Mounter is a module that registers routes. Kit.Host is set.
type Mounter interface {
	Mount(ctx context.Context, k *Kit) error
}

// mountsFirst is a module whose Mount sets what other modules read from the kit while they mount
// (the users module sets Kit.Organization and Kit.ShellTheme). Assemble mounts it before the
// others, so the order of the list cannot hand a module the defaults.
type mountsFirst interface{ mountsFirst() }

// Starter is a module that has work to do once everything is mounted.
type Starter interface {
	Start(ctx context.Context, k *Kit) error
}

// Drainer is a module with work in flight (an email accepted a moment ago) that should finish
// before the process exits.
type Drainer interface{ Drain() }

// Kit is what modules build on.
type Kit struct {
	Mux *api.Mux
	// Pool is the database; nil when the application runs without one.
	Pool    *pgxpool.Pool
	AppName string
	// SecureCookies marks every cookie Secure whatever the request looks like (see authn.Config).
	SecureCookies bool
	// Host guards routes (Guard, Open) and serves sign-in's endpoints. Set by Assemble
	// before any module is mounted.
	Host *authn.Host
	// DefaultTheme is the theme until the owner chooses one: Config.Look under AppName. Run sets
	// it; empty, it is spa.Clean.
	DefaultTheme spa.Theme
	// ShellTheme is the theme the page carries: the owner's saved one once the theme module is
	// mounted, else DefaultTheme.
	ShellTheme func(ctx context.Context) (spa.Theme, error)
	// Organization is what the page tells the browser about the organization (zone, locale,
	// today, currency): pass it to spa.Config.Context. The users module sets it from ORG_*
	// before any other module mounts; an application without the users module has UTC and en-US.
	Organization func() organization.Context
	// Mail sends the app's own emails (mail.Email's Send). The email module sets it before any other
	// module mounts; nil without one.
	Mail *mail.Mailer
	// Outbox queues emails and texts in the command's transaction and delivers them once it commits.
	// The email module opens it before any other module mounts; nil without one.
	Outbox *outbox.Outbox
	// SMS sends the app's own texts (sms.Text's Send). The SMS module sets it before any other module
	// mounts; nil without one.
	SMS *sms.Texter
	// Roles is the app's roles, from app.json: what a held role means. Run sets it before any module
	// mounts; a feature asking who may do some work passes it to users.ActiveMembersWith.
	Roles authz.Roles

	// MeterProvider counts roux.operations (HandleOperation); nil is OpenTelemetry's global
	// provider, which telemetry.Setup sets.
	MeterProvider metric.MeterProvider

	modules    []Module
	routes     []guardedRoute // what Handle mounted, checked against the grants once every module has
	operations *operations
}

// guardedRoute is a route Kit.Handle mounted and the permission it needs.
type guardedRoute struct{ pattern, permission string }

// Handle registers one of the application's routes for callers holding permission: an unsafe
// request must carry the CSRF token (403), and every request must come from someone signed in
// (401) who holds the permission (403). It is Mux.Handle and Host.Guard in one call,
// so a route cannot be mounted half guarded. An empty permission panics at startup: a route
// for anyone signed in is HandleSignedIn, and one for anybody is HandlePublic. Assemble refuses
// a permission no role holds once the migrations have run: a misspelling would answer 403 to
// everyone.
func (k *Kit) Handle(pattern, permission string, fn api.HandlerFunc) {
	k.guard(pattern, permission)
	k.Mux.HandleGuarded(pattern, k.Host.Guard(permission, fn))
}

// guard notes a route's permission for checkRoutes, refusing none.
func (k *Kit) guard(pattern, permission string) {
	if permission == "" {
		panic(fmt.Sprintf("app: route %q names no permission: use HandleSignedIn or HandlePublic", pattern))
	}
	k.routes = append(k.routes, guardedRoute{pattern, permission})
}

// checkRoutes refuses a route whose permission app.json cannot grant: superadmin holds every
// permission the app declares, so such a permission is misspelled or never declared.
func (k *Kit) checkRoutes() error {
	declared := k.Roles.Permissions(authz.SuperAdmin)
	var bad []string
	for _, r := range k.routes {
		if !slices.Contains(declared, r.permission) {
			bad = append(bad, fmt.Sprintf("%s needs %q", r.pattern, r.permission))
		}
	}
	if len(bad) > 0 {
		return fmt.Errorf("app: no role can hold the permission of %s: check the spelling against the "+
			"feature's permission constants, declare it in the feature's contract file, and run go tool roux generate",
			strings.Join(bad, "; "))
	}
	return nil
}

// checkHolders refuses to start while someone holds a role app.json no longer declares: they would
// hold nothing. The fix is two deploys: move them while the role is declared, then remove it.
func (k *Kit) checkHolders(ctx context.Context) error {
	if k.Pool == nil {
		return nil
	}
	holders, err := authz.HoldersOfUndeclared(ctx, k.Pool, k.Roles)
	if err != nil || len(holders) == 0 {
		return err
	}
	byRole := map[string][]string{}
	var roles []string
	for _, h := range holders {
		name := h.IdentityID.String()
		var display string
		if err := k.Pool.QueryRow(ctx, `select display_name from roux_user where id = $1`, h.IdentityID).Scan(&display); err == nil {
			name = display
		}
		if byRole[h.Role] == nil {
			roles = append(roles, h.Role)
		}
		byRole[h.Role] = append(byRole[h.Role], name)
	}
	var msgs []string
	for _, role := range roles {
		slices.Sort(byRole[role])
		msgs = append(msgs, fmt.Sprintf("app.json no longer declares the role %q, which %s hold: declare it again, "+
			"move them to another role on the users page, then remove it", role, strings.Join(byRole[role], ", ")))
	}
	return errors.New("app: " + strings.Join(msgs, "; "))
}

// HandleSignedIn registers a route for anyone signed in, whatever they may do (their own
// settings, say). CSRF-checked like every route.
func (k *Kit) HandleSignedIn(pattern string, fn api.HandlerFunc) {
	k.Mux.HandleGuarded(pattern, k.Host.Guard("", fn))
}

// HandlePublic registers a route anybody may call, signed in or not. CSRF-checked like every
// route; authn.PrincipalFrom finds a signed-in caller and is nil for anyone else.
func (k *Kit) HandlePublic(pattern string, fn api.HandlerFunc) {
	k.Mux.HandleGuarded(pattern, k.Host.Open(fn))
}

// Drain waits for the modules' work in flight. Call it after the server has stopped taking requests.
func (k *Kit) Drain() {
	for _, m := range k.modules {
		if d, ok := m.(Drainer); ok {
			d.Drain()
		}
	}
}

// coreMigrations are sign-in's and permissions' own tables, not any module's.
var coreMigrations = []pgdb.Migration{authn.Migration, authz.Migration}

// Assemble migrates the database, registers sign-in with the modules' methods, then mounts
// and starts the modules. A failure names the module.
func Assemble(ctx context.Context, k *Kit, modules ...Module) error {
	mods, err := distinct(modules)
	if err != nil {
		return err
	}
	k.modules = mods
	k.defaults()

	methods, err := migrate(ctx, k, mods)
	if err != nil {
		return err
	}
	host, err := authn.Register(k.Mux, authn.Config{
		Pool: k.Pool, Access: authz.Service{Pool: k.Pool, Roles: k.Roles}.AccessOf, SecureCookies: k.SecureCookies,
	}, methods...)
	if err != nil {
		return err
	}
	k.Host = host

	if err := mountAll(ctx, k, mods); err != nil {
		return err
	}
	if err := k.checkRoutes(); err != nil {
		return err
	}
	if err := k.checkHolders(ctx); err != nil {
		return err
	}
	// Mux.Handle mounts a route as it is; one an app meant to guard is open to anybody.
	for _, route := range k.Mux.Unguarded() {
		slog.WarnContext(ctx, "route has no guard: anyone may call it, with no CSRF check; mount it with kit.Handle, kit.HandleSignedIn or kit.HandlePublic", "route", route)
	}
	if err := startAll(ctx, k, mods); err != nil {
		return err
	}
	names := make([]string, len(mods))
	for i, m := range mods {
		names[i] = m.Name()
	}
	slog.InfoContext(ctx, "application assembled", "modules", strings.Join(names, ","))
	return nil
}

// distinct is the modules listed, without the nil ones (features turned off); a name listed
// twice is an error.
func distinct(modules []Module) ([]Module, error) {
	seen := map[string]bool{}
	var mods []Module
	for _, m := range modules {
		if m == nil {
			continue
		}
		if seen[m.Name()] {
			return nil, fmt.Errorf("app: module %q is listed twice", m.Name())
		}
		seen[m.Name()] = true
		mods = append(mods, m)
	}
	return mods, nil
}

// defaults fills what the page needs until a module sets it: UTC and en-US, and the default theme.
func (k *Kit) defaults() {
	if k.DefaultTheme == (spa.Theme{}) {
		k.DefaultTheme = spa.Clean.Theme(k.AppName)
	}
	if k.Organization == nil {
		k.Organization = func() organization.Context { return organization.NewContext(time.Now(), time.UTC, "en-US") }
	}
	if k.ShellTheme == nil {
		def := k.DefaultTheme
		k.ShellTheme = func(context.Context) (spa.Theme, error) { return def, nil }
	}
}

// migrate applies roux's and the modules' migrations and gathers their sign-in methods. With no
// database there are neither, and a module with migrations is refused: its data has nowhere to go.
func migrate(ctx context.Context, k *Kit, mods []Module) ([]authn.Method, error) {
	if k.Pool == nil {
		for _, m := range mods {
			if _, ok := m.(Migrator); ok {
				return nil, fmt.Errorf("DATABASE_URL is required: the %s module keeps its data in PostgreSQL "+
					"(postgres://app:app@localhost:5432/app from compose.yaml; make dev sets it)", m.Name())
			}
		}
		return nil, nil
	}
	migrations := slices.Clone(coreMigrations)
	var methods []authn.Method
	for _, m := range mods {
		if mg, ok := m.(Migrator); ok {
			migrations = append(migrations, mg.Migrations()...)
		}
		if sp, ok := m.(SignInProvider); ok {
			methods = append(methods, sp.SignIn())
		}
	}
	if err := pgdb.Migrate(ctx, k.Pool, migrations...); err != nil {
		return nil, fmt.Errorf("app: migrating: %w", err)
	}
	return methods, nil
}

func mountAll(ctx context.Context, k *Kit, mods []Module) error {
	first := func(m Module) bool { _, ok := m.(mountsFirst); return ok }
	ordered := slices.Clone(mods)
	slices.SortStableFunc(ordered, func(a, b Module) int {
		switch {
		case first(a) && !first(b):
			return -1
		case first(b) && !first(a):
			return 1
		}
		return 0
	})
	for _, m := range ordered {
		if mt, ok := m.(Mounter); ok {
			if err := mt.Mount(ctx, k); err != nil {
				return fmt.Errorf("app: mounting %s: %w", m.Name(), err)
			}
		}
		describe(ctx, m)
	}
	return nil
}

// startAll starts the modules in order. When one fails, those started before it are drained, last first,
// so nothing they started (the outbox's workers) outlives the failed assembly and its database.
func startAll(ctx context.Context, k *Kit, mods []Module) error {
	for i, m := range mods {
		if st, ok := m.(Starter); ok {
			if err := st.Start(ctx, k); err != nil {
				for _, started := range slices.Backward(mods[:i]) {
					if d, ok := started.(Drainer); ok {
						d.Drain()
					}
				}
				return fmt.Errorf("app: starting %s: %w", m.Name(), err)
			}
		}
	}
	return nil
}

// describe logs one module as it comes up: what it brought, so the log says what is on.
func describe(ctx context.Context, m Module) {
	migrations := 0
	if mg, ok := m.(Migrator); ok {
		migrations = len(mg.Migrations())
	}
	_, signIn := m.(SignInProvider)
	slog.InfoContext(ctx, "module enabled", "name", m.Name(), "migrations", migrations, "sign_in", signIn)
}

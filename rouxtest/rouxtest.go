// Package rouxtest is for an application's own tests: its features over a database of the test's
// own with roux's tables, a team of people in roles, a clock the test moves, and browsers signed in
// as any of them. It builds on authntest (whose Env it embeds: Pool, Mux, Host, Clock,
// SignedIn, Browser), adding what every app needs and would otherwise write itself.
//
//	a := rouxtest.New(t, cqrs.Module{}, items.Module{}) // the roles are the app's app.json's
//	items.Register(a.Kit(), items.Service{Pool: a.Pool, Clock: a.Clock.Now})
//	a.Serve()
//	ada := a.Person("Ada Lovelace", "user")
//	a.SignedIn(ada).Post("/api/items", body).Want(t, 201, "Ada adds an item")
package rouxtest

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/jwcarman/roux/activity"
	"github.com/jwcarman/roux/app"
	"github.com/jwcarman/roux/authn"
	"github.com/jwcarman/roux/authn/authntest"
	"github.com/jwcarman/roux/authn/emaillink"
	"github.com/jwcarman/roux/authz"
	"github.com/jwcarman/roux/internal/appfile"
	"github.com/jwcarman/roux/internal/contract"
	"github.com/jwcarman/roux/links"
	"github.com/jwcarman/roux/mail"
	"github.com/jwcarman/roux/organization"
	"github.com/jwcarman/roux/outbox"
	"github.com/jwcarman/roux/pgdb"
	"github.com/jwcarman/roux/sms"
	"github.com/jwcarman/roux/users"
)

// App is an application's features under test. The clock starts at 2026-11-24 12:00 UTC.
type App struct {
	*authntest.Env
	// roles is the roles people may hold: the app's app.json's, or Role's in roux's own tests.
	roles   []authz.Role
	appJSON bool
	box     *outbox.Outbox
	inbox   *outbox.Inbox
	mailer  *mail.Mailer
	texter  *sms.Texter
}

// New is a database of the test's own with roux's tables (identities, roles, sign-in by email, users,
// the activity log, links, the outbox) and the migrations of the modules given, as an app lists them:
// cqrs.Module{}, the feature's Module{}. The roles are the app's own: app.json beside the nearest
// go.mod, with the permissions roux and the app's contract files declare. Where there is none (roux's
// own tests) there is only superadmin, named Owner; add roles with Role. It is a copy of a template
// migrated once per set of migrations (pgtest.Pool), so a test costs milliseconds, not a migration run. Add roles, register the
// routes on Kit(), then call Serve. The outbox delivers to the inbox, as in development: Emails and Texts
// read it.
// fatalFormat is how rouxtest fails a test on an error it cannot go on from.
const fatalFormat = "rouxtest: %v"

func New(t *testing.T, modules ...app.Migrator) *App {
	t.Helper()
	// A module may bring one of roux's own (cqrs.Module brings links'): pgdb migrates it once.
	all := []pgdb.Migration{activity.Migration, emaillink.Migration, users.Migration, links.Migration,
		outbox.Migration, mail.Migration, sms.Migration}
	for _, m := range modules {
		all = append(all, m.Migrations()...)
	}
	env := authntest.New(t, all...)
	box := outbox.New(outbox.Config{Clock: env.Clock.Now, PollOnly: true, Workers: 2})
	inbox := &outbox.Inbox{Pool: env.Pool, Clock: env.Clock.Now}
	box.UseEmail(inbox)
	box.UseText(inbox)
	ctx := context.Background()
	if err := box.Open(ctx, env.Pool); err != nil {
		t.Fatal(err)
	}
	if err := box.Start(ctx); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = box.Stop(context.Background()) }) // before the database closes
	mailer, err := mail.New(mail.Config{App: testAppName, Outbox: box})
	if err != nil {
		t.Fatal(err)
	}
	texter, err := sms.New(sms.Config{App: testAppName, Outbox: box})
	if err != nil {
		t.Fatal(err)
	}
	a := &App{Env: env, box: box, inbox: inbox, mailer: mailer, texter: texter}
	dir, err := os.Getwd()
	if err != nil {
		t.Fatal(err)
	}
	if a.roles, a.appJSON, err = appRoles(dir); err != nil {
		t.Fatalf(fatalFormat, err)
	}
	env.Declare(a.roles...)
	return a
}

// appRoles is the roles of the app whose module holds dir (app.json beside the nearest go.mod),
// and true; or, with no app.json, superadmin alone, holding roux's permissions, and false.
func appRoles(dir string) ([]authz.Role, bool, error) {
	root, err := contract.ModuleRoot(dir)
	if err != nil {
		return nil, false, err
	}
	data, err := os.ReadFile(filepath.Join(root, "app.json"))
	if errors.Is(err, os.ErrNotExist) {
		return []authz.Role{{ID: authz.SuperAdmin, Name: "Owner", Permissions: slices.Sorted(slices.Values(app.RouxPermissions())), Start: "/"}}, false, nil
	}
	if err != nil {
		return nil, false, err
	}
	set, err := contract.Load(root)
	if err != nil {
		return nil, false, fmt.Errorf("the contract files: %w", err)
	}
	permissions := app.RouxPermissions()
	for _, f := range set.Features {
		for _, p := range f.Permissions {
			permissions = append(permissions, p.Name)
		}
	}
	_, roles, err := appfile.Resolve(data, permissions)
	if err != nil {
		return nil, false, err
	}
	return roles.All(), true, nil
}

// Kit is what an application's modules mount their routes on (Kit.Handle and the rest). Its organization
// is a test one: UTC, en-US, dealing in USD (so a contract that takes money mounts), today the clock's.
// Its Mail and SMS queue in an outbox that delivers to the inbox, for Emails and Texts.
func (a *App) Kit() *app.Kit {
	calendar, err := organization.NewCalendar("UTC", "en-US", a.Clock.Now)
	if err != nil {
		a.T.Fatal(err)
	}
	return &app.Kit{Mux: a.Mux, Host: a.Host, Pool: a.Pool, AppName: testAppName, Roles: authz.NewRoles(a.roles),
		Organization: calendar.WithCurrency("USD").Context, Outbox: a.box, Mail: a.mailer, SMS: a.texter}
}

// received is what the inbox received on the channel, oldest first, once the outbox has delivered
// everything committed.
func (a *App) received(channel string) []outbox.InboxMessage {
	a.T.Helper()
	ctx := context.Background()
	if err := a.settled(settleLimit); err != nil {
		a.T.Fatal(err)
	}
	all, err := a.inbox.Messages(ctx, "")
	if err != nil {
		a.T.Fatal(err)
	}
	var on []outbox.InboxMessage
	for _, m := range slices.Backward(all) {
		if m.Channel == channel {
			on = append(on, m)
		}
	}
	return on
}

// Emails is every email the app has sent (mail.Email's Send, once its command committed), oldest
// first: To, Subject, Text and HTML.
func (a *App) Emails() []mail.Message {
	a.T.Helper()
	var all []mail.Message
	for _, m := range a.received("email") {
		all = append(all, mail.Message{ID: m.MessageID, To: m.To, Subject: m.Subject, Text: m.Text, HTML: m.HTML})
	}
	return all
}

// Texts is every text the app has sent (sms.Text's Send, once its command committed), oldest first:
// To, in E.164, and Body.
func (a *App) Texts() []sms.Message {
	a.T.Helper()
	var all []sms.Message
	for _, m := range a.received("text") {
		all = append(all, sms.Message{ID: m.MessageID, To: m.To, Body: m.Text})
	}
	return all
}

// EmailBounced is a hard bounce of the latest email to the address, as Resend reports one: the message
// is bounced and the address suppressed, so the app's next email to it is mail.ErrSuppressed.
func (a *App) EmailBounced(address string) {
	a.T.Helper()
	id := a.latest("email", address)
	now := a.Clock.Now()
	if err := outbox.Update(context.Background(), a.Pool, id, outbox.Bounced, "bounced (rouxtest)", now); err != nil {
		a.T.Fatal(err)
	}
	if err := mail.Suppress(context.Background(), a.Pool, address, "bounced (rouxtest)", now); err != nil {
		a.T.Fatal(err)
	}
}

// EmailDelivered is the provider's report that the latest email to the address arrived.
func (a *App) EmailDelivered(address string) {
	a.T.Helper()
	a.move("email", address, outbox.Delivered, "")
}

// TextDelivered is the provider's report that the latest text to the number arrived.
func (a *App) TextDelivered(number string) {
	a.T.Helper()
	a.move("text", number, outbox.Delivered, "")
}

// TextFailed is the provider's report that the latest text to the number could not be delivered.
func (a *App) TextFailed(number string) {
	a.T.Helper()
	a.move("text", number, outbox.Failed, "failed (rouxtest)")
}

func (a *App) move(channel, to string, s outbox.Status, reason string) {
	a.T.Helper()
	if err := outbox.Update(context.Background(), a.Pool, a.latest(channel, to), s, reason, a.Clock.Now()); err != nil {
		a.T.Fatal(err)
	}
}

// latest is the newest message on the channel to the address or number, once the outbox has delivered
// everything committed.
func (a *App) latest(channel, to string) uuid.UUID {
	a.T.Helper()
	id, err := latestMessage(a, channel, to)
	if err != nil {
		a.T.Fatal(err)
	}
	return id
}

func latestMessage(a *App, channel, to string) (uuid.UUID, error) {
	ctx := context.Background()
	if err := a.settled(settleLimit); err != nil {
		return uuid.Nil, err
	}
	var id uuid.UUID
	err := a.Pool.QueryRow(ctx, `select id from roux_message where channel = $1 and lower(to_address) = lower($2)
		order by queued_at desc, seq desc limit 1`, channel, to).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return uuid.Nil, fmt.Errorf("rouxtest: the app sent no %s to %s", channel, to)
	}
	return id, err
}

// settleLimit is how long a test waits for the outbox to deliver what is queued: far longer than a
// delivery to the inbox takes, so reaching it means something is stuck, not slow.
const settleLimit = 10 * time.Second

// settled waits until the outbox has delivered everything committed, or fails naming what is stuck.
func (a *App) settled(limit time.Duration) error {
	ctx, cancel := context.WithTimeout(context.Background(), limit)
	defer cancel()
	if err := a.box.Wait(ctx); err != nil {
		if errors.Is(err, context.DeadlineExceeded) {
			return fmt.Errorf("rouxtest: the outbox was still delivering after %v: a provider is stuck, or a test "+
				"stopped the outbox (Kit.Drain) before reading what was sent", limit)
		}
		return err
	}
	return nil
}

// testAppName is the name of the app the test kit sends mail and texts as.
const testAppName = "Test App"

// TextIn is a text from the number to the business, as Twilio delivers it: "STOP" opts the number
// out, so the app's next text to it is sms.ErrOptedOut; "START" opts it back in.
func (a *App) TextIn(from, body string) {
	a.T.Helper()
	if _, err := a.texter.Reply(context.Background(), from, body); err != nil {
		a.T.Fatalf("rouxtest: the text in from %s: %v", from, err)
	}
}

// Role declares a role holding the permissions, for roux's own tests, which have no app.json;
// superadmin holds them too. In an app, whose roles are its app.json's, it fails the test: use
// one of those.
func (a *App) Role(id string, permissions ...string) {
	a.T.Helper()
	if err := a.mayDeclare(); err != nil {
		a.T.Fatalf(fatalFormat, err)
	}
	held := slices.Sorted(slices.Values(permissions))
	role := authz.Role{ID: id, Name: id, Permissions: held, Start: "/"}
	if i := slices.IndexFunc(a.roles, func(r authz.Role) bool { return r.ID == id }); i >= 0 {
		a.roles[i] = role
	} else {
		a.roles = append(a.roles, role)
	}
	super := &a.roles[0]
	super.Permissions = slices.Compact(slices.Sorted(slices.Values(append(slices.Clone(super.Permissions), held...))))
	a.Declare(a.roles...)
}

// mayDeclare refuses Role in an app: its roles are its app.json's.
func (a *App) mayDeclare() error {
	if a.appJSON {
		return fmt.Errorf("this app declares its roles in app.json: use one of %s", strings.Join(a.ids(), ", "))
	}
	return nil
}

// declared refuses a role that is not one of the roles.
func (a *App) declared(role string) error {
	if !slices.ContainsFunc(a.roles, func(r authz.Role) bool { return r.ID == role }) {
		return fmt.Errorf("no role %q: use one of %s", role, strings.Join(a.ids(), ", "))
	}
	return nil
}

// ids is the declared role ids.
func (a *App) ids() []string {
	ids := make([]string, len(a.roles))
	for i, r := range a.roles {
		ids[i] = r.ID
	}
	return ids
}

// Person adds an active member of the team, named name, in the role, and returns their id. They
// have no email address: sign them in with SignedIn.
func (a *App) Person(name, role string) uuid.UUID {
	a.T.Helper()
	ctx := context.Background()
	id, err := authn.CreateIdentity(ctx, a.Pool, a.Clock.Now())
	if err != nil {
		a.T.Fatal(err)
	}
	if _, err := a.Pool.Exec(ctx, `insert into roux_user (id, version, display_name) values ($1, 0, $2)`, id, name); err != nil {
		a.T.Fatal(err)
	}
	if err := a.declared(role); err != nil {
		a.T.Fatalf(fatalFormat, err)
	}
	if err := authz.Give(ctx, a.Pool, id, role); err != nil {
		a.T.Fatal(err)
	}
	return id
}

// Deactivate deactivates a person, as an owner would: their sessions end.
func (a *App) Deactivate(id uuid.UUID) {
	a.T.Helper()
	ctx := context.Background()
	if _, err := a.Pool.Exec(ctx, `update roux_identity set status = 'DEACTIVATED' where id = $1`, id); err != nil {
		a.T.Fatal(err)
	}
	if err := authn.EndSessions(ctx, a.Pool, id, a.Clock.Now()); err != nil {
		a.T.Fatal(err)
	}
}

// At moves the clock to a moment, forward or back.
func (a *App) At(moment time.Time) {
	a.Clock.Advance(moment.Sub(a.Clock.Now()))
}

// Serve starts serving what is registered.
func (a *App) Serve() *App {
	a.Env.Serve()
	return a
}

// Migrate applies migrations known only once the kit exists (an app's modules, built from a.Kit()); a
// feature's test passes its migrations to New, where the template holds them.
func (a *App) Migrate(migrations ...pgdb.Migration) {
	a.T.Helper()
	if err := pgdb.Migrate(context.Background(), a.Pool, migrations...); err != nil {
		a.T.Fatal(err)
	}
}

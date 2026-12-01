// Package rouxtest is for an application's own tests: its features over a fresh database schema
// with roux's tables, a team of people in roles, a clock the test moves, and browsers signed in
// as any of them. It builds on authntest (whose Env it embeds: Pool, Mux, Host, Clock,
// SignedIn, Browser), adding what every app needs and would otherwise write itself.
//
//	a := rouxtest.New(t, "items", items.Module{}.Migrations()...)
//	a.Role("USER", items.ItemsRead, items.ItemsWrite)
//	items.Register(a.Kit(), items.Service{Pool: a.Pool, Clock: a.Clock.Now})
//	a.Serve()
//	ada := a.Person("Ada Lovelace", "USER")
//	a.SignedIn(ada).Post("/api/items", body).Want(t, 201, "Ada adds an item")
package rouxtest

import (
	"context"
	"crypto/hmac"
	"crypto/sha1"
	"encoding/base64"
	"fmt"
	"maps"
	"net/http"
	"net/http/httptest"
	neturl "net/url"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/jwcarman/roux/activity"
	"github.com/jwcarman/roux/app"
	"github.com/jwcarman/roux/authn"
	"github.com/jwcarman/roux/authn/authntest"
	"github.com/jwcarman/roux/authn/emaillink"
	"github.com/jwcarman/roux/authz"
	"github.com/jwcarman/roux/links"
	"github.com/jwcarman/roux/mail"
	"github.com/jwcarman/roux/organization"
	"github.com/jwcarman/roux/pgdb"
	"github.com/jwcarman/roux/sms"
	"github.com/jwcarman/roux/users"
)

// App is an application's features under test. The clock starts at 2026-11-24 12:00 UTC.
type App struct {
	*authntest.Env
	mailer *mail.Mailer
	outbox *outbox
	texter *sms.Texter
	phone  *phone
}

// outbox keeps the emails the app sends, for Emails.
type outbox struct {
	mu   sync.Mutex
	sent []mail.Message
}

func (o *outbox) Send(_ context.Context, m mail.Message) error {
	o.mu.Lock()
	defer o.mu.Unlock()
	o.sent = append(o.sent, m)
	return nil
}

// phone keeps the texts the app sends, for Texts.
type phone struct {
	mu   sync.Mutex
	sent []sms.Message
}

func (p *phone) Send(_ context.Context, m sms.Message) (string, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.sent = append(p.sent, m)
	return fmt.Sprintf("SMtest%d", len(p.sent)), nil
}

// New migrates roux's tables (identities, roles, sign-in by email, users, the activity log, links) and the
// application's migrations into a fresh schema named schema. Add roles, register the routes on
// Kit(), then call Serve.
func New(t *testing.T, schema string, migrations ...pgdb.Migration) *App {
	t.Helper()
	// A module may bring one of roux's own (cqrs.Module brings links'): pgdb migrates it once.
	all := append([]pgdb.Migration{activity.Migration, emaillink.Migration, users.Migration, links.Migration, sms.Migration}, migrations...)
	o := &outbox{}
	mailer, err := mail.New(mail.Config{App: testAppName, Sender: o})
	if err != nil {
		t.Fatal(err)
	}
	env := authntest.New(t, schema, all...)
	p := &phone{}
	texter, err := sms.New(sms.Config{App: testAppName, Region: "US", Sender: p, Pool: env.Pool, Clock: env.Clock.Now})
	if err != nil {
		t.Fatal(err)
	}
	return &App{Env: env, mailer: mailer, outbox: o, texter: texter, phone: p}
}

// Kit is what an application's modules mount their routes on (Kit.Handle and the rest). Its organization
// is a test one: UTC, en-US, dealing in USD (so a contract that takes money mounts), today the clock's.
// Its Mail and SMS keep what the app sends for Emails and Texts, delivering nothing.
func (a *App) Kit() *app.Kit {
	calendar, err := organization.NewCalendar("UTC", "en-US", a.Clock.Now)
	if err != nil {
		a.T.Fatal(err)
	}
	return &app.Kit{Mux: a.Mux, Host: a.Host, Pool: a.Pool, AppName: testAppName,
		Organization: calendar.WithCurrency("USD").Context, Mail: a.mailer, SMS: a.texter}
}

// Emails is every email the app has sent (mail.Email's Send, once its command committed), oldest
// first: To, Subject, Text and HTML.
func (a *App) Emails() []mail.Message {
	a.mailer.Wait()
	a.outbox.mu.Lock()
	defer a.outbox.mu.Unlock()
	return slices.Clone(a.outbox.sent)
}

// Texts is every text the app has sent (sms.Text's Send, once its command committed), oldest first:
// To, in E.164, and Body.
func (a *App) Texts() []sms.Message {
	a.texter.Wait()
	a.phone.mu.Lock()
	defer a.phone.mu.Unlock()
	return slices.Clone(a.phone.sent)
}

// testAppName is the name of the app the test kit sends mail and texts as.
const testAppName = "Test App"

// textInToken signs TextIn's replies, as Twilio signs with the account's auth token.
const textInToken = "rouxtest-twilio-token"

// TextIn is a text from the number to the business, as Twilio delivers it: "STOP" opts the number
// out, so the app's next text to it is sms.ErrOptedOut; "START" opts it back in.
func (a *App) TextIn(from, body string) {
	a.T.Helper()
	const url = "https://app.test/api/roux/sms/twilio"
	form := neturl.Values{"From": {from}, "To": {"+16145550100"}, "Body": {body}, "MessageSid": {"SMin"}}
	keys := slices.Sorted(maps.Keys(form))
	mac := hmac.New(sha1.New, []byte(textInToken))
	mac.Write([]byte(url))
	for _, k := range keys {
		mac.Write([]byte(k + form.Get(k)))
	}
	r := httptest.NewRequest(http.MethodPost, url, strings.NewReader(form.Encode()))
	r.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	r.Header.Set("X-Twilio-Signature", base64.StdEncoding.EncodeToString(mac.Sum(nil)))
	if err := sms.TwilioWebhook(a.texter, textInToken, url)(httptest.NewRecorder(), r); err != nil {
		a.T.Fatalf("rouxtest: the text in from %s: %v", from, err)
	}
}

// Role makes a role, if there is none of that name, and grants it the permissions. OWNER exists
// already and holds every permission.
func (a *App) Role(name string, permissions ...string) {
	a.T.Helper()
	ctx := context.Background()
	if _, err := a.Pool.Exec(ctx, `insert into roux_role (id, name) values ($1, $2) on conflict (name) do nothing`, uuid.New(), name); err != nil {
		a.T.Fatal(err)
	}
	for _, p := range permissions {
		if _, err := a.Pool.Exec(ctx, `
			insert into roux_role_permission (role_id, permission)
			select id, $2 from roux_role where name = $1
			on conflict do nothing`, name, p); err != nil {
			a.T.Fatal(err)
		}
	}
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
	r, found, err := authz.FindRole(ctx, a.Pool, role)
	if err != nil || !found {
		a.T.Fatalf("rouxtest: no role %s (make it with Role): %v", role, err)
	}
	if err := authz.Assign(ctx, a.Pool, id, r.ID); err != nil {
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

// Migrate applies more migrations: an application's own that grant to roles a test makes first.
func (a *App) Migrate(migrations ...pgdb.Migration) {
	a.T.Helper()
	if err := pgdb.Migrate(context.Background(), a.Pool, migrations...); err != nil {
		a.T.Fatal(err)
	}
}

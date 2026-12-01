package passkey_test

import (
	"context"
	"errors"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/jwcarman/roux/authn"
	"github.com/jwcarman/roux/authn/authntest"
	"github.com/jwcarman/roux/authn/emaillink"
	"github.com/jwcarman/roux/authn/passkey"
	"github.com/jwcarman/roux/authn/passkey/passkeytest"
	"github.com/jwcarman/roux/mail"
	"github.com/jwcarman/roux/outbox"
)

const (
	origin = "http://localhost:8080"
	rpID   = "localhost"
)

// mailbox is the email provider behind the outbox: it keeps what would have been emailed, or refuses
// every email while failing.
type mailbox struct {
	mu   sync.Mutex
	msgs []mail.Message
	fail bool
	box  *outbox.Outbox
}

func (*mailbox) Name() string { return "mailbox" }

func (o *mailbox) SendEmail(_ context.Context, m mail.Message) (string, error) {
	o.mu.Lock()
	defer o.mu.Unlock()
	if o.fail {
		return "", outbox.Permanent(errors.New("the mail server refused it"))
	}
	o.msgs = append(o.msgs, m)
	return "MB-" + m.ID.String(), nil
}

// all waits for the outbox to deliver what it holds, then is every email delivered, oldest first.
func (o *mailbox) all() []mail.Message {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := o.box.Wait(ctx); err != nil {
		panic(err)
	}
	o.mu.Lock()
	defer o.mu.Unlock()
	return append([]mail.Message(nil), o.msgs...)
}

func (o *mailbox) failing(v bool) { o.mu.Lock(); o.fail = v; o.mu.Unlock() }

// opened opens the mailbox's outbox on the test's database and starts it until the test ends.
func (o *mailbox) opened(t *testing.T, pool *pgxpool.Pool) {
	t.Helper()
	o.box.UseEmail(o)
	if err := o.box.Open(context.Background(), pool); err != nil {
		t.Fatal(err)
	}
	if err := o.box.Start(context.Background()); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = o.box.Stop(context.Background()) })
}

type fx struct {
	*authntest.Env
	pk    *passkey.Method
	email *emaillink.Method
	out   *mailbox
	auth  *passkeytest.Authenticator
}

func setup(t *testing.T) *fx { return build(t, false) }

// build is setup with a say in whether who marks every cookie Secure.
func build(t *testing.T, secure bool) *fx {
	t.Helper()
	clk := authntest.NewClock()
	out := &mailbox{box: outbox.New(outbox.Config{Clock: clk.Now, PollOnly: true, Workers: 2})}
	email, err := emaillink.New(emaillink.Config{
		LinkBaseURL: "http://app.test/signin/link", CodeSecret: strings.Repeat("s", 40),
		AppName: "Acme Gym", Outbox: out.box, Clock: clk.Now,
	})
	if err != nil {
		t.Fatal(err)
	}
	pk, err := passkey.New(passkey.Config{
		RPID: rpID, RPName: "Acme Gym", AllowedOrigins: []string{origin},
		NameFor: email.AddressFor, Notify: email.PasskeyAdded, Clock: clk.Now,
	})
	if err != nil {
		t.Fatal(err)
	}
	env := authntest.NewWithConfig(t, "passkey", clk, func(c *authn.Config) { c.SecureCookies = secure }, []authn.Method{email, pk}, emaillink.Migration, passkey.Migration, outbox.Migration)
	out.opened(t, env.Pool)
	env.Serve()
	t.Cleanup(func() { pk.Wait(); email.Wait() })
	return &fx{Env: env, pk: pk, email: email, out: out, auth: passkeytest.New(t, origin, rpID)}
}

// person is an identity with an email address, and a browser signed in as them.
func (f *fx) person(address string) (uuid.UUID, *authntest.Browser) {
	f.T.Helper()
	id, _, err := f.email.EnsureIdentity(context.Background(), address)
	if err != nil {
		f.T.Fatal(err)
	}
	return id, f.SignedIn(id)
}

// register adds a passkey through the endpoints, as the browser does.
func (f *fx) register(b *authntest.Browser, label string, tw passkeytest.Tweaks) authntest.Reply {
	f.T.Helper()
	opts := b.Post("/api/roux/auth/me/passkeys/options", nil)
	if opts.StatusCode != 200 {
		f.T.Fatalf("registration options: %d %s", opts.StatusCode, opts.Body)
	}
	return b.Post("/api/roux/auth/me/passkeys", map[string]any{"publicKey": map[string]any{
		"credential": f.auth.Create(opts.Body, tw), "label": label,
	}})
}

// signIn signs a signed-out browser in with the authenticator's passkey.
func (f *fx) signIn(b *authntest.Browser, tw passkeytest.Tweaks) authntest.Reply {
	f.T.Helper()
	opts := b.Post("/api/roux/auth/passkey/sign-in/options", nil)
	if opts.StatusCode != 200 {
		f.T.Fatalf("sign-in options: %d %s", opts.StatusCode, opts.Body)
	}
	return b.Post("/api/roux/auth/passkey/sign-in", f.auth.Get(opts.Body, tw))
}

func (f *fx) count(sql string, args ...any) int {
	f.T.Helper()
	var n int
	if err := f.Pool.QueryRow(context.Background(), sql, args...).Scan(&n); err != nil {
		f.T.Fatal(err)
	}
	return n
}

func (f *fx) advance(d time.Duration) { f.Clock.Advance(d) }

// Package authntest is for tests of code that sits behind authn: a database schema of
// its own, who mounted on a mux, and browsers that are already signed in as someone
// with the permissions the test names, without an email in sight. Sessions are real
// (the same rows, the same checks); only the proof of who they belong to is skipped.
package authntest

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/http/httptest"
	"net/url"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/jwcarman/roux/api"
	"github.com/jwcarman/roux/authn"
	"github.com/jwcarman/roux/authz"
	"github.com/jwcarman/roux/pgdb"
	"github.com/jwcarman/roux/pgtest"
)

// Clock is a time source a test moves by hand.
type Clock struct {
	mu sync.Mutex
	t  time.Time
}

func (c *Clock) Now() time.Time { c.mu.Lock(); defer c.mu.Unlock(); return c.t }

// Advance moves the clock forward.
func (c *Clock) Advance(d time.Duration) { c.mu.Lock(); defer c.mu.Unlock(); c.t = c.t.Add(d) }

// Env is who on a mux over a database of the test's own.
type Env struct {
	T      *testing.T
	Pool   *pgxpool.Pool
	Mux    *api.Mux
	Host   *authn.Host
	Clock  *Clock
	Server *httptest.Server

	// roles is the roles Declare and Identity made: held in memory, as app.json's are.
	rolesMu sync.Mutex
	roles   map[string]authz.Role
}

// NewClock returns a clock at a fixed moment (2026-11-24 12:00 UTC), for a test that
// must hand the same clock to who and to the sign-in methods it builds.
func NewClock() *Clock { return &Clock{t: time.Date(2026, 11, 24, 12, 0, 0, 0, time.UTC)} }

// New is a database of the test's own with sign-in's and permissions' tables and the given migrations
// (pgtest.Pool). Register routes on e.Mux, then call e.Serve().
func New(t *testing.T, migrations ...pgdb.Migration) *Env {
	t.Helper()
	return NewWith(t, NewClock(), nil, migrations...)
}

// NewWith is New with the clock the test already shares with its sign-in methods,
// and those methods mounted.
func NewWith(t *testing.T, clk *Clock, methods []authn.Method, migrations ...pgdb.Migration) *Env {
	t.Helper()
	return NewWithConfig(t, clk, nil, methods, migrations...)
}

// NewWithConfig is NewWith with a say in roux's configuration: tune adjusts what the test
// would otherwise get (the pool, the clock and the permissions are already set).
func NewWithConfig(t *testing.T, clk *Clock, tune func(*authn.Config), methods []authn.Method, migrations ...pgdb.Migration) *Env {
	t.Helper()
	pool := pgtest.Pool(t, append([]pgdb.Migration{authn.Migration, authz.Migration}, migrations...)...)
	mux := api.NewMux()
	e := &Env{T: t, Pool: pool, Mux: mux, Clock: clk, roles: map[string]authz.Role{}}
	cfg := authn.Config{Pool: pool, Clock: clk.Now, Access: e.access}
	if tune != nil {
		tune(&cfg)
	}
	host, err := authn.Register(mux, cfg, methods...)
	if err != nil {
		t.Fatal(err)
	}
	e.Host = host
	return e
}

// Declare makes roles known to the Env's sign-in, as an app's app.json declares them (replacing one
// with the same id): who holds one holds its Permissions.
func (e *Env) Declare(roles ...authz.Role) {
	e.rolesMu.Lock()
	defer e.rolesMu.Unlock()
	for _, r := range roles {
		e.roles[r.ID] = r
	}
}

// access is authz.Service.AccessOf over the roles Declare and Identity made.
func (e *Env) access(ctx context.Context, identityID uuid.UUID) (authn.Access, error) {
	e.rolesMu.Lock()
	roles := make([]authz.Role, 0, len(e.roles))
	for _, r := range e.roles {
		roles = append(roles, r)
	}
	e.rolesMu.Unlock()
	return authz.Service{Pool: e.Pool, Roles: authz.NewRoles(roles)}.AccessOf(ctx, identityID)
}

// Serve starts the server; call it after registering routes.
func (e *Env) Serve() *Env {
	e.Server = httptest.NewServer(e.Mux)
	e.T.Cleanup(e.Server.Close)
	return e
}

// Identity makes an active identity holding a role of its own with the permissions, held in the
// Env's memory as app.json's roles are in an app's.
func (e *Env) Identity(permissions ...string) uuid.UUID {
	e.T.Helper()
	ctx := context.Background()
	id, err := authn.CreateIdentity(ctx, e.Pool, e.Clock.Now())
	if err != nil {
		e.T.Fatal(err)
	}
	if len(permissions) > 0 {
		role := "test-" + uuid.NewString()
		e.rolesMu.Lock()
		e.roles[role] = authz.Role{ID: role, Name: role, Permissions: slices.Sorted(slices.Values(permissions))}
		e.rolesMu.Unlock()
		if err := authz.Give(ctx, e.Pool, id, role); err != nil {
			e.T.Fatal(err)
		}
	}
	return id
}

// SignedIn returns a browser signed in as the identity, through a credential linked to it.
func (e *Env) SignedIn(identityID uuid.UUID) *Browser {
	e.T.Helper()
	ctx := context.Background()
	credentialID := uuid.New()
	if err := authn.LinkCredential(ctx, e.Pool, credentialID, identityID); err != nil {
		e.T.Fatal(err)
	}
	cookie, err := e.Host.CreateSession(ctx, identityID, credentialID, "email-link", "whotest")
	if err != nil {
		e.T.Fatal(err)
	}
	b := e.Browser()
	b.SetCookie(authn.SessionCookie, cookie)
	return b
}

// Browser is a client with cookies that sends the CSRF header as roux-web's client does.
type Browser struct {
	T    *testing.T
	Base string
	jar  http.CookieJar
	http *http.Client
}

// Browser returns a signed-out browser.
func (e *Env) Browser() *Browser {
	jar, _ := cookiejar.New(nil)
	return &Browser{
		T: e.T, Base: e.Server.URL, jar: jar,
		http: &http.Client{Jar: jar, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }},
	}
}

// Cookie returns the named cookie's value, or "".
func (b *Browser) Cookie(name string) string {
	u, _ := url.Parse(b.Base)
	for _, c := range b.jar.Cookies(u) {
		if c.Name == name {
			return c.Value
		}
	}
	return ""
}

// SetCookie plants a cookie.
func (b *Browser) SetCookie(name, value string) {
	u, _ := url.Parse(b.Base)
	b.jar.SetCookies(u, []*http.Cookie{{Name: name, Value: value, Path: "/"}})
}

// Reply is a response with its body read.
type Reply struct {
	*http.Response
	Body []byte
}

// Want fails the test, naming what was asked and showing the answer, unless the status is the
// one wanted; it returns the reply for the checks that follow.
func (r Reply) Want(t *testing.T, status int, what string) Reply {
	t.Helper()
	if r.StatusCode != status {
		t.Fatalf("%s: want %d, got %d %s", what, status, r.StatusCode, r.Body)
	}
	return r
}

// JSON decodes the body into a map.
func (r Reply) JSON(t *testing.T) map[string]any {
	t.Helper()
	var m map[string]any
	if err := json.Unmarshal(r.Body, &m); err != nil {
		t.Fatalf("body %q: %v", r.Body, err)
	}
	return m
}

// Decode decodes the body into v.
func (r Reply) Decode(t *testing.T, v any) {
	t.Helper()
	if err := json.Unmarshal(r.Body, v); err != nil {
		t.Fatalf("body %q: %v", r.Body, err)
	}
}

// Do sends a request. A body that is a string is sent as is; anything else as JSON.
// With csrf, the XSRF-TOKEN cookie is fetched first if there is none, and sent back
// in the header.
func (b *Browser) Do(method, path string, body any, csrf bool) Reply {
	b.T.Helper()
	var rd io.Reader
	switch v := body.(type) {
	case nil:
	case string:
		rd = strings.NewReader(v)
	default:
		raw, _ := json.Marshal(v)
		rd = bytes.NewReader(raw)
	}
	req, _ := http.NewRequest(method, b.Base+path, rd)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	if csrf {
		if b.Cookie("XSRF-TOKEN") == "" {
			b.Do("GET", "/api/roux/auth/sign-in", nil, false)
		}
		req.Header.Set("X-XSRF-TOKEN", b.Cookie("XSRF-TOKEN"))
	}
	res, err := b.http.Do(req)
	if err != nil {
		b.T.Fatal(err)
	}
	raw, err := io.ReadAll(res.Body)
	if err == nil {
		err = res.Body.Close()
	}
	if err != nil {
		b.T.Fatal(err)
	}
	return Reply{Response: res, Body: raw}
}

// DoWith sends a request with extra headers (an Accept, say), without CSRF.
func (b *Browser) DoWith(method, path string, headers map[string]string) Reply {
	b.T.Helper()
	return b.DoJSONWith(method, path, nil, headers)
}

// DoJSONWith is DoWith with a JSON body (a string is sent as it is), for a client that signs in
// by a header (an API key, a bearer token) and so sends no CSRF token.
func (b *Browser) DoJSONWith(method, path string, body any, headers map[string]string) Reply {
	b.T.Helper()
	var rd io.Reader
	switch v := body.(type) {
	case nil:
	case string:
		rd = strings.NewReader(v)
	default:
		raw, _ := json.Marshal(v)
		rd = bytes.NewReader(raw)
	}
	req, _ := http.NewRequest(method, b.Base+path, rd)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	res, err := b.http.Do(req)
	if err != nil {
		b.T.Fatal(err)
	}
	raw, err := io.ReadAll(res.Body)
	if err == nil {
		err = res.Body.Close()
	}
	if err != nil {
		b.T.Fatal(err)
	}
	return Reply{Response: res, Body: raw}
}

func (b *Browser) Get(path string) Reply            { return b.Do("GET", path, nil, false) }
func (b *Browser) Post(path string, body any) Reply { return b.Do("POST", path, body, true) }
func (b *Browser) Put(path string, body any) Reply  { return b.Do("PUT", path, body, true) }
func (b *Browser) Delete(path string) Reply         { return b.Do("DELETE", path, nil, true) }

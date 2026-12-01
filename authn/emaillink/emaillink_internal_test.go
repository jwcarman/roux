package emaillink

import (
	"context"
	"fmt"
	"io/fs"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/google/uuid"

	"github.com/jwcarman/roux/mail"
)

func TestNormalizeCode(t *testing.T) {
	cases := []struct {
		in     string
		length int
		want   string
		ok     bool
	}{
		{"K7F2QM", 6, "K7F2QM", true},
		{"K7F-2QM", 6, "K7F2QM", true},
		{"k7f 2qm", 6, "K7F2QM", true},
		{"  k7f--2qm  ", 6, "K7F2QM", true},
		{"o0il1L", 6, "001111", true}, // O reads as 0; I and L read as 1
		{"K7F2Q", 6, "", false},       // too short
		{"K7F2QMX", 6, "", false},     // too long
		{"K7F2QU", 6, "", false},      // U is not in the alphabet
		{"K7F2Q!", 6, "", false},
		{"K7F2QÉ", 6, "", false}, // non-ASCII
		{"", 6, "", false},
		{strings.Repeat("A", 65), 6, "", false}, // over the raw length cap
		{"ABCD-EFGH", 8, "ABCDEFGH", true},
	}
	for _, c := range cases {
		got, ok := normalizeCode(c.in, c.length)
		if got != c.want || ok != c.ok {
			t.Errorf("normalizeCode(%q, %d) = %q, %v; want %q, %v", c.in, c.length, got, ok, c.want, c.ok)
		}
	}
}

func TestFormatCode(t *testing.T) {
	for in, want := range map[string]string{"K7F2QM": "K7F-2QM", "ABCDEFGH": "ABCD-EFGH", "ABCDEFG": "ABCD-EFG"} {
		if got := formatCode(in); got != want {
			t.Errorf("formatCode(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestNewCodeIsUniformAndInTheAlphabet(t *testing.T) {
	const n = 64000
	counts := map[byte]int{}
	for i := 0; i < n/8; i++ {
		code := newCode(8)
		if len(code) != 8 {
			t.Fatalf("length %d", len(code))
		}
		if _, ok := normalizeCode(code, 8); !ok {
			t.Fatalf("code %q does not survive its own normalization", code)
		}
		for j := 0; j < len(code); j++ {
			counts[code[j]]++
		}
	}
	if len(counts) != 32 {
		t.Fatalf("saw %d distinct characters, want 32", len(counts))
	}
	// 2000 expected each (sd ~44): a bias would show far outside this band.
	for c, k := range counts {
		if k < 1700 || k > 2300 {
			t.Errorf("character %q appeared %d times of %d, expected about 2000", c, k, n)
		}
	}
}

func TestNewTokenIsLongURLSafeAndUnique(t *testing.T) {
	seen := map[string]bool{}
	for i := 0; i < 1000; i++ {
		tok := newToken()
		if len(tok) != 43 || strings.ContainsAny(tok, "+/=#&? ") {
			t.Fatalf("token %q: want 43 URL-safe characters", tok)
		}
		if seen[tok] {
			t.Fatal("duplicate token")
		}
		seen[tok] = true
	}
}

func TestHasherBindsSecretCredentialAndCode(t *testing.T) {
	a, b := uuid.New(), uuid.New()
	h := hasher{key: []byte(strings.Repeat("s", 32))}
	base := h.hash(a, "K7F2QM")
	if len(base) != 64 || base != h.hash(a, "K7F2QM") {
		t.Fatalf("hash %q should be 64 hex chars and deterministic", base)
	}
	if base == h.hash(b, "K7F2QM") {
		t.Error("the credential id must be part of the hash")
	}
	if base == h.hash(a, "K7F2QN") {
		t.Error("the code must be part of the hash")
	}
	if base == (hasher{key: []byte(strings.Repeat("t", 32))}).hash(a, "K7F2QM") {
		t.Error("the secret must be part of the hash")
	}
}

func TestLooksLikeAnAddress(t *testing.T) {
	good := []string{"a@b.co", "User.Name+tag@Example.com", "  padded@example.com  ", "trailing@example.com\n"} // ends are trimmed
	bad := []string{
		"", "a", "a@", "@b.co", "a b@c.d", "Name <a@b.co>", "a@b.co, c@d.ef", "a@b.co;c@d.ef",
		"a@b.co\nBcc: x@y.z", "a@b.co\r\nBcc: x@y.z", "<a@b.co>", strings.Repeat("a", 320) + "@b.co",
	}
	for _, s := range good {
		if !looksLikeAnAddress(s) {
			t.Errorf("%q should be accepted", s)
		}
	}
	for _, s := range bad {
		if looksLikeAnAddress(s) {
			t.Errorf("%q should be refused", s)
		}
	}
	if normalizeAddress("  User@Example.COM ") != "user@example.com" {
		t.Error("addresses are trimmed and lower-cased")
	}
}

func okSender() mail.Sender {
	return mail.SenderFunc(func(context.Context, mail.Message) error { return nil })
}

func TestConfigValidation(t *testing.T) {
	good := Config{LinkBaseURL: "http://localhost:8080/signin/link", CodeSecret: strings.Repeat("x", 32), Sender: okSender()}
	if _, err := New(good); err != nil {
		t.Fatalf("a minimal config must be accepted: %v", err)
	}

	cases := []struct {
		name   string
		mutate func(*Config)
		want   string
	}{
		{"no link base url", func(c *Config) { c.LinkBaseURL = " " }, "LinkBaseURL is required"},
		{"link base url with fragment", func(c *Config) { c.LinkBaseURL = "http://x/y#z" }, "no query or fragment"},
		{"code length", func(c *Config) { c.CodeLength = 5 }, "CodeLength must be at least 6"},
		{"max attempts", func(c *Config) { c.CodeMaxAttempts = -1 }, "CodeMaxAttempts must be at least 1"},
		{"no secret", func(c *Config) { c.CodeSecret = "" }, "CodeSecret is required"},
		{"short secret", func(c *Config) { c.CodeSecret = "short" }, "at least 32 characters"},
		{"unresolved placeholder", func(c *Config) { c.CodeSecret = "${CODE_SECRET}" }, "unresolved placeholder"},
		{"resend longer than ttl", func(c *Config) { c.ResendInterval = 10 * time.Minute }, "must not be longer than TokenTTL"},
		{"no sender", func(c *Config) { c.Sender = nil }, "Sender is required"},
	}
	for _, c := range cases {
		cfg := good
		c.mutate(&cfg)
		if _, err := New(cfg); err == nil || !strings.Contains(err.Error(), c.want) {
			t.Errorf("%s: err = %v, want containing %q", c.name, err, c.want)
		}
	}

	// Defaults are roux's.
	m, _ := New(good)
	if m.cfg.CodeLength != 6 || m.cfg.CodeMaxAttempts != 5 || m.cfg.TokenTTL != 5*time.Minute || m.cfg.ResendInterval != time.Minute {
		t.Errorf("defaults: %+v", m.cfg)
	}
	// A logged config must not leak the secret.
	if s := fmt.Sprintf("%v %+v %s", m.cfg, m.cfg, m.cfg); strings.Contains(s, strings.Repeat("x", 32)) {
		t.Errorf("config printed its secret: %s", s)
	}
}

func TestExpiresIn(t *testing.T) {
	for d, want := range map[time.Duration]string{
		5 * time.Minute: "5 minutes", time.Minute: "1 minute", 90 * time.Second: "2 minutes",
		30 * time.Second: "30 seconds", time.Second: "1 second",
	} {
		if got := expiresIn(d); got != want {
			t.Errorf("expiresIn(%s) = %q, want %q", d, got, want)
		}
	}
}

func TestSignInMessage(t *testing.T) {
	m := stock(t, emailSignIn, "ada@example.com", mailData{App: "Acme Gym", BrandColor: "#3b82f6",
		Link: "http://x/signin/link#token=abc", Code: "K7F-2QM", ExpiresIn: expiresIn(5 * time.Minute)})
	if m.To != "ada@example.com" || m.Subject != "Sign in to Acme Gym" {
		t.Fatalf("%+v", m)
	}
	for _, want := range []string{"Acme Gym", "Sign in: http://x/signin/link#token=abc", "Or enter this code: K7F-2QM", "expire in 5 minutes and work once"} {
		if !strings.Contains(m.Text, want) {
			t.Errorf("text lacks %q:\n%s", want, m.Text)
		}
	}
	for _, want := range []string{"Acme Gym", `href="http://x/signin/link#token=abc"`, "K7F-2QM", "5 minutes"} {
		if !strings.Contains(m.HTML, want) {
			t.Errorf("html lacks %q", want)
		}
	}

	// Hostile values cannot break out of the HTML.
	h := stock(t, emailSignIn, "a@b.co", mailData{App: `<script>alert(1)</script>`, BrandColor: `red"onload="x`,
		Link: `http://x/"><script>alert(2)</script>`, Code: "K7F-2QM", ExpiresIn: "1 minute"})
	if strings.Contains(h.HTML, "<script>") || strings.Contains(h.HTML, `"onload=`) {
		t.Errorf("html injection survived:\n%s", h.HTML)
	}
}

// stock renders one of roux's own emails.
func stock(t *testing.T, name, to string, d mailData) mail.Message {
	t.Helper()
	ts, err := loadTemplates(nil)
	if err != nil {
		t.Fatal(err)
	}
	m, err := ts[name].render(to, d)
	if err != nil {
		t.Fatal(err)
	}
	return m
}

func TestAnAppsTemplateReplacesRouxsByName(t *testing.T) {
	own := fstest.MapFS{
		"sign-in.txt":  {Data: []byte("{{define \"subject\"}}Your link for\n {{.App}}{{end}}Go: {{.Link}}\n")},
		"sign-in.html": {Data: []byte(`{{define "body"}}<p>Go to <a href="{{.Link}}">{{.App}}</a></p>{{end}}`)},
	}
	ts, err := loadTemplates(own)
	if err != nil {
		t.Fatal(err)
	}
	m, err := ts[emailSignIn].render("a@b.co", mailData{App: "Tea & Co", BrandColor: "#000000", Link: "http://x/l#token=t"})
	if err != nil {
		t.Fatal(err)
	}
	if m.Subject != "Your link for Tea & Co" || m.Text != "Go: http://x/l#token=t\n" {
		t.Errorf("%q / %q", m.Subject, m.Text)
	}
	if !strings.Contains(m.HTML, `<p>Go to <a href="http://x/l#token=t">Tea &amp; Co</a></p>`) || !strings.Contains(m.HTML, "<!DOCTYPE html>") {
		t.Errorf("the app's body, in roux's layout, escaped:\n%s", m.HTML)
	}
	inv, err := ts[emailInvitation].render("a@b.co", mailData{App: "Tea & Co"})
	if err != nil || inv.Subject != "You've been invited to Tea & Co" {
		t.Errorf("an email the app does not override stays roux's: %q %v", inv.Subject, err)
	}
}

func TestATemplateThatCannotRenderStopsStartup(t *testing.T) {
	for _, tc := range []struct {
		files fs.FS
		want  string
	}{
		{fstest.MapFS{"invitation.txt": {Data: []byte("Hello {{.App}}")}}, "invitation.txt has no subject"},
		{fstest.MapFS{"invitation.html": {Data: []byte("<p>{{.App}}</p>")}}, "invitation.html has no body"},
		{fstest.MapFS{"passkey-added.txt": {Data: []byte(`{{define "subject"}}x{{end}}{{.Passcode}}`)}}, "the passkey-added email does not render"},
		{fstest.MapFS{"layout.html": {Data: []byte("{{.App")}}, "layout.html"},
		{fstest.MapFS{"sign-in.txt": {Data: []byte("{{if}}")}}, "sign-in.txt"},
		{fstest.MapFS{"sign-in.html": {Data: []byte("{{end}}")}}, "sign-in.html"},
		{fstest.MapFS{"sign-in.txt": {Mode: fs.ModeDir}}, "reading sign-in.txt from Templates"},
		{fstest.MapFS{"sign-in.html": {Mode: fs.ModeDir}}, "reading sign-in.html from Templates"},
		{fstest.MapFS{"layout.html": {Mode: fs.ModeDir}}, "reading layout.html from the app's emails"},
		{fstest.MapFS{"signin.txt": {Data: []byte("x")}, "README.md": {Data: []byte("x")}}, "Templates has signin.txt, which is no email roux sends"},
		{badDir{}, "reading Templates"},
	} {
		if _, err := loadTemplates(tc.files); err == nil || !strings.Contains(err.Error(), tc.want) {
			t.Errorf("want an error naming %q, got %v", tc.want, err)
		}
	}
}

func TestATemplateThatFailsOnSomeDataIsAnErrorNotAMessage(t *testing.T) {
	fails := "{{if .Change}}{{.Change.Nope}}{{end}}"
	for _, own := range []fstest.MapFS{
		{"address-confirmation.txt": {Data: []byte(`{{define "subject"}}` + fails + `{{end}}x`)}},
		{"address-confirmation.txt": {Data: []byte(`{{define "subject"}}x{{end}}` + fails)}},
		{"address-confirmation.html": {Data: []byte(`{{define "body"}}` + fails + `{{end}}`)}},
	} {
		ts, err := loadTemplates(own)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := ts[emailAddressConfirmation].render("a@b.co", mailData{Change: true}); err == nil {
			t.Errorf("%v rendered", own)
		}
		m := &Method{templates: ts}
		if err := m.notify(t.Context(), emailAddressConfirmation, "a@b.co", mailData{Change: true}); err == nil {
			t.Errorf("%v was sent", own)
		}
	}
}

// badDir is a file system whose top directory cannot be read.
type badDir struct{}

func (badDir) Open(string) (fs.File, error) { return nil, fs.ErrPermission }

func TestEveryStockEmailRendersCleanly(t *testing.T) {
	ts, err := loadTemplates(nil)
	if err != nil {
		t.Fatal(err)
	}
	for _, change := range []bool{false, true} {
		for _, name := range emailNames {
			d := sampleData
			d.Change = change
			m, err := ts[name].render("a@b.co", d)
			if err != nil {
				t.Fatal(name, err)
			}
			for _, part := range []string{m.Subject, m.Text, m.HTML} {
				// %!( was a format string's missing verb, shown in the address confirmation email.
				if strings.Contains(part, "%!") || strings.Contains(part, "<no value>") || strings.TrimSpace(part) == "" {
					t.Errorf("%s (change %v):\n%s", name, change, part)
				}
			}
		}
	}
}

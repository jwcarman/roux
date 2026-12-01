package app_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/jwcarman/roux/api"
	"github.com/jwcarman/roux/app"
	"github.com/jwcarman/roux/pgtest"
)

func TestUnsetProvidersOnHTTPAreTheInbox(t *testing.T) {
	t.Setenv("PUBLIC_URL", "http://localhost:8080")
	e := emailLink(t)
	if got := app.MailProvider(e); got != "inbox" {
		t.Fatalf("mail provider %q", got)
	}
	s, err := app.SMSWith(e, 1)
	if err != nil || app.SMSProvider(s) != "inbox" {
		t.Fatalf("sms provider %q, %v", app.SMSProvider(s), err)
	}
}

func TestProvidersOnHTTPS(t *testing.T) {
	t.Setenv("CODE_SECRET", secret)
	t.Setenv("PUBLIC_URL", "https://app.example.com")
	_, err := app.EmailLinkFromEnv("Acme", nil)
	wantError(t, err, "MAIL_PROVIDER", "resend, smtp, inbox")

	t.Setenv("MAIL_PROVIDER", "inbox")
	e, err := app.EmailLinkFromEnv("Acme", nil)
	if err != nil || app.MailProvider(e) != "inbox" {
		t.Fatalf("MAIL_PROVIDER=inbox on https: %v", err)
	}
	_, err = app.SMSWith(e, 1)
	wantError(t, err, "SMS_PROVIDER", "twilio, inbox")
	t.Setenv("SMS_PROVIDER", "inbox")
	if s, err := app.SMSWith(e, 1); err != nil || app.SMSProvider(s) != "inbox" {
		t.Fatalf("SMS_PROVIDER=inbox on https: %v", err)
	}
}

func TestResendSettingsAreRequired(t *testing.T) {
	t.Setenv("CODE_SECRET", secret)
	t.Setenv("MAIL_PROVIDER", "resend")
	t.Setenv("RESEND_API_KEY", "re_key")
	t.Setenv("RESEND_WEBHOOK_SECRET", "whsec_c2VjcmV0")
	t.Setenv("MAIL_FROM", "Northside <hello@northside.test>")
	e, err := app.EmailLinkFromEnv("Acme", nil)
	if err != nil || app.MailProvider(e) != "resend" {
		t.Fatalf("resend: %v", err)
	}
	for _, name := range []string{"RESEND_API_KEY", "RESEND_WEBHOOK_SECRET", "MAIL_FROM"} {
		t.Run(name, func(t *testing.T) {
			t.Setenv(name, "")
			_, err := app.EmailLinkFromEnv("Acme", nil)
			wantError(t, err, name, "MAIL_PROVIDER=resend")
		})
	}
}

func TestSMTPNeedsItsAddress(t *testing.T) {
	t.Setenv("CODE_SECRET", secret)
	t.Setenv("MAIL_PROVIDER", "smtp")
	_, err := app.EmailLinkFromEnv("Acme", nil)
	wantError(t, err, "SMTP_ADDR", "MAIL_PROVIDER=smtp")
}

func TestAnUnknownMailProviderIsNamed(t *testing.T) {
	t.Setenv("CODE_SECRET", secret)
	t.Setenv("MAIL_PROVIDER", "pigeon")
	_, err := app.EmailLinkFromEnv("Acme", nil)
	wantError(t, err, `MAIL_PROVIDER is "pigeon"`, "resend, smtp, inbox")
}

// mounted is the email and texts modules mounted on a fresh database, started and drained, with what
// they logged.
func mounted(t *testing.T, schema string) (*app.Kit, string) {
	t.Helper()
	return mountedWith(t, schema, emailLink(t), 1)
}

// mountedWith is mounted for the email module e and an app that defines that many texts.
func mountedWith(t *testing.T, schema string, e *app.EmailLink, texts int) (*app.Kit, string) {
	t.Helper()
	s, err := app.SMSWith(e, texts)
	if err != nil {
		t.Fatal(err)
	}
	k := &app.Kit{Mux: api.NewMux(), AppName: "Acme", Pool: pgtest.Pool(t, schema)}
	if err := app.MigrateModules(context.Background(), k, e, s); err != nil {
		t.Fatal(err)
	}
	out := logged(t, func() {
		for _, m := range []interface {
			Mount(context.Context, *app.Kit) error
		}{e, s} {
			if err := m.Mount(context.Background(), k); err != nil {
				t.Fatal(err)
			}
		}
		if err := e.Start(context.Background(), k); err != nil {
			t.Fatal(err)
		}
		e.Drain()
	})
	return k, out
}

func TestTheInboxWarnsAndTheLogNamesTheProviders(t *testing.T) {
	_, out := mounted(t, "app_inbox_warn")
	for _, want := range []string{"level=WARN", "the inbox shows every email and text, sign-in links included, to anyone who can reach this server: use it only with test data",
		"delivery", "email=inbox", "texts=inbox"} {
		if !strings.Contains(out, want) {
			t.Errorf("the log has no %q:\n%s", want, out)
		}
	}
}

func TestTheInboxIsServedWhenItIsTheProvider(t *testing.T) {
	k, _ := mounted(t, "app_inbox_page")
	for _, path := range []string{"/api/roux/inbox", "/api/roux/inbox/messages"} {
		w := httptest.NewRecorder()
		k.Mux.ServeHTTP(w, httptest.NewRequest(http.MethodGet, path, nil))
		if w.Code != http.StatusOK {
			t.Errorf("%s: %d", path, w.Code)
		}
	}
	if k.Outbox == nil || k.Mail == nil || k.SMS == nil {
		t.Fatal("the kit lacks the outbox, the mailer or the texter")
	}
}

func TestNoInboxBehindHTTPSWhenNoProviderIsTheInbox(t *testing.T) {
	t.Setenv("CODE_SECRET", secret)
	t.Setenv("PUBLIC_URL", "https://app.example.com")
	t.Setenv("MAIL_PROVIDER", "resend")
	t.Setenv("RESEND_API_KEY", "re_key")
	t.Setenv("RESEND_WEBHOOK_SECRET", "whsec_c2VjcmV0")
	t.Setenv("MAIL_FROM", "Northside <hello@northside.test>")
	e, err := app.EmailLinkFromEnv("Acme", nil)
	if err != nil {
		t.Fatal(err)
	}
	k, out := mountedWith(t, "app_no_inbox", e, 0)
	for _, path := range []string{"/api/roux/inbox", "/api/roux/inbox/messages"} {
		w := httptest.NewRecorder()
		k.Mux.ServeHTTP(w, httptest.NewRequest(http.MethodGet, path, nil))
		if w.Code != http.StatusNotFound {
			t.Errorf("%s answered %d: the inbox shows sign-in links, so it is served only when chosen", path, w.Code)
		}
	}
	if strings.Contains(out, "level=WARN") || !strings.Contains(out, "texts=off") {
		t.Errorf("an app with no texts and no inbox: texts off, no inbox WARN:\n%s", out)
	}
}

func TestAResendWebhookSecretThatIsNotOneIsRefused(t *testing.T) {
	t.Setenv("CODE_SECRET", secret)
	t.Setenv("MAIL_PROVIDER", "resend")
	t.Setenv("RESEND_API_KEY", "re_key")
	t.Setenv("MAIL_FROM", "Northside <hello@northside.test>")
	for _, bad := range []string{"whsec_not base64!", "c2VjcmV0"} {
		t.Setenv("RESEND_WEBHOOK_SECRET", bad)
		_, err := app.EmailLinkFromEnv("Acme", nil)
		wantError(t, err, "RESEND_WEBHOOK_SECRET", "whsec_")
	}
}

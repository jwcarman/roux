package app_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/jwcarman/roux/api"
	"github.com/jwcarman/roux/app"
)

func TestTwilioNeedsEachOfItsSettings(t *testing.T) {
	e := emailLink(t)
	t.Setenv("SMS_PROVIDER", "twilio")
	t.Setenv("TWILIO_ACCOUNT_SID", "AC123")
	t.Setenv("TWILIO_AUTH_TOKEN", "token")
	t.Setenv("SMS_FROM", "+16145550100")
	if m, err := app.SMSWith(e, 1); err != nil || app.SMSProvider(m) != "twilio" {
		t.Fatalf("twilio: %v", err)
	}
	for _, name := range []string{"TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "SMS_FROM"} {
		t.Run(name, func(t *testing.T) {
			t.Setenv(name, "")
			_, err := app.SMSWith(e, 1)
			wantError(t, err, name)
		})
	}
	t.Setenv("SMS_FROM", "614-555-0100")
	_, err := app.SMSWith(e, 1)
	wantError(t, err, `SMS_FROM is "614-555-0100"`, "+16145550100")
}

func TestAnUnknownProviderIsRefused(t *testing.T) {
	e := emailLink(t)
	t.Setenv("SMS_PROVIDER", "carrier-pigeon")
	_, err := app.SMSWith(e, 1)
	wantError(t, err, `SMS_PROVIDER is "carrier-pigeon"`, "twilio, inbox")
}

func TestADeployedAppThatTextsNeedsAProvider(t *testing.T) {
	e := emailLink(t)
	t.Setenv("PUBLIC_URL", "https://app.example.com")
	_, err := app.SMSWith(e, 1)
	wantError(t, err, "SMS_PROVIDER")
	if _, err := app.SMSWith(e, 0); err != nil {
		t.Fatalf("an app with no texts needs no provider: %v", err)
	}
}

func TestTheRegionIsTheOrganizationsCountry(t *testing.T) {
	e := emailLink(t)
	for locale, want := range map[string]string{"": "US", "en-US": "US", "en-GB": "GB", "de-CH": "CH"} {
		t.Setenv("ORG_LOCALE", locale)
		m, err := app.SMSWith(e, 1)
		if err != nil || app.SMSRegion(m) != want {
			t.Errorf("ORG_LOCALE %q: region %q, %v; want %s", locale, app.SMSRegion(m), err, want)
		}
	}
}

func TestWithTwilioTheModuleServesItsSignedWebhook(t *testing.T) {
	t.Setenv("SMS_PROVIDER", "twilio")
	t.Setenv("TWILIO_ACCOUNT_SID", "AC123")
	t.Setenv("TWILIO_AUTH_TOKEN", "token")
	t.Setenv("SMS_FROM", "+16145550100")
	k, out := mounted(t, "app_sms_twilio")
	w := httptest.NewRecorder()
	k.Mux.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/api/roux/sms/twilio", strings.NewReader("Body=STOP")))
	if w.Code != http.StatusForbidden {
		t.Fatalf("an unsigned request: %d", w.Code)
	}
	if !strings.Contains(out, "texts=twilio") {
		t.Fatalf("the log does not name twilio:\n%s", out)
	}
}

func TestTheSMSModuleNeedsTheEmailModuleMountedFirst(t *testing.T) {
	m, err := app.SMSWith(emailLink(t), 1)
	if err != nil {
		t.Fatal(err)
	}
	if m.Name() != "sms" || len(m.Migrations()) != 1 {
		t.Fatalf("module %q, %d migrations", m.Name(), len(m.Migrations()))
	}
	err = m.Mount(context.Background(), &app.Kit{Mux: api.NewMux(), AppName: "Acme"})
	wantError(t, err, "the email module", "outbox")
}

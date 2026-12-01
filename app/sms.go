package app

import (
	"context"
	"errors"
	"fmt"
	"os"
	"strings"

	"golang.org/x/text/language"

	"github.com/jwcarman/roux/pgdb"
	"github.com/jwcarman/roux/sms"
)

// SMS is the app's texts: Kit.SMS, through Twilio or, in development, Mailpit.
type SMS struct {
	provider string
	twilio   *sms.Twilio
	email    *EmailLink
	region   string
	texter   *sms.Texter
}

func (*SMS) Name() string                 { return "sms" }
func (*SMS) Migrations() []pgdb.Migration { return []pgdb.Migration{sms.Migration} }

// mountsFirst marks texting to mount before the app's features, which send texts from Mount.
func (*SMS) mountsFirst() {
	// Only a marker: Mount sets Kit.SMS, which the app's features read while they mount.
}

// webhookPath is where Twilio reports replies and delivery: PUBLIC_URL + webhookPath is what to give it.
const webhookPath = "/api/roux/sms/twilio"

// Mount sets Kit.SMS before the app's features mount, and serves Twilio's webhook when it is the provider.
func (s *SMS) Mount(_ context.Context, k *Kit) error {
	var sender sms.Sender = s.twilio
	if s.twilio == nil {
		sender = sms.ToMail(s.email.mail)
	}
	texter, err := sms.New(sms.Config{App: k.AppName, Region: s.region, Sender: sender, Pool: k.Pool})
	if err != nil {
		return err
	}
	s.texter, k.SMS = texter, texter
	if s.twilio != nil {
		// Twilio's signature, not a session or a CSRF token, is what this route checks.
		k.Mux.HandleRoux("POST "+webhookPath, sms.TwilioWebhook(texter, s.twilio.AuthToken, PublicURL()+webhookPath))
	}
	return nil
}

// Drain waits for texts accepted a moment ago to go out.
func (s *SMS) Drain() {
	if s.texter != nil {
		s.texter.Wait()
	}
}

// SMSFromEnv is the texts module. With no SMS_PROVIDER, texts go to Mailpit as emails to
// <number>@sms.localhost, through the email module's mail server; an app deployed behind an https://
// PUBLIC_URL that defines any text must name its provider.
//
//	SMS_PROVIDER        twilio (default: none, Mailpit)
//	TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN   the Twilio account's
//	SMS_FROM            the business's Twilio number, in E.164 (+16145550100)
//	ORG_LOCALE          its country is where a number written without + is read (en-US: US)
func SMSFromEnv(email *EmailLink) (*SMS, error) { return smsFromEnv(email, sms.Defined()) }

func smsFromEnv(email *EmailLink, defined int) (*SMS, error) {
	region, _ := language.Make(Getenv("ORG_LOCALE", "en-US")).Region()
	s := &SMS{email: email, region: region.String()}
	switch provider := os.Getenv("SMS_PROVIDER"); provider {
	case "":
		if defined > 0 && strings.HasPrefix(publicURL(), "https://") {
			return nil, errors.New("SMS_PROVIDER is not set, and the app sends texts: name the provider that delivers them " +
				"(SMS_PROVIDER=twilio, with TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and SMS_FROM); only development sends them to Mailpit")
		}
		if email == nil {
			return nil, errors.New("sms: the email module is required: in development texts go to Mailpit as emails")
		}
		s.provider = "mailpit"
	case "twilio":
		tw := &sms.Twilio{AccountSID: os.Getenv("TWILIO_ACCOUNT_SID"), AuthToken: os.Getenv("TWILIO_AUTH_TOKEN"),
			From: os.Getenv("SMS_FROM"), StatusURL: PublicURL() + webhookPath}
		for name, v := range map[string]string{"TWILIO_ACCOUNT_SID": tw.AccountSID, "TWILIO_AUTH_TOKEN": tw.AuthToken, "SMS_FROM": tw.From} {
			if v == "" {
				return nil, fmt.Errorf("%s is required with SMS_PROVIDER=twilio: find it in the Twilio console", name)
			}
		}
		if n, err := sms.Number(tw.From, "US"); err != nil || n != tw.From {
			return nil, fmt.Errorf("SMS_FROM is %q: it must be the business's Twilio number in E.164, such as +16145550100", tw.From)
		}
		s.provider, s.twilio = "twilio", tw
	default:
		return nil, fmt.Errorf("SMS_PROVIDER is %q: the providers roux has are twilio, or none for Mailpit in development", provider)
	}
	return s, nil
}

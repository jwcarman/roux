package app

import (
	"context"
	"errors"
	"fmt"
	"os"
	"strings"

	"golang.org/x/text/language"

	"github.com/jwcarman/roux/outbox"
	"github.com/jwcarman/roux/pgdb"
	"github.com/jwcarman/roux/sms"
)

// SMS is the app's texts: Kit.SMS, delivered by Twilio or the inbox (SMS_PROVIDER).
type SMS struct {
	provider string
	twilio   *sms.Twilio
	email    *EmailLink
	region   string
}

func (*SMS) Name() string                 { return "sms" }
func (*SMS) Migrations() []pgdb.Migration { return []pgdb.Migration{sms.Migration} }

// mountsFirst marks texting to mount before the app's features, which send texts from Mount.
func (*SMS) mountsFirst() {
	// Only a marker: Mount sets Kit.SMS, which the app's features read while they mount.
}

// webhookPath is where Twilio reports replies and delivery: PUBLIC_URL + webhookPath is what to give it.
const webhookPath = "/api/roux/sms/twilio"

// Mount sets Kit.SMS before the app's features mount, its texts queued in the email module's outbox. It
// serves Twilio's webhook when Twilio delivers, and the inbox page when the inbox does and the email
// module has not.
func (s *SMS) Mount(_ context.Context, k *Kit) error {
	if k.Outbox == nil || s.email == nil {
		return errors.New("sms: the email module must mount first: texts are queued in its outbox " +
			"(pass SMSFromEnv the module EmailLinkFromEnv made, and list that module first)")
	}
	switch s.provider {
	case "twilio":
		k.Outbox.UseText(s.twilio)
	case "inbox":
		k.Outbox.UseText(s.email.inbox)
	}
	texter, err := sms.New(sms.Config{App: k.AppName, Region: s.region, Outbox: k.Outbox})
	if err != nil {
		return err
	}
	k.SMS = texter
	s.email.texts, s.email.reply = s.provider, texter.Reply
	if s.twilio != nil {
		// Twilio's signature, not a session or a CSRF token, is what this route checks.
		k.Mux.HandleRoux("POST "+webhookPath, sms.TwilioWebhook(texter, s.twilio.AuthToken, PublicURL()+webhookPath))
	} else if s.provider == "inbox" && s.email.provider != "inbox" {
		outbox.InboxRoutes(k.Mux, s.email.inbox, s.email.inboxActions(k))
	}
	return nil
}

// smsProviders are SMS_PROVIDER's values, as errors list them.
const smsProviders = "twilio, inbox"

// SMSFromEnv is the texts module. Unset SMS_PROVIDER is the inbox on an http:// PUBLIC_URL; behind
// https:// it is texting off for an app that defines no text (the inbox is served only when chosen), and
// refused for one that does.
//
//	SMS_PROVIDER        twilio or inbox (the inbox sends nothing: it keeps each text for the page at /api/roux/inbox)
//	TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN   with twilio: the Twilio account's
//	SMS_FROM            with twilio: the business's Twilio number, in E.164 (+16145550100)
//	ORG_LOCALE          its country is where a number written without + is read (en-US: US)
func SMSFromEnv(email *EmailLink) (*SMS, error) { return smsFromEnv(email, sms.Defined()) }

func smsFromEnv(email *EmailLink, defined int) (*SMS, error) {
	if email == nil {
		return nil, errors.New("sms: the email module is required (set CODE_SECRET): texts are queued in its outbox")
	}
	region, _ := language.Make(Getenv("ORG_LOCALE", "en-US")).Region()
	s := &SMS{email: email, region: region.String()}
	switch provider := os.Getenv("SMS_PROVIDER"); provider {
	case "":
		if strings.HasPrefix(publicURL(), "https://") {
			if defined == 0 {
				return s, nil // no texts to send: no provider, and no inbox nobody chose
			}
			return nil, errors.New("SMS_PROVIDER is not set, and the app sends texts: name who delivers them (" + smsProviders + "); " +
				"SMS_PROVIDER=twilio takes TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and SMS_FROM, and SMS_PROVIDER=inbox sends nothing, for a test server")
		}
		s.provider = "inbox"
	case "inbox":
		s.provider = "inbox"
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
		return nil, fmt.Errorf("SMS_PROVIDER is %q: the providers roux has are %s", provider, smsProviders)
	}
	return s, nil
}

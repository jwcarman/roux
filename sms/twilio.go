package sms

import (
	"cmp"
	"context"
	"crypto/hmac"
	"crypto/sha1"
	"encoding/base64"
	"encoding/json"
	"encoding/xml"
	"fmt"
	"net/http"
	"net/url"
	"slices"
	"strings"

	"github.com/google/uuid"

	"github.com/jwcarman/roux/api"
	"github.com/jwcarman/roux/outbox"
	"github.com/jwcarman/roux/problem"
)

// Twilio delivers texts through Twilio's REST API, from the business's number. The SMS module
// (app.SMSFromEnv) makes it from TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and SMS_FROM.
type Twilio struct {
	AccountSID string
	AuthToken  string
	// From is the business's Twilio number, in E.164.
	From string
	// StatusURL is where Twilio reports each text's delivery: PUBLIC_URL/api/roux/sms/twilio.
	StatusURL string
	// BaseURL is Twilio's API (https://api.twilio.com when empty); a test points it at a stand-in.
	BaseURL string
	// Client makes the calls (http.DefaultClient when nil).
	Client *http.Client
}

// Name is the provider's name in roux_message.
func (*Twilio) Name() string { return "twilio" }

// SendText posts the text to Twilio's Messages resource and returns its sid. Its status reports come to
// StatusURL?message=<the message's id>, so each finds its message even before the sid is recorded. A
// refusal (4xx: a number Twilio will not text) is permanent; an outage is retried.
func (tw *Twilio) SendText(ctx context.Context, m Message) (string, error) {
	form := url.Values{"To": {m.To}, "From": {tw.From}, "Body": {m.Body}}
	if tw.StatusURL != "" {
		form.Set("StatusCallback", tw.StatusURL+"?message="+m.ID.String())
	}
	endpoint := cmp.Or(tw.BaseURL, "https://api.twilio.com") + "/2010-04-01/Accounts/" + url.PathEscape(tw.AccountSID) + "/Messages.json"
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, strings.NewReader(form.Encode()))
	if err != nil {
		return "", err
	}
	req.SetBasicAuth(tw.AccountSID, tw.AuthToken)
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	res, err := cmp.Or(tw.Client, http.DefaultClient).Do(req)
	if err != nil {
		return "", fmt.Errorf("sms: Twilio: %w", err)
	}
	defer func() { _ = res.Body.Close() }()
	var body struct {
		SID     string `json:"sid"`
		Code    int    `json:"code"`
		Message string `json:"message"`
	}
	if err := json.NewDecoder(res.Body).Decode(&body); err != nil {
		return "", fmt.Errorf("sms: Twilio answered %s with no message: %w", res.Status, err)
	}
	if res.StatusCode >= 300 {
		err := fmt.Errorf("sms: Twilio refused the text to %s: %d %s (https://www.twilio.com/docs/errors/%d)", m.To, body.Code, body.Message, body.Code)
		if res.StatusCode >= 400 && res.StatusCode < 500 && res.StatusCode != http.StatusTooManyRequests {
			return "", outbox.Permanent(err)
		}
		return "", err
	}
	return body.SID, nil
}

// The words carriers require a number to honour: a stop word stops every text, a start word allows them
// again, a help word is answered with who is texting and how to stop.
var (
	stopWords  = []string{"STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT"}
	startWords = []string{"START", "YES", "UNSTOP"}
	helpWords  = []string{"HELP", "INFO"}
)

// TwilioWebhook is what Twilio calls with a reply to the business's number and each text's delivery
// status. publicURL is the address Twilio was given (PUBLIC_URL/api/roux/sms/twilio): its signature is over
// that, not over the address the request reached behind a proxy. A request it did not sign is a 403.
func TwilioWebhook(t *Texter, authToken, publicURL string) api.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) error {
		if err := r.ParseForm(); err != nil {
			return problem.BadRequest("The request is not a form")
		}
		// Twilio signs the whole URL it was given: a status callback's carries ?message=<id>.
		signedFor := publicURL
		if r.URL.RawQuery != "" {
			signedFor += "?" + r.URL.RawQuery
		}
		if !twilioSigned(authToken, signedFor, r.PostForm, r.Header.Get("X-Twilio-Signature")) {
			return problem.Forbidden()
		}
		f := r.PostForm
		if f.Has("MessageStatus") && !f.Has("Body") {
			if err := status(r, t, f); err != nil {
				return err
			}
			return twiml(w, "")
		}
		answer, err := t.Reply(r.Context(), f.Get("From"), f.Get("Body"))
		if err != nil {
			return err
		}
		return twiml(w, answer)
	}
}

// status records a status callback on the message its URL names. Twilio's queued, sending and sent
// are all "sent" to roux; undelivered and failed are "failed", the reason Twilio's error code, and so is
// canceled.
func status(r *http.Request, t *Texter, f url.Values) error {
	id, err := uuid.Parse(r.URL.Query().Get("message"))
	if err != nil {
		return nil // a callback for a text sent before messages had ids: nothing to record it on
	}
	s, reason := outbox.Sent, ""
	switch f.Get("MessageStatus") {
	case "delivered":
		s = outbox.Delivered
	case "undelivered", "failed":
		s, reason = outbox.Failed, "Twilio error "+f.Get("ErrorCode")
	case "canceled":
		s, reason = outbox.Failed, "Twilio canceled the text"
	}
	return outbox.Update(r.Context(), t.cfg.Outbox.Pool(), id, s, reason, t.cfg.Outbox.Now())
}

// twiml answers Twilio: a reply to text back, or none.
func twiml(w http.ResponseWriter, answer string) error {
	w.Header().Set("Content-Type", "application/xml")
	var b strings.Builder
	b.WriteString(xml.Header + "<Response>")
	if answer != "" {
		b.WriteString("<Message>")
		if err := xml.EscapeText(&b, []byte(answer)); err != nil {
			return err
		}
		b.WriteString("</Message>")
	}
	b.WriteString("</Response>")
	_, err := w.Write([]byte(b.String()))
	return err
}

// twilioSigned checks Twilio's X-Twilio-Signature: HMAC-SHA1 with the auth token over the URL and each
// POST parameter's name and value, sorted by name, in base64.
func twilioSigned(authToken, publicURL string, form url.Values, signature string) bool {
	keys := make([]string, 0, len(form))
	for k := range form {
		keys = append(keys, k)
	}
	slices.Sort(keys)
	mac := hmac.New(sha1.New, []byte(authToken))
	mac.Write([]byte(publicURL))
	for _, k := range keys {
		for _, v := range form[k] {
			mac.Write([]byte(k + v))
		}
	}
	want, err := base64.StdEncoding.DecodeString(signature)
	return err == nil && hmac.Equal(mac.Sum(nil), want)
}

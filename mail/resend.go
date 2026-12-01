package mail

import (
	"bytes"
	"cmp"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/jwcarman/roux/outbox"
)

// Resend delivers emails through Resend's API (MAIL_PROVIDER=resend). Each carries its message's id as
// the idempotency key, so a retried delivery is never sent twice, and as the tag roux_message, which
// Resend's webhook (ResendWebhook) brings back with what became of it.
type Resend struct {
	APIKey string
	// From is the sender, an address on a domain verified in Resend: "Northside <hello@northside.test>".
	From string
	// BaseURL is Resend's API; https://api.resend.com when empty.
	BaseURL string
}

// Name is the provider's name in roux_message.
func (*Resend) Name() string { return "resend" }

// resendTimeout bounds one call to Resend: a call that hangs is retried by the outbox, not waited on.
const resendTimeout = 30 * time.Second

type resendTag struct {
	Name  string `json:"name"`
	Value string `json:"value"`
}

type resendEmail struct {
	From    string      `json:"from"`
	To      []string    `json:"to"`
	Subject string      `json:"subject"`
	Text    string      `json:"text,omitempty"`
	HTML    string      `json:"html,omitempty"`
	Tags    []resendTag `json:"tags"`
}

// SendEmail sends m and returns Resend's id for it. A refusal (4xx: a bad address, an unverified sender)
// is permanent; an outage, a rate limit (429) and a retry while Resend still works on the first try (409)
// are retried.
func (r *Resend) SendEmail(ctx context.Context, m Message) (string, error) {
	body, err := json.Marshal(resendEmail{From: r.From, To: []string{m.To}, Subject: m.Subject, Text: m.Text, HTML: m.HTML,
		Tags: []resendTag{{Name: resendTagName, Value: m.ID.String()}}})
	if err != nil {
		return "", err
	}
	ctx, cancel := context.WithTimeout(ctx, resendTimeout)
	defer cancel()
	base := strings.TrimRight(cmp.Or(r.BaseURL, "https://api.resend.com"), "/")
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, base+"/emails", bytes.NewReader(body))
	if err != nil {
		return "", err
	}
	req.Header.Set("Authorization", "Bearer "+r.APIKey)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Idempotency-Key", m.ID.String())
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return "", fmt.Errorf("resend: %w", err)
	}
	defer func() { _ = res.Body.Close() }()
	var answer struct {
		ID      string `json:"id"`
		Name    string `json:"name"`
		Message string `json:"message"`
	}
	_ = json.NewDecoder(res.Body).Decode(&answer) // an outage's page is not JSON: the status says enough
	switch {
	case res.StatusCode >= 200 && res.StatusCode < 300:
		return answer.ID, nil
	case res.StatusCode >= 400 && res.StatusCode < 500 && res.StatusCode != http.StatusTooManyRequests &&
		res.StatusCode != http.StatusConflict:
		return "", outbox.Permanent(fmt.Errorf("resend refused the email (%d %s): %s", res.StatusCode, answer.Name, answer.Message))
	default:
		return "", fmt.Errorf("resend answered %s: %s", res.Status, answer.Message)
	}
}

// resendTagName is the tag carrying the message's id out to Resend and back in its webhooks.
const resendTagName = "roux_message"

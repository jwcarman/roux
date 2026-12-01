package mail

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/jwcarman/roux/api"
	"github.com/jwcarman/roux/outbox"
	"github.com/jwcarman/roux/problem"
)

// webhookTolerance is how far a webhook's timestamp may be from now: an older one may be a replay.
const webhookTolerance = 5 * time.Minute

// ResendWebhookPath is where Resend posts what became of each email: PUBLIC_URL + this path is the
// endpoint to give it, for the events email.sent, email.delivered, email.bounced and email.complained.
const ResendWebhookPath = "/api/roux/mail/resend"

type resendEvent struct {
	Type string `json:"type"`
	Data struct {
		EmailID string            `json:"email_id"`
		To      []string          `json:"to"`
		Tags    map[string]string `json:"tags"`
		Bounce  struct {
			Type    string `json:"type"`
			Message string `json:"message"`
		} `json:"bounce"`
	} `json:"data"`
}

// ResendWebhook is Resend's report of each email, signed by Svix with the webhook's secret (whsec_...):
// delivered moves the message on; a permanent bounce marks it bounced and suppresses the address; a
// complaint (marked as spam) suppresses the address. An unsigned request, or one signed more than five
// minutes from clock's now, is a 403. Other events are acknowledged and ignored.
func ResendWebhook(pool *pgxpool.Pool, secret string, clock func() time.Time) api.HandlerFunc {
	key, keyErr := base64.StdEncoding.DecodeString(strings.TrimPrefix(secret, "whsec_"))
	return func(w http.ResponseWriter, r *http.Request) error {
		body, err := io.ReadAll(io.LimitReader(r.Body, 1<<20))
		if err != nil {
			return problem.BadRequest("The request could not be read")
		}
		if keyErr != nil || !svixSigned(key, r.Header, body, clock()) {
			return problem.Forbidden()
		}
		var e resendEvent
		if err := json.Unmarshal(body, &e); err != nil {
			return problem.BadRequest("The request is not a Resend event")
		}
		ctx := r.Context()
		id, err := messageOf(r, pool, e)
		if err != nil {
			return err
		}
		now := clock()
		switch e.Type {
		case "email.sent":
			err = outbox.Update(ctx, pool, id, outbox.Sent, "", now)
		case "email.delivered":
			err = outbox.Update(ctx, pool, id, outbox.Delivered, "", now)
		case "email.bounced":
			if e.Data.Bounce.Type == "Permanent" {
				err = bounced(r, pool, id, e, now)
			}
		case "email.complained":
			err = suppressAll(r, pool, e.Data.To, "marked as spam", now)
		}
		if err != nil {
			return err
		}
		w.WriteHeader(http.StatusNoContent)
		return nil
	}
}

func bounced(r *http.Request, pool *pgxpool.Pool, id uuid.UUID, e resendEvent, now time.Time) error {
	if err := outbox.Update(r.Context(), pool, id, outbox.Bounced, e.Data.Bounce.Message, now); err != nil {
		return err
	}
	return suppressAll(r, pool, e.Data.To, e.Data.Bounce.Message, now)
}

func suppressAll(r *http.Request, pool *pgxpool.Pool, addresses []string, reason string, now time.Time) error {
	for _, a := range addresses {
		if err := Suppress(r.Context(), pool, a, reason, now); err != nil {
			return err
		}
	}
	return nil
}

// messageOf is the message the event is about: the id the email carried out in its tag, or, without one,
// the message Resend's id was recorded on. uuid.Nil when neither is known (Update ignores it).
func messageOf(r *http.Request, pool *pgxpool.Pool, e resendEvent) (uuid.UUID, error) {
	if id, err := uuid.Parse(e.Data.Tags[resendTagName]); err == nil {
		return id, nil
	}
	var id uuid.UUID
	err := pool.QueryRow(r.Context(), `select coalesce((select id from roux_message where provider = 'resend' and provider_id = $1), $2)`,
		e.Data.EmailID, uuid.Nil).Scan(&id)
	return id, err
}

// svixSigned is whether the request carries a Svix signature of its id, timestamp and body with key,
// made within webhookTolerance of now. The header may hold several signatures ("v1,<sig> v1,<sig>").
func svixSigned(key []byte, h http.Header, body []byte, now time.Time) bool {
	id, ts := h.Get("svix-id"), h.Get("svix-timestamp")
	sec, err := strconv.ParseInt(ts, 10, 64)
	if err != nil || id == "" {
		return false
	}
	if d := now.Sub(time.Unix(sec, 0)); d > webhookTolerance || d < -webhookTolerance {
		return false
	}
	mac := hmac.New(sha256.New, key)
	mac.Write([]byte(id + "." + ts + "." + string(body)))
	want := mac.Sum(nil)
	for sig := range strings.FieldsSeq(h.Get("svix-signature")) {
		version, value, ok := strings.Cut(sig, ",")
		if !ok || version != "v1" {
			continue
		}
		if got, err := base64.StdEncoding.DecodeString(value); err == nil && hmac.Equal(got, want) {
			return true
		}
	}
	return false
}

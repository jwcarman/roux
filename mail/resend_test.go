package mail_test

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/jwcarman/roux/mail"
	"github.com/jwcarman/roux/outbox"
)

func TestResendSendsTheIdempotencyKeyAndTag(t *testing.T) {
	type request struct {
		auth, key string
		body      map[string]any
	}
	var got []request
	api := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		got = append(got, request{auth: r.Header.Get("Authorization"), key: r.Header.Get("Idempotency-Key"), body: body})
		if r.URL.Path != "/emails" {
			w.WriteHeader(http.StatusNotFound)
			return
		}
		_, _ = io.WriteString(w, `{"id":"re_123"}`)
	}))
	defer api.Close()
	r := &mail.Resend{APIKey: "re_key", From: "Northside <hello@northside.test>", BaseURL: api.URL}
	m := mail.Message{ID: uuid.New(), To: "dana@example.com", Subject: "Your estimate", Text: "See it", HTML: "<p>See it</p>"}
	for range 2 {
		id, err := r.SendEmail(context.Background(), m)
		if err != nil || id != "re_123" {
			t.Fatalf("SendEmail = %q, %v", id, err)
		}
	}
	for _, g := range got {
		if g.auth != "Bearer re_key" || g.key != m.ID.String() {
			t.Fatalf("auth %q, key %q", g.auth, g.key)
		}
		b := g.body
		tags, _ := b["tags"].([]any)
		tag, _ := tags[0].(map[string]any)
		to, _ := b["to"].([]any)
		if b["from"] != "Northside <hello@northside.test>" || len(to) != 1 || to[0] != "dana@example.com" || b["subject"] != "Your estimate" ||
			b["text"] != "See it" || b["html"] != "<p>See it</p>" || tag["name"] != "roux_message" || tag["value"] != m.ID.String() {
			t.Fatalf("body %v", b)
		}
	}
	if r.Name() != "resend" {
		t.Fatal(r.Name())
	}
}

func TestResendRefusalIsPermanent(t *testing.T) {
	api := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusUnprocessableEntity)
		_, _ = io.WriteString(w, `{"statusCode":422,"name":"validation_error","message":"Invalid 'to'"}`)
	}))
	defer api.Close()
	_, err := (&mail.Resend{APIKey: "k", From: "a@b.test", BaseURL: api.URL}).SendEmail(context.Background(), mail.Message{ID: uuid.New(), To: "x"})
	if !errors.Is(err, outbox.ErrPermanent) || !strings.Contains(err.Error(), "Invalid 'to'") || !strings.Contains(err.Error(), "validation_error") {
		t.Fatalf("got %v", err)
	}
}

func TestResendOutageIsRetried(t *testing.T) {
	api := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusBadGateway)
	}))
	defer api.Close()
	_, err := (&mail.Resend{APIKey: "k", From: "a@b.test", BaseURL: api.URL}).SendEmail(context.Background(), mail.Message{ID: uuid.New(), To: "x"})
	if err == nil || errors.Is(err, outbox.ErrPermanent) {
		t.Fatalf("got %v", err)
	}
}

const webhookSecret = "whsec_" + "c2VjcmV0LWtleS1mb3ItdGVzdHM=" // base64 of "secret-key-for-tests"

// svix is a webhook request as Resend sends it through Svix, signed at the moment given.
func svix(t *testing.T, body string, at time.Time, secret string) *http.Request {
	t.Helper()
	key, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(secret, "whsec_"))
	if err != nil {
		t.Fatal(err)
	}
	id, ts := "msg_1", strconv.FormatInt(at.Unix(), 10)
	mac := hmac.New(sha256.New, key)
	mac.Write([]byte(id + "." + ts + "." + body))
	r := httptest.NewRequest(http.MethodPost, "/api/roux/mail/resend", strings.NewReader(body))
	r.Header.Set("svix-id", id)
	r.Header.Set("svix-timestamp", ts)
	r.Header.Set("svix-signature", "v1,"+base64.StdEncoding.EncodeToString(mac.Sum(nil)))
	return r
}

func event(kind string, id uuid.UUID, bounce string) string {
	b := ""
	if bounce != "" {
		b = fmt.Sprintf(`,"bounce":{"type":%q,"subType":"General","message":"mailbox does not exist"}`, bounce)
	}
	return fmt.Sprintf(`{"type":%q,"created_at":"2026-12-01T12:00:00Z","data":{"email_id":"re_1","to":["Dana@Exmaple.com"],"tags":{"roux_message":%q}%s}}`,
		kind, id, b)
}

// webhook is the webhook's test world: send a signed event, queue an email, read what changed.
type webhook struct {
	world
	t    *testing.T
	hook func(http.ResponseWriter, *http.Request) error
}

func newWebhook(t *testing.T) webhook {
	w := setup(t)
	return webhook{w, t, mail.ResendWebhook(w.pool, webhookSecret, func() time.Time { return noon })}
}

func (h webhook) send(r *http.Request) error { return h.hook(httptest.NewRecorder(), r) }

func (h webhook) queued() uuid.UUID {
	tx := h.begin(h.t)
	id, err := h.outbox.EnqueueEmail(context.Background(), tx, estimate, "estimate-sent", mail.Message{To: "dana@exmaple.com"})
	if err != nil {
		h.t.Fatal(err)
	}
	if err := tx.Commit(context.Background()); err != nil {
		h.t.Fatal(err)
	}
	return id
}

func (h webhook) column(name string, id uuid.UUID) string {
	var s string
	if err := h.pool.QueryRow(context.Background(), `select `+name+` from roux_message where id = $1`, id).Scan(&s); err != nil {
		h.t.Fatal(err)
	}
	return s
}

func (h webhook) statusOf(id uuid.UUID) string { return h.column("status", id) }

func (h webhook) suppressed() bool {
	var n int
	if err := h.pool.QueryRow(context.Background(), `select count(*) from roux_mail_suppression where address = 'dana@exmaple.com'`).Scan(&n); err != nil {
		h.t.Fatal(err)
	}
	return n == 1
}

func TestResendWebhookRefusesAnotherSecretAndAnOldSignature(t *testing.T) {
	h := newWebhook(t)
	id := h.queued()
	if err := h.send(svix(t, event("email.delivered", id, ""), noon, "whsec_"+base64.StdEncoding.EncodeToString([]byte("another")))); err == nil {
		t.Fatal("a request signed with another secret was accepted")
	}
	if err := h.send(svix(t, event("email.delivered", id, ""), noon.Add(-6*time.Minute), webhookSecret)); err == nil {
		t.Fatal("a request signed six minutes ago was accepted")
	}
}

func TestResendWebhookMarksDelivered(t *testing.T) {
	h := newWebhook(t)
	id := h.queued()
	if err := h.send(svix(t, event("email.opened", id, ""), noon, webhookSecret)); err != nil || h.statusOf(id) == "delivered" {
		t.Fatalf("an opened event: %v, %s", err, h.statusOf(id))
	}
	if err := h.send(svix(t, event("email.delivered", id, ""), noon, webhookSecret)); err != nil || h.statusOf(id) != "delivered" {
		t.Fatalf("delivered: %v, %s", err, h.statusOf(id))
	}
}

func TestResendWebhookBounces(t *testing.T) {
	h := newWebhook(t)
	soft := h.queued()
	if err := h.send(svix(t, event("email.bounced", soft, "Temporary"), noon, webhookSecret)); err != nil || h.statusOf(soft) == "bounced" || h.suppressed() {
		t.Fatalf("a temporary bounce: %v, %s, suppressed %v", err, h.statusOf(soft), h.suppressed())
	}
	hard := h.queued()
	if err := h.send(svix(t, event("email.bounced", hard, "Permanent"), noon, webhookSecret)); err != nil || h.statusOf(hard) != "bounced" || !h.suppressed() {
		t.Fatalf("a permanent bounce: %v, %s, suppressed %v", err, h.statusOf(hard), h.suppressed())
	}
	if reason := h.column("reason", hard); reason != "mailbox does not exist" {
		t.Fatalf("reason %q", reason)
	}
}

func TestResendWebhookSuppressesAComplaint(t *testing.T) {
	h := newWebhook(t)
	complained := h.queued()
	if err := h.send(svix(t, event("email.complained", complained, ""), noon, webhookSecret)); err != nil || h.statusOf(complained) != "queued" || !h.suppressed() {
		t.Fatalf("a complaint: %v, %s, suppressed %v", err, h.statusOf(complained), h.suppressed())
	}
}

func TestResendConcurrentIdempotentRequestIsRetried(t *testing.T) {
	// A retry while Resend still works on the first try (it timed out here): the first may yet arrive.
	api := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusConflict)
		_, _ = io.WriteString(w, `{"statusCode":409,"name":"concurrent_idempotent_requests","message":"still processing"}`)
	}))
	defer api.Close()
	_, err := (&mail.Resend{APIKey: "k", From: "a@b.test", BaseURL: api.URL}).SendEmail(context.Background(), mail.Message{ID: uuid.New(), To: "x"})
	if err == nil || errors.Is(err, outbox.ErrPermanent) {
		t.Fatalf("got %v", err)
	}
}

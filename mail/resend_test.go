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

func TestResendWebhook(t *testing.T) {
	w := setup(t, "mail_resend_hook")
	hook := mail.ResendWebhook(w.pool, webhookSecret, func() time.Time { return noon })
	send := func(r *http.Request) error { return hook(httptest.NewRecorder(), r) }
	queued := func() uuid.UUID {
		tx := w.begin(t)
		id, err := w.outbox.EnqueueEmail(context.Background(), tx, estimate, "estimate-sent", mail.Message{To: "dana@exmaple.com"})
		if err != nil {
			t.Fatal(err)
		}
		if err := tx.Commit(context.Background()); err != nil {
			t.Fatal(err)
		}
		return id
	}
	statusOf := func(id uuid.UUID) string {
		var s string
		if err := w.pool.QueryRow(context.Background(), `select status from roux_message where id = $1`, id).Scan(&s); err != nil {
			t.Fatal(err)
		}
		return s
	}
	suppressed := func() bool {
		var n int
		if err := w.pool.QueryRow(context.Background(), `select count(*) from roux_mail_suppression where address = 'dana@exmaple.com'`).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n == 1
	}

	id := queued()
	if err := send(svix(t, event("email.delivered", id, ""), noon, "whsec_"+base64.StdEncoding.EncodeToString([]byte("another")))); err == nil {
		t.Fatal("a request signed with another secret was accepted")
	}
	if err := send(svix(t, event("email.delivered", id, ""), noon.Add(-6*time.Minute), webhookSecret)); err == nil {
		t.Fatal("a request signed six minutes ago was accepted")
	}
	if err := send(svix(t, event("email.opened", id, ""), noon, webhookSecret)); err != nil || statusOf(id) == "delivered" {
		t.Fatalf("an opened event: %v, %s", err, statusOf(id))
	}
	if err := send(svix(t, event("email.delivered", id, ""), noon, webhookSecret)); err != nil || statusOf(id) != "delivered" {
		t.Fatalf("delivered: %v, %s", err, statusOf(id))
	}

	soft := queued()
	if err := send(svix(t, event("email.bounced", soft, "Temporary"), noon, webhookSecret)); err != nil || statusOf(soft) == "bounced" || suppressed() {
		t.Fatalf("a temporary bounce: %v, %s, suppressed %v", err, statusOf(soft), suppressed())
	}

	hard := queued()
	if err := send(svix(t, event("email.bounced", hard, "Permanent"), noon, webhookSecret)); err != nil || statusOf(hard) != "bounced" || !suppressed() {
		t.Fatalf("a permanent bounce: %v, %s, suppressed %v", err, statusOf(hard), suppressed())
	}
	var reason string
	if err := w.pool.QueryRow(context.Background(), `select reason from roux_message where id = $1`, hard).Scan(&reason); err != nil ||
		reason != "mailbox does not exist" {
		t.Fatalf("reason %q, %v", reason, err)
	}

	if _, err := w.pool.Exec(context.Background(), `delete from roux_mail_suppression`); err != nil {
		t.Fatal(err)
	}
	complained := queued()
	if err := send(svix(t, event("email.complained", complained, ""), noon, webhookSecret)); err != nil || statusOf(complained) != "queued" || !suppressed() {
		t.Fatalf("a complaint: %v, %s, suppressed %v", err, statusOf(complained), suppressed())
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

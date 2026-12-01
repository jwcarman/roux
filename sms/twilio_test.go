package sms_test

import (
	"context"
	"crypto/hmac"
	"crypto/sha1"
	"encoding/base64"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"slices"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/jwcarman/roux/pgdb"
	"github.com/jwcarman/roux/sms"
)

const (
	sid       = "AC123"
	token     = "secret-token"
	publicURL = "https://app.example.com/api/roux/sms/twilio"
)

func TestTwilioSendsTheFormAndReturnsTheSid(t *testing.T) {
	var got url.Values
	var user, pass, path string
	api := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		user, pass, _ = r.BasicAuth()
		path = r.URL.Path
		_ = r.ParseForm()
		got = r.PostForm
		w.WriteHeader(http.StatusCreated)
		_, _ = io.WriteString(w, `{"sid":"SM123","status":"queued"}`)
	}))
	defer api.Close()
	tw := &sms.Twilio{AccountSID: sid, AuthToken: token, From: "+16145550100", StatusURL: publicURL, BaseURL: api.URL}

	id, err := tw.Send(context.Background(), sms.Message{To: "+16145550142", Body: "On the way"})
	if err != nil || id != "SM123" {
		t.Fatalf("Send = %q, %v", id, err)
	}
	if user != sid || pass != token || path != "/2010-04-01/Accounts/AC123/Messages.json" {
		t.Fatalf("auth %s:%s, path %s", user, pass, path)
	}
	want := url.Values{"To": {"+16145550142"}, "From": {"+16145550100"}, "Body": {"On the way"}, "StatusCallback": {publicURL}}
	for k, v := range want {
		if !slices.Equal(got[k], v) {
			t.Errorf("form %s = %v, want %v", k, got[k], v)
		}
	}
}

func TestTwilioNamesTheErrorItGets(t *testing.T) {
	api := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusBadRequest)
		_, _ = io.WriteString(w, `{"code":21211,"message":"Invalid 'To' Phone Number","status":400}`)
	}))
	defer api.Close()
	tw := &sms.Twilio{AccountSID: sid, AuthToken: token, From: "+16145550100", BaseURL: api.URL}
	_, err := tw.Send(context.Background(), sms.Message{To: "+16145550142", Body: "x"})
	if err == nil || !strings.Contains(err.Error(), "21211") || !strings.Contains(err.Error(), "Invalid 'To' Phone Number") {
		t.Fatalf("got %v", err)
	}
}

// signed is a webhook request as Twilio sends it: form-encoded, signed over the public URL.
func signed(t *testing.T, form url.Values, signFor string) *http.Request {
	t.Helper()
	keys := make([]string, 0, len(form))
	for k := range form {
		keys = append(keys, k)
	}
	slices.Sort(keys)
	var b strings.Builder
	b.WriteString(signFor)
	for _, k := range keys {
		for _, v := range form[k] {
			b.WriteString(k + v)
		}
	}
	mac := hmac.New(sha1.New, []byte(token))
	mac.Write([]byte(b.String()))
	r := httptest.NewRequest(http.MethodPost, "http://internal:8080/api/roux/sms/twilio", strings.NewReader(form.Encode()))
	r.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	r.Header.Set("X-Twilio-Signature", base64.StdEncoding.EncodeToString(mac.Sum(nil)))
	return r
}

func hook(t *testing.T, texter *sms.Texter, r *http.Request) *httptest.ResponseRecorder {
	t.Helper()
	w := httptest.NewRecorder()
	if err := sms.TwilioWebhook(texter, token, publicURL)(w, r); err != nil {
		t.Fatalf("webhook: %v", err)
	}
	return w
}

func reply(from, body string) url.Values {
	return url.Values{"From": {from}, "To": {"+16145550100"}, "Body": {body}, "MessageSid": {"SMin"}, "SmsStatus": {"received"}}
}

func TestAWebhookWithABadSignatureIsRefused(t *testing.T) {
	texter, _, pool := setup(t)
	r := signed(t, reply("+16145550142", "STOP"), "https://elsewhere.example.com/api/roux/sms/twilio")
	w := httptest.NewRecorder()
	err := sms.TwilioWebhook(texter, token, publicURL)(w, r)
	if w.Code != http.StatusForbidden && err == nil {
		t.Fatalf("a request signed for another URL was accepted: %d", w.Code)
	}
	if optedOut(t, texter, pool) {
		t.Fatal("an unsigned STOP opted the number out")
	}
}

// optedOut is whether +16145550142 is refused texts.
func optedOut(t *testing.T, texter *sms.Texter, pool *pgxpool.Pool) bool {
	t.Helper()
	tx, err := pool.Begin(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	// Rolled back now, not when the test ends: a test that asks many times must not hold a connection each time.
	defer pgdb.Rollback(context.Background(), tx)
	ctx, _ := withTx()
	return sms.Define(files, "on-my-way", sample).Send(ctx, tx, texter, "+16145550142", sample) != nil
}

func TestStopWordsOptOutAndStartWordsOptIn(t *testing.T) {
	texter, _, pool := setup(t)
	for _, stop := range []string{"stop", " Stop ", "UNSUBSCRIBE", "CANCEL", "END", "QUIT", "STOPALL"} {
		hook(t, texter, signed(t, reply("+16145550142", stop), publicURL))
		if !optedOut(t, texter, pool) {
			t.Errorf("%q did not opt out", stop)
		}
		hook(t, texter, signed(t, reply("+16145550142", "START"), publicURL))
		if optedOut(t, texter, pool) {
			t.Errorf("START after %q did not opt back in", stop)
		}
	}
	for _, start := range []string{"YES", "unstop"} {
		hook(t, texter, signed(t, reply("+16145550142", "STOP"), publicURL))
		hook(t, texter, signed(t, reply("+16145550142", start), publicURL))
		if optedOut(t, texter, pool) {
			t.Errorf("%q did not opt back in", start)
		}
	}
}

func TestHelpIsAnswered(t *testing.T) {
	texter, _, _ := setup(t)
	for _, help := range []string{"HELP", "info"} {
		w := hook(t, texter, signed(t, reply("+16145550142", help), publicURL))
		body := w.Body.String()
		if !strings.Contains(w.Header().Get("Content-Type"), "xml") || !strings.Contains(body, "<Message>Northside Plumbing") ||
			!strings.Contains(body, "Reply STOP to stop") {
			t.Errorf("%s answered %q", help, body)
		}
	}
}

func TestAnotherReplyIsDropped(t *testing.T) {
	texter, _, pool := setup(t)
	w := hook(t, texter, signed(t, reply("+16145550142", "Is 2pm ok?"), publicURL))
	if strings.Contains(w.Body.String(), "<Message>") || optedOut(t, texter, pool) {
		t.Fatalf("answered %q", w.Body.String())
	}
}

func TestAStatusCallbackIsRecorded(t *testing.T) {
	texter, _, pool := setup(t)
	ctx, commit := withTx()
	if err := sms.Define(files, "on-my-way", sample).Send(ctx, begin(t, pool), texter, "614-555-0142", sample); err != nil {
		t.Fatal(err)
	}
	commit(context.Background())
	texter.Wait()
	hook(t, texter, signed(t, url.Values{"MessageSid": {"SM1"}, "MessageStatus": {"delivered"}, "To": {"+16145550142"}}, publicURL))
	var status string
	if err := pool.QueryRow(context.Background(), `select status from roux_sms_message where provider_id = 'SM1'`).Scan(&status); err != nil || status != "delivered" {
		t.Fatalf("status %q, %v", status, err)
	}
}

package sms_test

import (
	"context"
	"crypto/hmac"
	"crypto/sha1"
	"encoding/base64"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"slices"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/jwcarman/roux/outbox"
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

	msgID := uuid.New()
	id, err := tw.SendText(context.Background(), sms.Message{ID: msgID, To: "+16145550142", Body: "On the way"})
	if err != nil || id != "SM123" {
		t.Fatalf("Send = %q, %v", id, err)
	}
	if user != sid || pass != token || path != "/2010-04-01/Accounts/AC123/Messages.json" {
		t.Fatalf("auth %s:%s, path %s", user, pass, path)
	}
	want := url.Values{"To": {"+16145550142"}, "From": {"+16145550100"}, "Body": {"On the way"}, "StatusCallback": {publicURL + "?message=" + msgID.String()}}
	for k, v := range want {
		if !slices.Equal(got[k], v) {
			t.Errorf("form %s = %v, want %v", k, got[k], v)
		}
	}
}

func TestTwilioRefusalIsPermanentAndNamed(t *testing.T) {
	api := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusBadRequest)
		_, _ = io.WriteString(w, `{"code":21211,"message":"Invalid 'To' Phone Number","status":400}`)
	}))
	defer api.Close()
	tw := &sms.Twilio{AccountSID: sid, AuthToken: token, From: "+16145550100", BaseURL: api.URL}
	_, err := tw.SendText(context.Background(), sms.Message{To: "+16145550142", Body: "x"})
	if !errors.Is(err, outbox.ErrPermanent) || !strings.Contains(err.Error(), "21211") || !strings.Contains(err.Error(), "Invalid 'To' Phone Number") {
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
	target := "http://internal:8080/api/roux/sms/twilio"
	if _, query, ok := strings.Cut(signFor, "?"); ok {
		target += "?" + query
	}
	r := httptest.NewRequest(http.MethodPost, target, strings.NewReader(form.Encode()))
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
	w := setup(t)
	r := signed(t, reply("+16145550142", "STOP"), "https://elsewhere.example.com/api/roux/sms/twilio")
	rec := httptest.NewRecorder()
	err := sms.TwilioWebhook(w.texter, token, publicURL)(rec, r)
	if rec.Code != http.StatusForbidden && err == nil {
		t.Fatalf("a request signed for another URL was accepted: %d", rec.Code)
	}
	if w.send(t, "614-555-0142") != nil {
		t.Fatal("an unsigned STOP opted the number out")
	}
}

func TestAStopRepliedToTwilioOptsOut(t *testing.T) {
	w := setup(t)
	hook(t, w.texter, signed(t, reply("+16145550142", "STOP"), publicURL))
	if err := w.send(t, "614-555-0142"); !errors.Is(err, sms.ErrOptedOut) {
		t.Fatalf("got %v", err)
	}
}

func TestHelpIsAnswered(t *testing.T) {
	w := setup(t)
	rec := hook(t, w.texter, signed(t, reply("+16145550142", "HELP"), publicURL))
	body := rec.Body.String()
	if !strings.Contains(rec.Header().Get("Content-Type"), "xml") || !strings.Contains(body, "<Message>Northside Plumbing") ||
		!strings.Contains(body, "Reply STOP to stop") {
		t.Errorf("HELP answered %q", body)
	}
}

func TestAStatusCallbackLandsOnItsMessage(t *testing.T) {
	w := setup(t)
	if err := w.send(t, "614-555-0142"); err != nil {
		t.Fatal(err)
	}
	id := w.texts(t)[0].MessageID
	callback := publicURL + "?message=" + id.String()
	status := func() string {
		var s string
		if err := w.pool.QueryRow(context.Background(), `select status from roux_message where id = $1`, id).Scan(&s); err != nil {
			t.Fatal(err)
		}
		return s
	}
	hook(t, w.texter, signed(t, url.Values{"MessageSid": {"SM1"}, "MessageStatus": {"delivered"}, "To": {"+16145550142"}}, callback))
	if s := status(); s != "delivered" {
		t.Fatalf("status %q", s)
	}
	// Signed for the URL without the message: refused, so nobody can mark another's message.
	rec := httptest.NewRecorder()
	r := signed(t, url.Values{"MessageSid": {"SM1"}, "MessageStatus": {"failed"}}, publicURL)
	r.URL.RawQuery = "message=" + id.String()
	if err := sms.TwilioWebhook(w.texter, token, publicURL)(rec, r); err == nil && rec.Code != http.StatusForbidden {
		t.Fatal("a callback signed for another URL was accepted")
	}
}

func TestAFailedTextRecordsTwiliosErrorCode(t *testing.T) {
	w := setup(t)
	if err := w.send(t, "614-555-0142"); err != nil {
		t.Fatal(err)
	}
	id := w.texts(t)[0].MessageID
	hook(t, w.texter, signed(t, url.Values{"MessageSid": {"SM1"}, "MessageStatus": {"undelivered"}, "ErrorCode": {"30003"}},
		publicURL+"?message="+id.String()))
	var s, reason string
	if err := w.pool.QueryRow(context.Background(), `select status, reason from roux_message where id = $1`, id).Scan(&s, &reason); err != nil ||
		s != "failed" || reason != "Twilio error 30003" {
		t.Fatalf("%s %q %v", s, reason, err)
	}
}

func TestACanceledTextIsFailed(t *testing.T) {
	w := setup(t)
	if err := w.send(t, "614-555-0142"); err != nil {
		t.Fatal(err)
	}
	id := w.texts(t)[0].MessageID
	hook(t, w.texter, signed(t, url.Values{"MessageSid": {"SM1"}, "MessageStatus": {"canceled"}}, publicURL+"?message="+id.String()))
	var s, reason string
	if err := w.pool.QueryRow(context.Background(), `select status, reason from roux_message where id = $1`, id).Scan(&s, &reason); err != nil ||
		s != "failed" || reason != "Twilio canceled the text" {
		t.Fatalf("%s %q %v", s, reason, err)
	}
}

package sms_test

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/jwcarman/roux/mail"
	"github.com/jwcarman/roux/sms"
)

func TestInDevelopmentATextIsAnEmailToTheNumberAtSMSLocalhost(t *testing.T) {
	var got mail.Message
	to := sms.ToMail(mail.SenderFunc(func(_ context.Context, m mail.Message) error {
		got = m
		return nil
	}))
	body := "Rosa Diaz from Northside Plumbing is on the way, arriving about 2:15 PM"
	id, err := to.Send(context.Background(), sms.Message{To: "+16145550142", Body: body})
	if err != nil || !strings.HasPrefix(id, "dev-") {
		t.Fatalf("id %q, %v", id, err)
	}
	if got.To != "16145550142@sms.localhost" || got.Subject != "Text: Rosa Diaz from Northside Plumbing is on …" || got.Text != body {
		t.Fatalf("email %+v", got)
	}
}

func TestAShortTextIsItsWholeSubject(t *testing.T) {
	var got mail.Message
	to := sms.ToMail(mail.SenderFunc(func(_ context.Context, m mail.Message) error {
		got = m
		return nil
	}))
	if _, err := to.Send(context.Background(), sms.Message{To: "+16145550142", Body: "On the way"}); err != nil {
		t.Fatal(err)
	}
	if got.Subject != "Text: On the way" {
		t.Fatalf("subject %q", got.Subject)
	}
}

func TestAMailServerThatRefusesIsTheTextsError(t *testing.T) {
	refused := errors.New("mail server down")
	to := sms.ToMail(mail.SenderFunc(func(context.Context, mail.Message) error { return refused }))
	if _, err := to.Send(context.Background(), sms.Message{To: "+16145550142", Body: "hi"}); !errors.Is(err, refused) {
		t.Fatalf("got %v", err)
	}
}

func TestNewNamesWhatIsMissing(t *testing.T) {
	if _, err := sms.New(sms.Config{}); err == nil || !strings.Contains(err.Error(), "Sender is required") {
		t.Fatalf("no sender: %v", err)
	}
	s := sms.ToMail(mail.SenderFunc(func(context.Context, mail.Message) error { return nil }))
	if _, err := sms.New(sms.Config{Sender: s}); err == nil || !strings.Contains(err.Error(), "Pool is required") {
		t.Fatalf("no pool: %v", err)
	}
}

func TestDefinedCountsTheAppsTexts(t *testing.T) {
	before := sms.Defined()
	sms.Define(files, "on-my-way", sample)
	if sms.Defined() != before+1 {
		t.Fatalf("defined %d, then %d", before, sms.Defined())
	}
}

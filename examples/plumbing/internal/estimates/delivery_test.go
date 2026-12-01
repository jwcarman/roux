package estimates_test

import (
	"testing"

	"plumbing/internal/customers"
)

// delivery is what the estimate's page says of its delivery: roux_delivery's state, and its note.
func (f *fx) delivery(t *testing.T, id string) (state, note any) {
	t.Helper()
	var e map[string]any
	f.owner.Get("/api/queries/estimate?id="+id).Want(t, 200, "estimate").Decode(t, &e)
	return e["delivery"], e["deliveryNote"]
}

func (f *fx) sentTo(t *testing.T) string {
	t.Helper()
	id := f.draft(t)
	f.line(t, id, f.untaxed, 1)
	f.owner.Post("/api/commands/sendEstimate", map[string]any{"id": id}).Want(t, 200, "send")
	return id
}

func TestADraftHasNoDelivery(t *testing.T) {
	f := setup(t)
	if state, _ := f.delivery(t, f.draft(t)); state != nil {
		t.Fatalf("delivery %v", state)
	}
}

func TestASentEstimateIsSentThenDelivered(t *testing.T) {
	f := setup(t)
	id := f.sentTo(t)
	f.Emails()
	if state, _ := f.delivery(t, id); state != "sent" {
		t.Fatalf("once the inbox has it: %v", state)
	}
	f.EmailDelivered("dana@example.com")
	if state, note := f.delivery(t, id); state != "delivered" || note != nil {
		t.Fatalf("delivered: %v %v", state, note)
	}
}

func TestABouncedEstimateIsNotDelivered(t *testing.T) {
	f := setup(t)
	id := f.sentTo(t)
	f.EmailBounced("dana@example.com")
	state, note := f.delivery(t, id)
	if state != "not_delivered" || note != "Email to dana@example.com bounced" {
		t.Fatalf("%v %v", state, note)
	}
}

func TestABouncedEmailWithADeliveredTextIsDeliveredWithAWarning(t *testing.T) {
	f := setup(t)
	email := "dana@example.com"
	f.reach(t, &email, "614-555-0142", true)
	id := f.sentTo(t)
	f.EmailBounced("dana@example.com")
	f.TextDelivered("+16145550142")
	state, note := f.delivery(t, id)
	if state != "delivered" || note != "Email to dana@example.com bounced" {
		t.Fatalf("%v %v", state, note)
	}
}

func TestSendingToABouncedAddressIsRefused(t *testing.T) {
	f := setup(t)
	f.sentTo(t)
	f.EmailBounced("dana@example.com")
	f.send(t).Want(t, 409, "Dana Diaz"+customers.SuppressedSuffix)
}

func TestABouncedAddressIsSkippedWhenATextGoes(t *testing.T) {
	f := setup(t)
	email := "dana@example.com"
	f.reach(t, &email, "614-555-0142", true)
	f.sentTo(t)
	f.EmailBounced("dana@example.com")
	f.send(t).Want(t, 200, "send by text alone")
	if len(f.Emails()) != 1 || len(f.Texts()) != 2 {
		t.Fatalf("%d emails, %d texts", len(f.Emails()), len(f.Texts()))
	}
}

func TestResendingAfterABounceGoesByText(t *testing.T) {
	f := setup(t)
	email := "dana@example.com"
	f.reach(t, &email, "614-555-0142", true)
	id := f.sentTo(t)
	f.EmailBounced("dana@example.com")
	f.TextFailed("+16145550142")
	if state, _ := f.delivery(t, id); state != "not_delivered" {
		t.Fatalf("both failed: %v", state)
	}
	f.owner.Post("/api/commands/resendEstimate", map[string]any{"id": id}).Want(t, 200, "resend by text")
	f.Texts()
	if state, note := f.delivery(t, id); state != "sent" || note != "Email to dana@example.com bounced" {
		t.Fatalf("resent by text: %v %v", state, note)
	}
}

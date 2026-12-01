package estimates_test

import (
	"testing"

	"plumbing/internal/customers"
)

// delivery is what the estimate's page says of its delivery: the state, and the warning and failure lines.
func (f *fx) delivery(t *testing.T, id string) (state, warning, failure any) {
	t.Helper()
	var e map[string]any
	f.owner.Get("/api/queries/estimate?id="+id).Want(t, 200, "estimate").Decode(t, &e)
	return e["delivery"], e["deliveryWarning"], e["deliveryFailure"]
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
	if state, _, _ := f.delivery(t, f.draft(t)); state != nil {
		t.Fatalf("delivery %v", state)
	}
}

func TestASentEstimateIsSentThenDelivered(t *testing.T) {
	f := setup(t)
	id := f.sentTo(t)
	f.Emails()
	if state, _, _ := f.delivery(t, id); state != "Sent" {
		t.Fatalf("once the inbox has it: %v", state)
	}
	f.EmailDelivered("dana@example.com")
	if state, warning, failure := f.delivery(t, id); state != "Delivered" || warning != nil || failure != nil {
		t.Fatalf("delivered: %v %v %v", state, warning, failure)
	}
}

func TestABouncedEstimateIsNotDelivered(t *testing.T) {
	f := setup(t)
	id := f.sentTo(t)
	f.EmailBounced("dana@example.com")
	state, warning, failure := f.delivery(t, id)
	if state != "Not delivered" || warning != nil || failure != "Email to dana@example.com bounced" {
		t.Fatalf("%v %v %v", state, warning, failure)
	}
}

func TestABouncedEmailWithADeliveredTextIsDeliveredWithAWarning(t *testing.T) {
	f := setup(t)
	email := "dana@example.com"
	f.reach(t, &email, "614-555-0142", true)
	id := f.sentTo(t)
	f.EmailBounced("dana@example.com")
	f.TextDelivered("+16145550142")
	state, warning, failure := f.delivery(t, id)
	if state != "Delivered" || warning != "Email to dana@example.com bounced" || failure != nil {
		t.Fatalf("%v %v %v", state, warning, failure)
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
	if state, _, _ := f.delivery(t, id); state != "Not delivered" {
		t.Fatalf("both failed: %v", state)
	}
	f.owner.Post("/api/commands/resendEstimate", map[string]any{"id": id}).Want(t, 200, "resend by text")
	f.Texts()
	if state, warning, _ := f.delivery(t, id); state != "Sent" || warning != "Email to dana@example.com bounced" {
		t.Fatalf("resent by text: %v %v", state, warning)
	}
}

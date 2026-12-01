package invoices_test

import (
	"context"
	"testing"

	"plumbing/internal/customers"
	"plumbing/internal/invoices"
)

func TestAnInvoiceShowsWhetherItWasDelivered(t *testing.T) {
	f := setup(t)
	id, _ := f.sentInvoice(t)
	if e := f.get(t, id); e.Delivery == nil || *e.Delivery != invoices.InvoiceDeliverySent {
		t.Fatalf("sent: %v", e.Delivery)
	}
	f.EmailDelivered("dana@example.com")
	if e := f.get(t, id); *e.Delivery != invoices.InvoiceDeliveryDelivered || e.DeliveryWarning != nil || e.DeliveryFailure != nil {
		t.Fatalf("delivered: %v %v %v", *e.Delivery, e.DeliveryWarning, e.DeliveryFailure)
	}
}

func TestABouncedInvoiceIsNotDeliveredAndTheAddressIsRefused(t *testing.T) {
	f := setup(t)
	id, _ := f.sentInvoice(t)
	f.EmailBounced("dana@example.com")
	e := f.get(t, id)
	if *e.Delivery != invoices.InvoiceDeliveryNotDelivered || e.DeliveryFailure == nil || *e.DeliveryFailure != "Email to dana@example.com bounced" {
		t.Fatalf("bounced: %v %v", *e.Delivery, e.DeliveryFailure)
	}
	f.conflict(t, "resendInvoice", map[string]any{"id": id}, "Dana Diaz"+customers.SuppressedSuffix)
}

func TestABouncedInvoiceTextedTooIsDeliveredWithAWarning(t *testing.T) {
	f := setup(t)
	if _, err := f.Pool.Exec(context.Background(), `update customer set phone = '614-555-0142', send_texts = true`); err != nil {
		t.Fatal(err)
	}
	id, _ := f.sentInvoice(t)
	f.EmailBounced("dana@example.com")
	f.TextDelivered("+16145550142")
	e := f.get(t, id)
	if *e.Delivery != invoices.InvoiceDeliveryDelivered || e.DeliveryWarning == nil || *e.DeliveryWarning != "Email to dana@example.com bounced" {
		t.Fatalf("%v %v", *e.Delivery, e.DeliveryWarning)
	}
}

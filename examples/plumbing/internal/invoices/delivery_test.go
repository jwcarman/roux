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
	if e := f.get(t, id); *e.Delivery != invoices.InvoiceDeliveryDelivered || e.DeliveryNote != nil {
		t.Fatalf("delivered: %v %v", *e.Delivery, e.DeliveryNote)
	}
}

func TestABouncedInvoiceIsNotDeliveredAndTheAddressIsRefused(t *testing.T) {
	f := setup(t)
	id, _ := f.sentInvoice(t)
	f.EmailBounced("dana@example.com")
	e := f.get(t, id)
	if *e.Delivery != invoices.InvoiceDeliveryNotDelivered || e.DeliveryNote == nil || *e.DeliveryNote != "Email to dana@example.com bounced" {
		t.Fatalf("bounced: %v %v", *e.Delivery, e.DeliveryNote)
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
	if *e.Delivery != invoices.InvoiceDeliveryDelivered || e.DeliveryNote == nil || *e.DeliveryNote != "Email to dana@example.com bounced" {
		t.Fatalf("%v %v", *e.Delivery, e.DeliveryNote)
	}
}

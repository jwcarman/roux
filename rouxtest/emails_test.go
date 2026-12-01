package rouxtest_test

import (
	"context"
	"errors"
	"os"
	"testing"

	"github.com/google/uuid"

	"github.com/jwcarman/roux/mail"
	"github.com/jwcarman/roux/outbox"
	"github.com/jwcarman/roux/pgdb"
	"github.com/jwcarman/roux/rouxtest"
)

var welcome = mail.Define(os.DirFS("testdata"), "welcome", "Dana")

func sendWelcome(t *testing.T, a *rouxtest.App, to string) error {
	t.Helper()
	ctx := context.Background()
	tx, err := a.Pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer pgdb.Rollback(ctx, tx)
	if err := welcome.Send(ctx, tx, a.Kit().Mail, to, outbox.About{Kind: "customer", ID: uuid.New()}, "Dana"); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func TestEmailsAreKeptForTheTest(t *testing.T) {
	a := rouxtest.New(t, "rouxtest_emails")
	if err := sendWelcome(t, a, "dana@example.com"); err != nil {
		t.Fatal(err)
	}
	got := a.Emails()
	if len(got) != 1 || got[0].To != "dana@example.com" || got[0].Subject != "Welcome, Dana" || got[0].HTML == "" {
		t.Fatalf("emails %+v", got)
	}
}

func TestEmailBouncedMarksTheMessageAndSuppresses(t *testing.T) {
	a := rouxtest.New(t, "rouxtest_email_bounced")
	if err := sendWelcome(t, a, "dana@example.com"); err != nil {
		t.Fatal(err)
	}
	a.EmailBounced("Dana@Example.com")
	if got := statuses(t, a, "email"); len(got) != 1 || got[0] != "bounced" {
		t.Fatalf("statuses %v", got)
	}
	if err := sendWelcome(t, a, "dana@example.com"); !errors.Is(err, mail.ErrSuppressed) {
		t.Fatalf("an email to the bounced address: %v", err)
	}
}

func TestEmailDeliveredMarksTheLatestEmail(t *testing.T) {
	a := rouxtest.New(t, "rouxtest_email_delivered")
	if err := sendWelcome(t, a, "dana@example.com"); err != nil {
		t.Fatal(err)
	}
	a.EmailDelivered("dana@example.com")
	if got := statuses(t, a, "email"); len(got) != 1 || got[0] != "delivered" {
		t.Fatalf("statuses %v", got)
	}
}

package rouxtest_test

import (
	"context"
	"errors"
	"os"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/jwcarman/roux/outbox"
	"github.com/jwcarman/roux/pgdb"
	"github.com/jwcarman/roux/rouxtest"
	"github.com/jwcarman/roux/sms"
)

var hello = sms.Define(os.DirFS("testdata"), "hello", "Dana")

func sendHello(t *testing.T, a *rouxtest.App, to string) error {
	t.Helper()
	ctx := context.Background()
	tx, err := a.Pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer pgdb.Rollback(ctx, tx)
	if err := hello.Send(ctx, tx, a.Kit().SMS, to, outbox.About{Kind: "customer", ID: uuid.New()}, "Dana"); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func TestTextsAreKeptForTheTest(t *testing.T) {
	a := rouxtest.New(t, "rouxtest_texts")
	if err := sendHello(t, a, "614-555-0142"); err != nil {
		t.Fatal(err)
	}
	got := a.Texts()
	if len(got) != 1 || got[0].To != "+16145550142" || got[0].Body != "Hello from Test App, Dana" || got[0].ID == uuid.Nil {
		t.Fatalf("texts %+v", got)
	}
}

func TestATextInOfStopOptsTheNumberOut(t *testing.T) {
	a := rouxtest.New(t, "rouxtest_texts")
	a.TextIn("+16145550142", "STOP")
	if err := sendHello(t, a, "614-555-0142"); !errors.Is(err, sms.ErrOptedOut) {
		t.Fatalf("got %v", err)
	}
	a.TextIn("+16145550142", "START")
	if err := sendHello(t, a, "614-555-0142"); err != nil {
		t.Fatal(err)
	}
	if len(a.Texts()) != 1 {
		t.Fatal("the number that opted back in was not texted")
	}
}

func TestTextDeliveredMarksTheLatestText(t *testing.T) {
	a := rouxtest.New(t, "rouxtest_text_delivered")
	for range 2 {
		if err := sendHello(t, a, "614-555-0142"); err != nil {
			t.Fatal(err)
		}
	}
	a.TextDelivered("+16145550142")
	if got := statuses(t, a, "text"); len(got) != 2 || got[0] != "sent" || got[1] != "delivered" {
		t.Fatalf("oldest first: %v", got)
	}
	a.TextFailed("+16145550142")
	if got := statuses(t, a, "text"); got[1] != "delivered" {
		t.Fatalf("a delivered text stays delivered: %v", got)
	}
}

// statuses is each message's status on the channel, oldest first.
func statuses(t *testing.T, a *rouxtest.App, channel string) []string {
	t.Helper()
	rows, err := a.Pool.Query(context.Background(), `select status from roux_message where channel = $1 order by queued_at, seq`, channel)
	if err != nil {
		t.Fatal(err)
	}
	all, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		t.Fatal(err)
	}
	return all
}

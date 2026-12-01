package rouxtest_test

import (
	"context"
	"errors"
	"os"
	"testing"

	"github.com/jwcarman/roux/pgdb"
	"github.com/jwcarman/roux/rouxtest"
	"github.com/jwcarman/roux/sms"
)

var hello = sms.Define(os.DirFS("testdata"), "hello", "Dana")

func sendHello(t *testing.T, a *rouxtest.App, to string) error {
	t.Helper()
	tx, err := a.Pool.Begin(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	defer pgdb.Rollback(context.Background(), tx)
	ctx, commit := pgdb.WithAfterCommit(context.Background())
	err = hello.Send(ctx, tx, a.Kit().SMS, to, "Dana")
	commit(context.Background())
	return err
}

func TestTextsAreKeptForTheTest(t *testing.T) {
	a := rouxtest.New(t, "rouxtest_texts")
	if err := sendHello(t, a, "614-555-0142"); err != nil {
		t.Fatal(err)
	}
	got := a.Texts()
	if len(got) != 1 || got[0] != (sms.Message{To: "+16145550142", Body: "Hello from Test App, Dana"}) {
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

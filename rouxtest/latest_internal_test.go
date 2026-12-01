package rouxtest

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/jwcarman/roux/outbox"
)

func TestEmailBouncedForAnAddressNeverSentFails(t *testing.T) {
	a := New(t, "rouxtest_never_sent")
	_, err := latestMessage(a, "email", "nobody@example.com")
	if err == nil || !strings.Contains(err.Error(), "no email to nobody@example.com") {
		t.Fatalf("got %v", err)
	}
}

func TestAnOutboxThatNeverSettlesFailsNamingIt(t *testing.T) {
	a := New(t, "rouxtest_never_settles")
	if err := a.box.Stop(context.Background()); err != nil { // nothing will deliver what is queued now
		t.Fatal(err)
	}
	tx, err := a.Pool.Begin(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if _, err := a.box.EnqueueEmail(context.Background(), tx, outbox.About{Kind: "test", ID: uuid.New()}, "stuck",
		outbox.Email{To: "dana@example.com"}); err != nil {
		t.Fatal(err)
	}
	if err := tx.Commit(context.Background()); err != nil {
		t.Fatal(err)
	}
	err = a.settled(50 * time.Millisecond)
	if err == nil || !strings.Contains(err.Error(), "still delivering") {
		t.Fatalf("got %v", err)
	}
}

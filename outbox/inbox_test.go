package outbox_test

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/jwcarman/roux/outbox"
)

func TestInboxKeepsEachMessage(t *testing.T) {
	pool := migrated(t, "outbox_inbox")
	clock := noon
	inbox := &outbox.Inbox{Pool: pool, Clock: func() time.Time { return clock }}
	ctx := context.Background()

	email := outbox.Email{ID: uuid.New(), To: "dana@example.com", Subject: "Your estimate", Text: "See it", HTML: "<p>See it</p>"}
	id, err := inbox.SendEmail(ctx, email)
	if err != nil || !strings.HasPrefix(id, "inbox-") {
		t.Fatalf("SendEmail = %q, %v", id, err)
	}
	clock = noon.Add(time.Minute)
	txt := outbox.Text{ID: uuid.New(), To: "+16145550142", Body: "On the way"}
	if _, err := inbox.SendText(ctx, txt); err != nil {
		t.Fatal(err)
	}

	all, err := inbox.Messages(ctx, "")
	if err != nil {
		t.Fatal(err)
	}
	if len(all) != 2 {
		t.Fatalf("%d messages", len(all))
	}
	newest, oldest := all[0], all[1]
	if newest.Channel != "text" || newest.MessageID != txt.ID || newest.To != txt.To || newest.Text != "On the way" || !newest.At.Equal(clock) {
		t.Errorf("newest %+v", newest)
	}
	if oldest.Channel != "email" || oldest.MessageID != email.ID || oldest.Subject != "Your estimate" || oldest.Text != "See it" ||
		oldest.HTML != "<p>See it</p>" || !oldest.At.Equal(noon) {
		t.Errorf("oldest %+v", oldest)
	}

	texts, err := inbox.Messages(ctx, "+16145550142")
	if err != nil || len(texts) != 1 || texts[0].Channel != "text" {
		t.Fatalf("to the number: %+v, %v", texts, err)
	}
}

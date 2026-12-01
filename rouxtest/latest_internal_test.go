package rouxtest

import (
	"strings"
	"testing"
)

func TestEmailBouncedForAnAddressNeverSentFails(t *testing.T) {
	a := New(t, "rouxtest_never_sent")
	_, err := latestMessage(a, "email", "nobody@example.com")
	if err == nil || !strings.Contains(err.Error(), "no email to nobody@example.com") {
		t.Fatalf("got %v", err)
	}
}

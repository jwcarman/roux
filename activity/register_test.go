package activity_test

import (
	"context"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/jwcarman/roux/activity"
)

// oldWording is a kind as an earlier version of an app appended it; newWording is the same kind
// as the app now words it.
type oldWording struct {
	Name string `json:"name"`
}

func (oldWording) Type() string       { return "thing.reworded" }
func (a oldWording) Describe() string { return "Renamed it " + a.Name }

type newWording struct {
	Name string `json:"name"`
}

func (newWording) Type() string       { return "thing.reworded" }
func (a newWording) Describe() string { return "Now called " + a.Name }

// counted's details are a number; a row written with text there no longer decodes.
type counted struct {
	Count int `json:"count"`
}

func (counted) Type() string       { return "thing.counted" }
func (a counted) Describe() string { return "Counted" }

type miscounted struct {
	Count string `json:"count"`
}

func (miscounted) Type() string       { return "thing.counted" }
func (a miscounted) Describe() string { return "Counted " + a.Count }

func init() {
	activity.Register[newWording]()
	activity.Register[counted]()
}

func descriptions(t *testing.T, id uuid.UUID, pool activity.Querier) []string {
	t.Helper()
	h, err := activity.History(context.Background(), pool, nil, id, req(t, 0, 20))
	if err != nil {
		t.Fatal(err)
	}
	var out []string
	for _, e := range h.Data {
		out = append(out, e.Description)
	}
	return out
}

func TestARegisteredTypeIsRenderedFromItsDetailsWhenRead(t *testing.T) {
	pool := setup(t)
	id := uuid.New()
	if err := activity.Append(context.Background(), pool, t0, id, oldWording{Name: "Kettle"}); err != nil {
		t.Fatal(err)
	}
	if got := descriptions(t, id, pool); len(got) != 1 || got[0] != "Now called Kettle" {
		t.Fatalf("history = %v, want the registered wording", got)
	}
}

func TestARowWhoseDetailsNoLongerDecodeShowsItsStoredSentence(t *testing.T) {
	pool := setup(t)
	id := uuid.New()
	if err := activity.Append(context.Background(), pool, t0, id, miscounted{Count: "many"}); err != nil {
		t.Fatal(err)
	}
	if got := descriptions(t, id, pool); len(got) != 1 || got[0] != "Counted many" {
		t.Fatalf("history = %v, want the stored sentence", got)
	}
}

func TestAnUnregisteredTypeShowsItsStoredSentence(t *testing.T) {
	pool := setup(t)
	id := uuid.New()
	if err := activity.Append(context.Background(), pool, t0, id, renamed{From: "a", To: "b"}); err != nil {
		t.Fatal(err)
	}
	if got := descriptions(t, id, pool); len(got) != 1 || got[0] != "Renamed from a to b" {
		t.Fatalf("history = %v", got)
	}
}

func TestRegisteringATypeTwicePanicsNamingIt(t *testing.T) {
	defer func() {
		if r := recover(); r == nil || !strings.Contains(r.(string), "thing.reworded") {
			t.Fatalf("recover = %v", r)
		}
	}()
	activity.Register[newWording]()
}

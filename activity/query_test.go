package activity_test

import (
	"context"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/jwcarman/roux/activity"
	"github.com/jwcarman/roux/authn"
	"github.com/jwcarman/roux/cqrs"
	"github.com/jwcarman/roux/page"
	"github.com/jwcarman/roux/problem"
	"github.com/jwcarman/roux/rouxtest"
)

// thingHistoryArgs name the record whose history the query answers.
type thingHistoryArgs struct {
	ID string `query:"id"`
}

// A record's history is a cqrs query, as the guides show it: History reads with the db its Run is
// given, and the browser pages it with pageIndex.
func TestARecordsHistoryIsACqrsQuery(t *testing.T) {
	a := rouxtest.New(t, "activity_query", cqrs.Module{}.Migrations()...)
	a.Role("READER", "things.read")
	thing := uuid.New()
	ctx := context.Background()
	if err := activity.Append(ctx, a.Pool, t0, thing, created{}); err != nil {
		t.Fatal(err)
	}
	if err := activity.Append(ctx, a.Pool, t0.Add(time.Minute), thing, renamed{From: "a", To: "b"}); err != nil {
		t.Fatal(err)
	}
	cqrs.Mount(a.Kit(), cqrs.Query[thingHistoryArgs, activity.Entry]{
		Name: "thingHistory", Permission: "things.read",
		Run: func(ctx context.Context, db page.Querier, _ *authn.Principal, req page.Request, _ string, args thingHistoryArgs) (page.Page[activity.Entry], error) {
			id, err := uuid.Parse(args.ID)
			if err != nil {
				return page.Page[activity.Entry]{}, problem.NotFound("")
			}
			return activity.History(ctx, db, nil, id, req)
		},
	})
	a.Serve()
	reader := a.SignedIn(a.Person("Rita", "READER"))
	var got struct {
		Data []struct {
			Type string `json:"type"`
		} `json:"data"`
	}
	reader.Get("/api/queries/thingHistory?id="+thing.String()+"&pageIndex=0").Want(t, 200, "the history").Decode(t, &got)
	var types []string
	for _, e := range got.Data {
		types = append(types, e.Type)
	}
	if !slices.Equal(types, []string{"thing.renamed", "thing.created"}) {
		t.Errorf("history = %v, want newest first", types)
	}
	reader.Get("/api/queries/thingHistory?id=nope").Want(t, 404, "not an id")
}

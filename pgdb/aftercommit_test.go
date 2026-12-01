package pgdb_test

import (
	"context"
	"errors"
	"testing"

	"github.com/jwcarman/roux/pgdb"
)

func TestWorkQueuedAfterTheCommitRunsInOrderWhenRunIsCalled(t *testing.T) {
	ctx, run := pgdb.WithAfterCommit(context.Background())
	var did []string
	for _, step := range []string{"first", "second"} {
		if err := pgdb.AfterCommit(ctx, func(context.Context) { did = append(did, step) }); err != nil {
			t.Fatal(err)
		}
	}
	if len(did) != 0 {
		t.Fatalf("ran before the commit: %v", did)
	}

	run(ctx)

	if len(did) != 2 || did[0] != "first" || did[1] != "second" {
		t.Fatalf("did %v", did)
	}
	run(ctx)
	if len(did) != 2 {
		t.Fatalf("ran twice: %v", did)
	}
}

func TestWorkQueuedOutsideATransactionIsRefused(t *testing.T) {
	err := pgdb.AfterCommit(context.Background(), func(context.Context) { t.Fatal("ran") })

	if !errors.Is(err, pgdb.ErrNoTransaction) {
		t.Fatalf("err %v", err)
	}
}

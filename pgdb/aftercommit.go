package pgdb

import (
	"context"
	"errors"
	"sync"
)

// ErrNoTransaction is AfterCommit called where no transaction will call its work: outside a command.
var ErrNoTransaction = errors.New("pgdb: AfterCommit was called outside a transaction that runs work after it commits; " +
	"call it from a command's Run (cqrs), whose transaction does")

type afterCommitKey struct{}

// afterCommit is the work queued in one transaction.
type afterCommit struct {
	mu  sync.Mutex
	fns []func(context.Context)
}

// WithAfterCommit is ctx carrying a place for AfterCommit's work, and run, which does that work in the order it was
// queued, once. Whoever begins the transaction calls run after it commits, and never when it rolls back: cqrs does for
// every command. Work that must not happen unless the change is kept (an email to a customer) waits for it.
func WithAfterCommit(ctx context.Context) (context.Context, func(context.Context)) {
	queue := &afterCommit{}
	run := func(ctx context.Context) {
		queue.mu.Lock()
		fns := queue.fns
		queue.fns = nil
		queue.mu.Unlock()
		for _, fn := range fns {
			fn(ctx)
		}
	}
	return context.WithValue(ctx, afterCommitKey{}, queue), run
}

// AfterCommit queues fn to run once the transaction ctx belongs to commits; if it rolls back, fn never runs. Outside
// such a transaction it is ErrNoTransaction, so work meant for after a commit never runs before one, or silently never.
func AfterCommit(ctx context.Context, fn func(context.Context)) error {
	queue, ok := ctx.Value(afterCommitKey{}).(*afterCommit)
	if !ok {
		return ErrNoTransaction
	}
	queue.mu.Lock()
	defer queue.mu.Unlock()
	queue.fns = append(queue.fns, fn)
	return nil
}

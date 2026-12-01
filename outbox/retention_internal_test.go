package outbox

import (
	"testing"
	"time"

	"github.com/riverqueue/river"
)

func TestEveryFinishedJobIsKeptOnlyAMinute(t *testing.T) {
	cfg := New(Config{Clock: time.Now}).riverConfig(river.NewWorkers())
	for name, kept := range map[string]time.Duration{
		"completed": cfg.CompletedJobRetentionPeriod,
		"discarded": cfg.DiscardedJobRetentionPeriod,
		"cancelled": cfg.CancelledJobRetentionPeriod,
	} {
		if kept != time.Minute {
			t.Errorf("a %s job is kept %v: it holds the message's content, so a minute at most", name, kept)
		}
	}
}

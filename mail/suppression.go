package mail

import (
	"context"
	"embed"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/jwcarman/roux/outbox"
	"github.com/jwcarman/roux/pgdb"
)

//go:embed migrations/*.sql
var migrations embed.FS

// Migration is the suppressed addresses (roux_mail_suppression).
var Migration = pgdb.Migration{Name: "roux-mail", FS: migrations, Dir: "migrations"}

// ErrSuppressed is Send to an address an earlier email bounced from (or whose owner marked one as
// spam): nothing is queued. Refuse naming the person and the fix, correcting the address.
var ErrSuppressed = errors.New("mail: the address is suppressed")

type suppressedAddress struct{ address, reason string }

func (s suppressedAddress) Error() string {
	return fmt.Sprintf("mail: %s is suppressed: an earlier email bounced (%s); correct the address", s.address, s.reason)
}

func (suppressedAddress) Is(target error) bool { return target == ErrSuppressed }

// Suppress stops emails to address (any case): a bounce or a complaint, in the provider's words.
func Suppress(ctx context.Context, db outbox.DB, address, reason string, at time.Time) error {
	_, err := db.Exec(ctx, `insert into roux_mail_suppression (address, at, reason) values ($1, $2, $3)
		on conflict (address) do update set at = excluded.at, reason = excluded.reason`, strings.ToLower(address), at, reason)
	return err
}

func suppressed(ctx context.Context, tx pgx.Tx, address string) error {
	var reason string
	err := tx.QueryRow(ctx, `select reason from roux_mail_suppression where address = $1`, strings.ToLower(address)).Scan(&reason)
	switch {
	case err == nil:
		return suppressedAddress{address: address, reason: reason}
	case errors.Is(err, pgx.ErrNoRows):
		return nil
	default:
		return err
	}
}

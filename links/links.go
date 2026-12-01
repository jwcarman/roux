// Package links is emailed links: a long random token that opens one record (a customer's estimate,
// an invoice) to whoever holds it, with no sign-in. Issue makes a record's link, revoking the one
// before; Revoke stops it; Open finds the record a token opens and records the first view. A contract
// endpoint with "link" in place of "permission" opens the link for its handler (cqrs.LinkLookup,
// cqrs.LinkCommand), so an app calls Issue and Revoke and never Open.
package links

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"embed"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"net/http"
	"regexp"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/jwcarman/roux/authn"
	"github.com/jwcarman/roux/pgdb"
	"github.com/jwcarman/roux/problem"
)

//go:embed migrations/*.sql
var migrations embed.FS

// Migration is the links' table, roux_link. An app's views may read its kind, subject, revoked_at and
// first_viewed_at: the live link of a record is the row with revoked_at null.
var Migration = pgdb.Migration{Name: "roux-links", FS: migrations, Dir: "migrations"}

// Link is what a token opens: one record of a kind.
type Link struct {
	Kind    string
	Subject uuid.UUID
}

// goneMessage is what someone holding a link that no longer works is told.
const goneMessage = "This link no longer works: ask whoever sent it for a new one"

var kindPattern = regexp.MustCompile(`^[a-z][a-z0-9]*$`)

func checkKind(kind string) error {
	if len(kind) > 50 || !kindPattern.MatchString(kind) {
		return fmt.Errorf("links: kind %q must be a lower-case word of at most 50 characters (estimate)", kind)
	}
	return nil
}

// Issue makes the record's link and returns its token, a 256-bit URL-safe value to put in the link
// emailed. The record's earlier link stops working. Call it in the transaction that sends the record,
// so a rollback leaves the earlier link live.
func Issue(ctx context.Context, db authn.DBTX, now time.Time, kind string, subject uuid.UUID) (string, error) {
	if err := checkKind(kind); err != nil {
		return "", err
	}
	if err := Revoke(ctx, db, now, kind, subject); err != nil {
		return "", err
	}
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	token := base64.RawURLEncoding.EncodeToString(b)
	_, err := db.Exec(ctx, `insert into roux_link (token_hash, kind, subject, issued_at) values ($1, $2, $3, $4)`,
		hash(token), kind, subject, now)
	return token, err
}

// Revoke stops the record's link, if it has one: when the record no longer stands (an invoice voided).
func Revoke(ctx context.Context, db authn.DBTX, now time.Time, kind string, subject uuid.UUID) error {
	if err := checkKind(kind); err != nil {
		return err
	}
	_, err := db.Exec(ctx, `update roux_link set revoked_at = $3 where kind = $1 and subject = $2 and revoked_at is null`,
		kind, subject, now)
	return err
}

// Open is the record a live link of this kind opens, recording now as its first view if it has
// none. A token that is unknown, revoked or of another kind is a 410 Gone naming no record.
func Open(ctx context.Context, db authn.DBTX, now time.Time, kind, token string) (Link, error) {
	link := Link{Kind: kind}
	err := db.QueryRow(ctx, `
		update roux_link set first_viewed_at = coalesce(first_viewed_at, $3)
		 where token_hash = $1 and kind = $2 and revoked_at is null
		returning subject`, hash(token), kind, now).Scan(&link.Subject)
	if errors.Is(err, pgx.ErrNoRows) {
		return Link{}, problem.New(http.StatusGone, goneMessage)
	}
	return link, err
}

func hash(token string) string {
	sum := sha256.Sum256([]byte(token))
	return hex.EncodeToString(sum[:])
}

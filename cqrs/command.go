package cqrs

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"reflect"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/jwcarman/roux/api"
	"github.com/jwcarman/roux/app"
	"github.com/jwcarman/roux/authn"
	"github.com/jwcarman/roux/money"
	"github.com/jwcarman/roux/pgdb"
	"github.com/jwcarman/roux/problem"
)

// Input is a command's input as it arrives: Validate answers the clean input, or
// problem.Validation with each violation's Field the input's JSON member it is about.
type Input[I any] interface {
	Validate() (I, error)
}

// Priced is a command's input that takes amounts of money (the contract's "money"), as roux generate
// writes it: Amounts names them, and the runtime hands it the organization's currency (ORG_CURRENCY)
// before Validate, which refuses an amount in any other. An app whose contract takes money and whose
// organization deals in no currency does not start.
type Priced interface {
	Amounts() []string
	UseCurrency(money.Currency)
}

// Command is a typed change. Run gets a transaction the command log shares, so an
// Idempotency-Key is recorded only when the change commits.
type Command[I Input[I], O any] struct {
	Name       string
	Permission string
	// Emits names the events a success means; screens refetch the queries that depend on them.
	Emits []string
	Run   func(ctx context.Context, tx pgx.Tx, caller *authn.Principal, in I) (O, error)
}

// Answer is what a command answers.
type Answer[O any] struct {
	Result O        `json:"result"`
	Events []string `json:"events"`
}

func (c Command[I, O]) Describe() Description {
	return Description{Kind: KindCommand, Name: c.Name, Permission: c.Permission, Events: c.Emits,
		In: reflect.TypeFor[I](), Out: reflect.TypeFor[O]()}
}

// currency is the organization's currency, for an input that takes money; it panics, naming the fix, when
// the input takes money and the organization deals in none, so the app fails as it starts.
func (c Command[I, O]) currency(k *app.Kit) money.Currency {
	priced, ok := any(new(I)).(Priced)
	if !ok {
		return ""
	}
	var code *string
	if k.Organization != nil {
		code = k.Organization().Currency
	}
	if code == nil {
		panic(fmt.Sprintf("cqrs: %s takes an amount of money (%s), and the organization deals in no currency; set ORG_CURRENCY (USD)",
			c.Name, `"`+strings.Join(priced.Amounts(), `", "`)+`"`))
	}
	return money.Currency(*code)
}

// IdempotencyKey is the header a client sends to make a command safe to repeat: a UUID per attempt.
const IdempotencyKey = "Idempotency-Key"

func (c Command[I, O]) register(k *app.Kit) {
	currency := c.currency(k)
	k.HandleOperation(app.Operation{Kind: "command", Name: c.Name}, "POST /api/commands/"+c.Name, c.Permission, func(w http.ResponseWriter, r *http.Request) error {
		return c.handle(k, currency, w, r)
	})
}

// handle decodes and validates the input, then runs the command in a transaction.
func (c Command[I, O]) handle(k *app.Kit, currency money.Currency, w http.ResponseWriter, r *http.Request) error {
	var raw I
	if err := api.Decode(r, &raw); err != nil {
		return err
	}
	if priced, ok := any(&raw).(Priced); ok {
		priced.UseCurrency(currency)
	}
	in, err := raw.Validate()
	if err != nil {
		return err
	}
	key, err := idempotencyKeyOf(r)
	if err != nil {
		return err
	}
	caller := authn.PrincipalFrom(r.Context())
	// Work the command queues with pgdb.AfterCommit runs once its transaction commits, never after a rollback.
	ctx, afterCommit := pgdb.WithAfterCommit(r.Context())
	var answer Answer[O]
	replayed := false
	err = pgx.BeginFunc(ctx, k.Pool, func(tx pgx.Tx) error {
		var err error
		if key != nil {
			if replayed, err = c.replay(ctx, tx, *key, caller, &answer); replayed || err != nil {
				return err
			}
		}
		answer, err = c.runLogged(ctx, tx, key, caller, in)
		return err
	})
	var p *problem.Problem
	if errors.As(err, &p) {
		return p
	}
	if err != nil {
		return err
	}
	afterCommit(ctx)
	if replayed {
		w.Header().Set("Idempotent-Replayed", "true")
	}
	return api.JSON(w, http.StatusOK, answer)
}

// idempotencyKeyOf is the request's Idempotency-Key, nil when it sends none.
func idempotencyKeyOf(r *http.Request) (*uuid.UUID, error) {
	h := r.Header.Get(IdempotencyKey)
	if h == "" {
		return nil, nil
	}
	parsed, err := uuid.Parse(h)
	if err != nil {
		return nil, problem.BadRequest("The Idempotency-Key header must be a UUID")
	}
	return &parsed, nil
}

// replay claims key in the command log. When the key was claimed before, it answers true with the
// first attempt's answer in answer, once that attempt has committed, and refuses a key that
// someone else or another command used.
func (c Command[I, O]) replay(ctx context.Context, tx pgx.Tx, key uuid.UUID, caller *authn.Principal, answer *Answer[O]) (bool, error) {
	// A second request with the key waits here until the first commits or rolls back.
	tag, err := tx.Exec(ctx, `insert into command_log (key, name, caller) values ($1, $2, $3) on conflict do nothing`,
		key, c.Name, caller.IdentityID)
	if err != nil {
		return false, err
	}
	if tag.RowsAffected() > 0 {
		return false, nil
	}
	var stored []byte
	var name string
	var owner uuid.UUID
	if err := tx.QueryRow(ctx, `select name, caller, result from command_log where key = $1`, key).Scan(&name, &owner, &stored); err != nil {
		return true, err
	}
	if owner != caller.IdentityID {
		return true, problem.Conflict("This Idempotency-Key was used by someone else; send a new one (a fresh UUID per attempt)")
	}
	if name != c.Name {
		return true, problem.Conflict("This Idempotency-Key was used for another command")
	}
	return true, json.Unmarshal(stored, answer)
}

// runLogged runs the command and, when it has a key, stores its answer against the key.
func (c Command[I, O]) runLogged(ctx context.Context, tx pgx.Tx, key *uuid.UUID, caller *authn.Principal, in I) (Answer[O], error) {
	out, err := c.Run(ctx, tx, caller, in)
	if err != nil {
		return Answer[O]{}, err
	}
	answer := Answer[O]{Result: out, Events: c.Emits}
	if key == nil {
		return answer, nil
	}
	stored, err := json.Marshal(answer)
	if err != nil {
		return answer, err
	}
	_, err = tx.Exec(ctx, `update command_log set result = $2 where key = $1`, *key, stored)
	return answer, err
}

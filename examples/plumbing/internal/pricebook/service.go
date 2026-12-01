package pricebook

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/jwcarman/roux/authn"
	"github.com/jwcarman/roux/money"
	"github.com/jwcarman/roux/page"
	"github.com/jwcarman/roux/problem"
)

// What the price book's refusals say.
const (
	NameTaken         = "Another item has this name"
	NotFound          = "No such price book item"
	AlreadyRetired    = "This item is retired already"
	AlreadyInUse      = "This item is not retired"
	RetiredNotOffered = "This item is retired: restore it to use it"
)

// Service is the price book's operations; it implements the contract's Handlers (handlers.go).
type Service struct {
	Clock func() time.Time
	// Locale is the organization's, for the prices a picker shows.
	Locale func() string
}

// Item is what an estimate's line copies from a price book item.
type Item struct {
	ID          uuid.UUID
	Name        string
	Description string
	Price       money.Money
	Taxable     bool
}

// Add adds an item; its name is the only one ignoring case.
func (s Service) Add(ctx context.Context, tx pgx.Tx, caller *authn.Principal, name, description string, price money.Money, taxable bool) (uuid.UUID, error) {
	var taken bool
	if err := tx.QueryRow(ctx, `select exists (select 1 from price_item where lower(name) = lower($1))`, name).Scan(&taken); err != nil {
		return uuid.Nil, err
	}
	if taken {
		return uuid.Nil, problem.InvalidField("name", NameTaken)
	}
	var id uuid.UUID
	err := tx.QueryRow(ctx, `
		insert into price_item (name, description, price_minor_units, price_currency, taxable, created_at, created_by, modified_at, modified_by)
		values ($1, $2, $3, $4, $5, $6, $7, $6, $7) returning id`,
		name, description, price.MinorUnits, price.Currency, taxable, s.Clock(), caller.IdentityID).Scan(&id)
	return id, err
}

// SetRetired retires an item (retired true) or restores it; an item already so is a 409.
func (s Service) SetRetired(ctx context.Context, tx pgx.Tx, caller *authn.Principal, id uuid.UUID, retired bool) error {
	var retiredNow bool
	err := tx.QueryRow(ctx, `select retired_at is not null from price_item where id = $1 for update`, id).Scan(&retiredNow)
	if errors.Is(err, pgx.ErrNoRows) {
		return problem.NotFound(NotFound)
	}
	if err != nil {
		return err
	}
	if retiredNow == retired {
		if retired {
			return problem.Conflict(AlreadyRetired)
		}
		return problem.Conflict(AlreadyInUse)
	}
	now := s.Clock()
	var at *time.Time
	if retired {
		at = &now
	}
	_, err = tx.Exec(ctx, `
		update price_item set retired_at = $2, version = version + 1, modified_at = $3, modified_by = $4 where id = $1`,
		id, at, now, caller.IdentityID)
	return err
}

// Offered is an item as a line copies it; an unknown one is a 404 and a retired one is refused under
// field.
func Offered(ctx context.Context, db page.Querier, field string, id uuid.UUID) (Item, error) {
	var it Item
	var retired bool
	err := db.QueryRow(ctx, `
		select id, name, description, price, taxable, status = 'Retired' from price_item_list where id = $1`, id).
		Scan(&it.ID, &it.Name, &it.Description, &it.Price, &it.Taxable, &retired)
	if errors.Is(err, pgx.ErrNoRows) {
		return Item{}, problem.InvalidField(field, NotFound)
	}
	if err != nil {
		return Item{}, err
	}
	if retired {
		return Item{}, problem.InvalidField(field, RetiredNotOffered)
	}
	return it, nil
}

// choices is the items a line may be picked from: the active ones, by name, each labelled with its
// price in the organization's locale.
func (s Service) choices(ctx context.Context, db page.Querier) ([]PriceChoice, error) {
	rows, err := db.Query(ctx, `select id, name, price from price_item_list where status = 'Active' order by lower(name), id`)
	if err != nil {
		return nil, err
	}
	out := []PriceChoice{}
	for rows.Next() {
		var c PriceChoice
		var name string
		var price money.Money
		if err := rows.Scan(&c.Value, &name, &price); err != nil {
			return nil, err
		}
		c.Label = name + " (" + price.Format(s.Locale()) + ")"
		out = append(out, c)
	}
	return out, rows.Err()
}

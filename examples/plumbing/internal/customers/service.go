package customers

import (
	"context"
	"errors"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/jwcarman/roux/authn"
	"github.com/jwcarman/roux/page"
	"github.com/jwcarman/roux/problem"
)

// NotFound is what an unknown customer answers.
const NotFound = "No such customer"

// Service is the customers' operations; it implements the contract's Handlers (handlers.go).
type Service struct {
	Clock func() time.Time
}

// Address is where work is done: a property's address line, city and postal code, and a note for
// whoever goes there ("gate code 4411").
type Address struct {
	Line, City, PostalCode, Note string
}

// NewCustomer is a customer to add: their name, an email address and a phone number when they
// gave them, and whether they agreed to texts.
type NewCustomer struct {
	Name         string
	Email, Phone *string
	SendTexts    bool
}

// Add adds a customer with their first property.
func (s Service) Add(ctx context.Context, tx pgx.Tx, caller *authn.Principal, customer NewCustomer, first Address) (uuid.UUID, error) {
	var id uuid.UUID
	err := tx.QueryRow(ctx, `
		insert into customer (name, email, phone, send_texts, created_at, created_by, modified_at, modified_by)
		values ($1, $2, $3, $4, $5, $6, $5, $6) returning id`,
		customer.Name, customer.Email, customer.Phone, customer.SendTexts, s.Clock(), caller.IdentityID).Scan(&id)
	if err != nil {
		return uuid.Nil, err
	}
	_, err = s.AddPropertyTo(ctx, tx, caller, id, first)
	return id, err
}

// AddPropertyTo adds a property to a customer; an unknown customer is a 404.
func (s Service) AddPropertyTo(ctx context.Context, tx pgx.Tx, caller *authn.Principal, customer uuid.UUID, a Address) (uuid.UUID, error) {
	if err := mustExist(ctx, tx, customer); err != nil {
		return uuid.Nil, err
	}
	var id uuid.UUID
	err := tx.QueryRow(ctx, `
		insert into property (customer_id, address, city, postal_code, note, created_at, created_by)
		values ($1, $2, $3, $4, $5, $6, $7) returning id`,
		customer, a.Line, a.City, a.PostalCode, a.Note, s.Clock(), caller.IdentityID).Scan(&id)
	return id, err
}

// Edit changes a customer's name, email address, phone number and consent to texts, from the version the caller
// loaded: an unknown customer is a 404, and one changed since is a 409 (problem.StaleVersion).
func (s Service) Edit(ctx context.Context, tx pgx.Tx, caller *authn.Principal, id uuid.UUID, version int64, c NewCustomer) error {
	var current int64
	err := tx.QueryRow(ctx, `select version from customer where id = $1 for update`, id).Scan(&current)
	if errors.Is(err, pgx.ErrNoRows) {
		return problem.NotFound(NotFound)
	}
	if err != nil {
		return err
	}
	if current != version {
		return problem.StaleVersion()
	}
	_, err = tx.Exec(ctx, `
		update customer set name = $2, email = $3, phone = $4, send_texts = $5, version = version + 1, modified_at = $6,
		       modified_by = $7
		 where id = $1`, id, c.Name, c.Email, c.Phone, c.SendTexts, s.Clock(), caller.IdentityID)
	return err
}

// Get is one customer; an unknown one is a 404.
func Get(ctx context.Context, db page.Querier, id uuid.UUID) (Customer, error) {
	rows, err := db.Query(ctx, `select id, name, email, phone, send_texts, version from customer where id = $1`, id)
	if err != nil {
		return Customer{}, err
	}
	c, err := pgx.CollectExactlyOneRow(rows, pgx.RowToStructByPos[Customer])
	if errors.Is(err, pgx.ErrNoRows) {
		return Customer{}, problem.NotFound(NotFound)
	}
	return c, err
}

// Choices is a customer's properties, by address, as a picker offers them.
func Choices(ctx context.Context, db page.Querier, customer uuid.UUID) ([]PropertyChoice, error) {
	if err := mustExist(ctx, db, customer); err != nil {
		return nil, err
	}
	rows, err := db.Query(ctx, `
		select id, label from property_list where customer_id = $1 order by lower(address), id`, customer)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, pgx.RowToStructByPos[PropertyChoice])
}

func mustExist(ctx context.Context, db page.Querier, customer uuid.UUID) error {
	var found bool
	if err := db.QueryRow(ctx, `select exists (select 1 from customer where id = $1)`, customer).Scan(&found); err != nil {
		return err
	}
	if !found {
		return problem.NotFound(NotFound)
	}
	return nil
}

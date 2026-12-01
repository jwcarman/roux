package customers

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/jwcarman/roux/authn"
	"github.com/jwcarman/roux/page"
)

// The customers' endpoints (customers.contract.json): each is thin; the work is the service's.

func (Service) Customers(ctx context.Context, db page.Querier, _ *authn.Principal, req page.Request, search string) (page.Page[CustomerRow], error) {
	return list.Page(ctx, db, req, search)
}

func (Service) Properties(ctx context.Context, db page.Querier, _ *authn.Principal, req page.Request, args PropertiesArgs) (page.Page[PropertyRow], error) {
	if err := mustExist(ctx, db, args.CustomerID); err != nil {
		return page.Page[PropertyRow]{}, err
	}
	return propertyList.Page(ctx, db, req, "", page.Where("customer_id = ?", args.CustomerID))
}

func (Service) Customer(ctx context.Context, db page.Querier, _ *authn.Principal, args CustomerArgs) (Customer, error) {
	return Get(ctx, db, args.ID)
}

func (Service) PropertyChoices(ctx context.Context, db page.Querier, _ *authn.Principal, args PropertyChoicesArgs) (PropertyChoices, error) {
	choices, err := Choices(ctx, db, args.CustomerID)
	return PropertyChoices{Properties: choices}, err
}

// Validate is addCustomer's own rules, after the contract's: none (the contract's email and phone kinds check both).
func (a AddCustomer) Validate() (AddCustomer, error) { return a, nil }

func (s Service) AddCustomer(ctx context.Context, tx pgx.Tx, caller *authn.Principal, in AddCustomer) (CustomerAdded, error) {
	id, err := s.Add(ctx, tx, caller, NewCustomer{Name: in.Name, Email: in.Email, Phone: in.Phone, SendTexts: in.SendTexts != nil && *in.SendTexts},
		Address{Line: in.Address, City: in.City, PostalCode: in.PostalCode})
	return CustomerAdded{ID: id}, err
}

// Validate is editCustomer's own rules, after the contract's: none.
func (a EditCustomer) Validate() (EditCustomer, error) { return a, nil }

func (s Service) EditCustomer(ctx context.Context, tx pgx.Tx, caller *authn.Principal, in EditCustomer) (CustomerChanged, error) {
	err := s.Edit(ctx, tx, caller, in.ID, in.Version, NewCustomer{Name: in.Name, Email: in.Email, Phone: in.Phone, SendTexts: in.SendTexts})
	return CustomerChanged{ID: in.ID}, err
}

// Validate is addProperty's own rules, after the contract's: none.
func (a AddProperty) Validate() (AddProperty, error) { return a, nil }

func (s Service) AddProperty(ctx context.Context, tx pgx.Tx, caller *authn.Principal, in AddProperty) (PropertyAdded, error) {
	note := ""
	if in.Note != nil {
		note = *in.Note
	}
	id, err := s.AddPropertyTo(ctx, tx, caller, in.CustomerID,
		Address{Line: in.Address, City: in.City, PostalCode: in.PostalCode, Note: note})
	return PropertyAdded{ID: id}, err
}

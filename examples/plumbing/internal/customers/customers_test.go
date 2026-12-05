package customers_test

import (
	"context"
	"slices"
	"testing"

	"github.com/jwcarman/roux/authn/authntest"
	"github.com/jwcarman/roux/cqrs"
	"github.com/jwcarman/roux/rouxtest"

	"plumbing/internal/customers"
)

// setup is the customers' endpoints over a fresh schema, with Olive (OWNER) and Pat (USER) signed in.
func setup(t *testing.T) (*rouxtest.App, *authntest.Browser, *authntest.Browser) {
	t.Helper()
	a := rouxtest.New(t, "customers")
	a.Role("USER")
	a.Migrate(cqrs.Module{}.Migrations()...)
	a.Migrate(customers.Module{}.Migrations()...)
	cqrs.Mount(a.Kit(), customers.Endpoints(customers.Service{Clock: a.Clock.Now})...)
	a.Serve()
	return a, a.SignedIn(a.Person("Olive Owner", "OWNER")), a.SignedIn(a.Person("Pat Plumber", "USER"))
}

func customer(name, address string) map[string]any {
	return map[string]any{"name": name, "email": "  ", "phone": "614-555-0100", "address": address, "city": "Columbus", "postalCode": "43215"}
}

func add(t *testing.T, b *authntest.Browser, name, address string) string {
	t.Helper()
	return b.Post("/api/commands/addCustomer", customer(name, address)).Want(t, 200, "add "+name).JSON(t)["result"].(map[string]any)["id"].(string)
}

func names(t *testing.T, b *authntest.Browser, query string) []string {
	t.Helper()
	var pg struct{ Data []customers.CustomerRow }
	b.Get("/api/queries/customers"+query).Want(t, 200, query).Decode(t, &pg)
	out := []string{}
	for _, r := range pg.Data {
		out = append(out, r.Name)
	}
	return out
}

func TestOnlyTheOwnerSeesOrAddsCustomers(t *testing.T) {
	_, owner, user := setup(t)
	id := add(t, owner, "Dana Diaz", "12 Elm St")
	user.Get("/api/queries/customers").Want(t, 403, "list")
	user.Get("/api/queries/customer?id="+id).Want(t, 403, "one")
	user.Get("/api/queries/properties?customerId="+id).Want(t, 403, "properties")
	user.Get("/api/queries/propertyChoices?customerId="+id).Want(t, 403, "choices")
	user.Post("/api/commands/addCustomer", customer("Eve", "1 Oak")).Want(t, 403, "add")
	user.Post("/api/commands/addProperty", map[string]any{"customerId": id, "address": "2 Oak", "city": "C", "postalCode": "1"}).Want(t, 403, "add property")
}

func TestACustomerIsAddedWithTheirFirstProperty(t *testing.T) {
	_, owner, _ := setup(t)
	id := add(t, owner, "Dana Diaz", "12 Elm St")
	var pg struct{ Data []customers.CustomerRow }
	owner.Get("/api/queries/customers").Want(t, 200, "list").Decode(t, &pg)
	got := pg.Data[0]
	if got.Name != "Dana Diaz" || got.Email != nil || *got.Phone != "614-555-0100" || got.PropertyCount != 1 || *got.FirstAddress != "12 Elm St, Columbus" {
		t.Fatalf("row %+v", got)
	}
	var one customers.Customer
	owner.Get("/api/queries/customer?id="+id).Want(t, 200, "one").Decode(t, &one)
	if one.Name != "Dana Diaz" || one.ID.String() != id {
		t.Fatalf("customer %+v", one)
	}
}

func TestAPropertyIsAddedToACustomerAndOffered(t *testing.T) {
	_, owner, _ := setup(t)
	id := add(t, owner, "Dana Diaz", "12 Elm St")
	owner.Post("/api/commands/addProperty", map[string]any{"customerId": id, "address": "9 Ash Ct", "city": "Dublin", "postalCode": "43017", "note": "Gate code 4411"}).Want(t, 200, "add")
	var pg struct{ Data []customers.PropertyRow }
	owner.Get("/api/queries/properties?customerId="+id).Want(t, 200, "properties").Decode(t, &pg)
	if len(pg.Data) != 2 || pg.Data[0].Address != "12 Elm St" || pg.Data[1].Note != "Gate code 4411" || pg.Data[1].PostalCode != "43017" {
		t.Fatalf("properties %+v", pg.Data)
	}
	var choices customers.PropertyChoices
	owner.Get("/api/queries/propertyChoices?customerId="+id).Want(t, 200, "choices").Decode(t, &choices)
	if len(choices.Properties) != 2 || choices.Properties[1].Label != "9 Ash Ct, Dublin" {
		t.Fatalf("choices %+v", choices)
	}
}

func TestAnUnknownCustomerIsNotFound(t *testing.T) {
	_, owner, _ := setup(t)
	nobody := "00000000-0000-0000-0000-000000000001"
	owner.Get("/api/queries/customer?id="+nobody).Want(t, 404, "one")
	owner.Get("/api/queries/properties?customerId="+nobody).Want(t, 404, "properties")
	owner.Get("/api/queries/propertyChoices?customerId="+nobody).Want(t, 404, "choices")
	owner.Post("/api/commands/addProperty", map[string]any{"customerId": nobody, "address": "1", "city": "C", "postalCode": "1"}).Want(t, 404, "add property")
}

func TestAnEmailMustBeAnAddress(t *testing.T) {
	_, owner, _ := setup(t)
	body := customer("Dana", "1 Elm")
	body["email"] = "dana at example"
	got := owner.Post("/api/commands/addCustomer", body).Want(t, 400, "a bad email").JSON(t)
	if errs := got["errors"].([]any); errs[0].(map[string]any)["field"] != "email" {
		t.Fatalf("got %v", got)
	}
	body["email"] = "dana@example.org"
	owner.Post("/api/commands/addCustomer", body).Want(t, 200, "a good email")
}

func TestTheListSearchesAndSorts(t *testing.T) {
	_, owner, _ := setup(t)
	add(t, owner, "Zed Young", "4 Birch Rd")
	add(t, owner, "amy Adams", "12 Elm St")
	for query, want := range map[string][]string{
		"":                                {"amy Adams", "Zed Young"},
		"?sortBy=NAME&sortDirection=DESC": {"Zed Young", "amy Adams"},
		"?search=birch":                   {"Zed Young"},
		"?search=nobody":                  {},
	} {
		if got := names(t, owner, query); !slices.Equal(got, want) {
			t.Errorf("%q: %v", query, got)
		}
	}
}

func TestTheListsMatchTheDatabase(t *testing.T) {
	a, _, _ := setup(t)
	if err := customers.List.Check(context.Background(), a.Pool); err != nil {
		t.Fatal(err)
	}
	if err := customers.PropertyList.Check(context.Background(), a.Pool); err != nil {
		t.Fatal(err)
	}
}

func TestACustomerWhoTakesTextsIsKeptSo(t *testing.T) {
	_, owner, _ := setup(t)
	body := customer("Dana Diaz", "12 Elm St")
	body["sendTexts"] = true
	id := owner.Post("/api/commands/addCustomer", body).Want(t, 200, "add").JSON(t)["result"].(map[string]any)["id"].(string)
	add(t, owner, "Marcus Reed", "480 Oak Ave")

	var one customers.Customer
	owner.Get("/api/queries/customer?id="+id).Want(t, 200, "one").Decode(t, &one)
	var pg struct{ Data []customers.CustomerRow }
	owner.Get("/api/queries/customers").Want(t, 200, "list").Decode(t, &pg)
	if !one.SendTexts || !pg.Data[0].SendTexts || pg.Data[1].SendTexts {
		t.Fatalf("Dana takes texts, Marcus doesn't: %+v, %+v", one, pg.Data)
	}
}

func TestACustomerIsEditedFromTheVersionLoadedAndAStaleEditIsRefused(t *testing.T) {
	_, owner, user := setup(t)
	id := add(t, owner, "Dana Diaz", "12 Elm St")
	var before customers.Customer
	owner.Get("/api/queries/customer?id="+id).Want(t, 200, "before").Decode(t, &before)
	edit := map[string]any{"id": id, "name": "Dana Diaz-Reed", "email": "dana@example.com", "phone": "  ", "sendTexts": true, "version": before.Version}
	user.Post("/api/commands/editCustomer", edit).Want(t, 403, "a user edits")
	owner.Post("/api/commands/editCustomer", edit).Want(t, 200, "edit")
	var after customers.Customer
	owner.Get("/api/queries/customer?id="+id).Want(t, 200, "after").Decode(t, &after)
	if after.Name != "Dana Diaz-Reed" || after.Email == nil || *after.Email != "dana@example.com" || after.Phone != nil ||
		!after.SendTexts || after.Version != before.Version+1 {
		t.Fatalf("after the edit: %+v", after)
	}
	owner.Post("/api/commands/editCustomer", edit).Want(t, 409, "an edit from the version before")
	edit["id"] = "00000000-0000-0000-0000-000000000001"
	owner.Post("/api/commands/editCustomer", edit).Want(t, 404, "an unknown customer")
}

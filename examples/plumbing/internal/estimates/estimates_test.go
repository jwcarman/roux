package estimates_test

import (
	"context"
	"slices"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/jwcarman/roux/authn/authntest"
	"github.com/jwcarman/roux/cqrs"
	"github.com/jwcarman/roux/rouxtest"

	"plumbing/internal/customers"
	"plumbing/internal/estimates"
	"plumbing/internal/jobs"
	"plumbing/internal/pricebook"
)

// fx is the estimates' endpoints over a fresh schema with a customer at a property, a price book of
// a taxable and an untaxed service, and Olive (OWNER) and Pat (USER) signed in. Tax is 7.25%.
type fx struct {
	*rouxtest.App
	olive                     uuid.UUID
	owner, user               *authntest.Browser
	customer, property, other string
	marcus                    string
	taxable, untaxed, retired string
}

func setup(t *testing.T) *fx {
	t.Helper()
	a := rouxtest.New(t, "estimates")
	a.Role("USER")
	a.Migrate(cqrs.Module{}.Migrations()...)
	a.Migrate(customers.Module{}.Migrations()...)
	a.Migrate(pricebook.Module{}.Migrations()...)
	a.Migrate(estimates.Module{}.Migrations()...)
	a.Migrate(jobs.Module{}.Migrations()...)
	a.At(time.Date(2026, 12, 1, 15, 0, 0, 0, time.UTC))
	k := a.Kit()
	cqrs.Mount(k, customers.Endpoints(customers.Service{Clock: a.Clock.Now})...)
	cqrs.Mount(k, pricebook.Endpoints(pricebook.Service{Clock: a.Clock.Now, Locale: func() string { return "en-US" }})...)
	cqrs.Mount(k, estimates.Endpoints(estimates.Service{Clock: a.Clock.Now, Organization: k.Organization, TaxRate: "7.25", Mail: k.Mail, SMS: k.SMS})...)
	a.Serve()
	f := &fx{App: a, olive: a.Person("Olive Owner", "OWNER")}
	f.owner, f.user = a.SignedIn(f.olive), a.SignedIn(a.Person("Pat Plumber", "USER"))
	f.customer = f.id(t, "/api/commands/addCustomer", map[string]any{"name": "Dana Diaz", "email": "dana@example.com", "address": "12 Elm St", "city": "Columbus", "postalCode": "43215"})
	var choices customers.PropertyChoices
	f.owner.Get("/api/queries/propertyChoices?customerId="+f.customer).Want(t, 200, "choices").Decode(t, &choices)
	f.property = choices.Properties[0].Value.String()
	someoneElse := f.id(t, "/api/commands/addCustomer", map[string]any{"name": "Marcus Reed", "address": "480 Oak Ave", "city": "Worthington", "postalCode": "43085"})
	f.owner.Get("/api/queries/propertyChoices?customerId="+someoneElse).Want(t, 200, "choices").Decode(t, &choices)
	f.other, f.marcus = choices.Properties[0].Value.String(), someoneElse
	f.taxable = f.id(t, "/api/commands/addPriceItem", item("Toilet rebuild", 16500, true))
	f.untaxed = f.id(t, "/api/commands/addPriceItem", item("Service call", 8900, false))
	f.retired = f.id(t, "/api/commands/addPriceItem", item("Water heater flush", 15000, false))
	f.owner.Post("/api/commands/retirePriceItem", map[string]any{"id": f.retired}).Want(t, 200, "retire")
	return f
}

func item(name string, cents int64, taxable bool) map[string]any {
	return map[string]any{"name": name, "price": usd(cents), "taxable": taxable}
}

func usd(cents int64) map[string]any { return map[string]any{"minorUnits": cents, "currency": "USD"} }

// id posts a command as the owner and answers its result's id.
func (f *fx) id(t *testing.T, path string, body map[string]any) string {
	t.Helper()
	return f.owner.Post(path, body).Want(t, 200, path).JSON(t)["result"].(map[string]any)["id"].(string)
}

func (f *fx) draft(t *testing.T) string {
	t.Helper()
	return f.id(t, "/api/commands/createEstimate", map[string]any{"customerId": f.customer, "propertyId": f.property})
}

func (f *fx) line(t *testing.T, estimate, priceItem string, quantity int) {
	t.Helper()
	f.owner.Post("/api/commands/addPriceBookLine", map[string]any{"estimateId": estimate, "priceItemId": priceItem, "quantity": quantity}).
		Want(t, 200, "add a line")
}

func (f *fx) get(t *testing.T, b *authntest.Browser, id string) estimates.Estimate {
	t.Helper()
	var e estimates.Estimate
	b.Get("/api/queries/estimate?id="+id).Want(t, 200, "estimate").Decode(t, &e)
	return e
}

func (f *fx) lines(t *testing.T, id string) []estimates.EstimateLineRow {
	t.Helper()
	var pg struct{ Data []estimates.EstimateLineRow }
	f.owner.Get("/api/queries/estimateLines?estimateId="+id).Want(t, 200, "lines").Decode(t, &pg)
	return pg.Data
}

func TestOnlyTheOwnerSeesOrChangesEstimates(t *testing.T) {
	f := setup(t)
	id := f.draft(t)
	f.user.Get("/api/queries/estimates").Want(t, 403, "list")
	f.user.Get("/api/queries/estimate?id="+id).Want(t, 403, "one")
	f.user.Get("/api/queries/estimateLines?estimateId="+id).Want(t, 403, "lines")
	for path, body := range map[string]map[string]any{
		"createEstimate":   {"customerId": f.customer, "propertyId": f.property},
		"addPriceBookLine": {"estimateId": id, "priceItemId": f.taxable, "quantity": 1},
		"addCustomLine":    {"estimateId": id, "name": "Parts", "unitPrice": usd(100), "quantity": 1},
		"removeLine":       {"id": id},
		"sendEstimate":     {"id": id},
		"acceptEstimate":   {"id": id},
		"declineEstimate":  {"id": id},
	} {
		f.user.Post("/api/commands/"+path, body).Want(t, 403, path)
	}
}

func TestADraftIsMadeForACustomerAtTheirProperty(t *testing.T) {
	f := setup(t)
	e := f.get(t, f.owner, f.draft(t))
	if e.Number != 1001 || e.Title != "Estimate 1001" || e.CustomerName != "Dana Diaz" || e.PropertyLabel != "12 Elm St, Columbus" ||
		e.Status != estimates.EstimateStatusDraft || e.TaxRate != 7.25 || e.Total.MinorUnits != 0 || e.Total.Currency != "USD" ||
		!e.CanEdit || e.CanSend || e.CanDecide || e.ExpiresOn != nil {
		t.Fatalf("estimate %+v", e)
	}
	if next := f.get(t, f.owner, f.draft(t)); next.Number != 1002 {
		t.Fatalf("next number %d", next.Number)
	}
}

func TestAnEstimateIsForOneOfTheCustomersProperties(t *testing.T) {
	f := setup(t)
	got := f.owner.Post("/api/commands/createEstimate", map[string]any{"customerId": f.customer, "propertyId": f.other}).
		Want(t, 400, "another's property").JSON(t)
	if errs := got["errors"].([]any); errs[0].(map[string]any)["message"] != estimates.NotTheirs {
		t.Fatalf("got %v", got)
	}
	f.owner.Post("/api/commands/createEstimate", map[string]any{"customerId": uuid.NewString(), "propertyId": f.property}).
		Want(t, 404, "an unknown customer")
}

func TestLinesAddUpWithTaxOnTheTaxableOnes(t *testing.T) {
	f := setup(t)
	id := f.draft(t)
	f.line(t, id, f.taxable, 2) // 2 x 165.00 = 330.00, taxed
	f.line(t, id, f.untaxed, 1) // 89.00, not taxed
	f.owner.Post("/api/commands/addCustomLine", map[string]any{"estimateId": id, "name": "Wax ring", "description": "Parts",
		"unitPrice": usd(1299), "quantity": 1, "taxable": true}).Want(t, 200, "a typed line") // 12.99, taxed
	e := f.get(t, f.owner, id)
	// Subtotal 431.99; tax 7.25% of 342.99 = 24.866775, rounded once on the sum: 24.87.
	if e.Subtotal.MinorUnits != 43199 || e.Tax.MinorUnits != 2487 || e.Total.MinorUnits != 45686 || e.LineCount != 3 || !e.CanSend {
		t.Fatalf("estimate %+v", e)
	}
	ls := f.lines(t, id)
	var names []string
	for _, l := range ls {
		names = append(names, l.Name)
	}
	if !slices.Equal(names, []string{"Toilet rebuild", "Service call", "Wax ring"}) {
		t.Fatalf("lines %v", names)
	}
	if ls[0].Quantity != 2 || ls[0].UnitPrice.MinorUnits != 16500 || ls[0].Amount.MinorUnits != 33000 || !ls[0].Taxable || !ls[0].CanRemove || ls[2].Description != "Parts" {
		t.Fatalf("lines %+v", ls)
	}
}

func TestALineCopiesThePriceBookAsItWas(t *testing.T) {
	f := setup(t)
	id := f.draft(t)
	f.line(t, id, f.untaxed, 1)
	f.owner.Post("/api/commands/retirePriceItem", map[string]any{"id": f.untaxed}).Want(t, 200, "retire")
	if ls := f.lines(t, id); len(ls) != 1 || ls[0].Name != "Service call" || ls[0].UnitPrice.MinorUnits != 8900 {
		t.Fatalf("lines %+v", ls)
	}
}

func TestARetiredOrUnknownItemIsNotOffered(t *testing.T) {
	f := setup(t)
	id := f.draft(t)
	for _, c := range []struct{ why, item, message string }{
		{"retired", f.retired, pricebook.RetiredNotOffered},
		{"unknown", uuid.NewString(), pricebook.NotFound},
	} {
		got := f.owner.Post("/api/commands/addPriceBookLine", map[string]any{"estimateId": id, "priceItemId": c.item, "quantity": 1}).
			Want(t, 400, c.why).JSON(t)
		if err := got["errors"].([]any)[0].(map[string]any); err["field"] != "priceItemId" || err["message"] != c.message {
			t.Errorf("%s: %v", c.why, got)
		}
	}
	f.owner.Post("/api/commands/addPriceBookLine", map[string]any{"estimateId": id, "priceItemId": f.taxable, "quantity": 0}).
		Want(t, 400, "a quantity of 0")
}

func TestALineIsRemovedFromADraft(t *testing.T) {
	f := setup(t)
	id := f.draft(t)
	f.line(t, id, f.taxable, 1)
	f.line(t, id, f.untaxed, 1)
	got := f.owner.Post("/api/commands/removeLine", map[string]any{"id": f.lines(t, id)[0].ID}).Want(t, 200, "remove").JSON(t)
	if got["result"].(map[string]any)["id"] != id {
		t.Fatalf("answer %v", got)
	}
	if ls := f.lines(t, id); len(ls) != 1 || ls[0].Name != "Service call" {
		t.Fatalf("lines %+v", ls)
	}
	f.owner.Post("/api/commands/removeLine", map[string]any{"id": uuid.NewString()}).Want(t, 404, "an unknown line")
}

func TestASentEstimateIsFixedAndExpiresAfterThirtyDays(t *testing.T) {
	f := setup(t)
	id := f.draft(t)
	f.owner.Post("/api/commands/sendEstimate", map[string]any{"id": id}).Want(t, 409, "no lines")
	f.line(t, id, f.taxable, 1)
	f.owner.Post("/api/commands/sendEstimate", map[string]any{"id": id}).Want(t, 200, "send")
	f.owner.Post("/api/commands/sendEstimate", map[string]any{"id": id}).Want(t, 409, "send again")
	e := f.get(t, f.owner, id)
	if e.Status != estimates.EstimateStatusSent || *e.ExpiresOn != "2026-12-31" || e.CanEdit || e.CanSend || !e.CanDecide {
		t.Fatalf("sent %+v", e)
	}
	if ls := f.lines(t, id); ls[0].CanRemove {
		t.Fatalf("a sent line may be removed: %+v", ls)
	}
	f.owner.Post("/api/commands/addPriceBookLine", map[string]any{"estimateId": id, "priceItemId": f.untaxed, "quantity": 1}).Want(t, 409, "add to sent")
	f.owner.Post("/api/commands/addCustomLine", map[string]any{"estimateId": id, "name": "X", "unitPrice": usd(1), "quantity": 1}).Want(t, 409, "type into sent")
	f.owner.Post("/api/commands/removeLine", map[string]any{"id": f.lines(t, id)[0].ID}).Want(t, 409, "remove from sent")

	f.At(time.Date(2026, 12, 31, 23, 0, 0, 0, time.UTC)) // the last day it stands
	f.owner = f.SignedIn(f.olive)
	if e := f.get(t, f.owner, id); e.Status != estimates.EstimateStatusSent || !e.CanDecide {
		t.Fatalf("on its last day %+v", e)
	}
	f.At(time.Date(2027, 1, 1, 0, 0, 0, 0, time.UTC))
	f.owner = f.SignedIn(f.olive)
	if e := f.get(t, f.owner, id); e.Status != estimates.EstimateStatusExpired || e.CanDecide {
		t.Fatalf("after it %+v", e)
	}
	got := f.owner.Post("/api/commands/acceptEstimate", map[string]any{"id": id}).Want(t, 409, "accept expired").JSON(t)
	if got["detail"] != estimates.ExpiredOnPrefix+"2026-12-31" {
		t.Fatalf("got %v", got)
	}
}

func TestASentEstimateIsAcceptedOrDeclinedOnce(t *testing.T) {
	f := setup(t)
	yes, no := f.draft(t), f.draft(t)
	for _, id := range []string{yes, no} {
		f.line(t, id, f.untaxed, 1)
	}
	f.owner.Post("/api/commands/acceptEstimate", map[string]any{"id": yes}).Want(t, 409, "accept a draft")
	for _, id := range []string{yes, no} {
		f.owner.Post("/api/commands/sendEstimate", map[string]any{"id": id}).Want(t, 200, "send")
	}
	f.owner.Post("/api/commands/acceptEstimate", map[string]any{"id": yes}).Want(t, 200, "accept")
	f.owner.Post("/api/commands/declineEstimate", map[string]any{"id": no, "reason": "Went with another plumber"}).Want(t, 200, "decline")
	f.owner.Post("/api/commands/declineEstimate", map[string]any{"id": yes}).Want(t, 409, "decline an accepted one")
	if e := f.get(t, f.owner, yes); e.Status != estimates.EstimateStatusAccepted || e.CanDecide || e.DeclineReason != nil {
		t.Fatalf("accepted %+v", e)
	}
	if e := f.get(t, f.owner, no); e.Status != estimates.EstimateStatusDeclined || *e.DeclineReason != "Went with another plumber" {
		t.Fatalf("declined %+v", e)
	}
	f.owner.Post("/api/commands/acceptEstimate", map[string]any{"id": uuid.NewString()}).Want(t, 404, "unknown")
	f.owner.Get("/api/queries/estimate?id="+uuid.NewString()).Want(t, 404, "unknown")
	f.owner.Get("/api/queries/estimateLines?estimateId="+uuid.NewString()).Want(t, 404, "unknown lines")
}

func TestTheListFiltersSearchesAndSorts(t *testing.T) {
	f := setup(t)
	small, big := f.draft(t), f.draft(t)
	f.line(t, small, f.untaxed, 1)
	f.line(t, big, f.taxable, 3)
	f.owner.Post("/api/commands/sendEstimate", map[string]any{"id": big}).Want(t, 200, "send")
	f.draft(t) // 1003, empty
	numbers := func(query string) []int64 {
		var pg struct{ Data []estimates.EstimateRow }
		f.owner.Get("/api/queries/estimates"+query).Want(t, 200, query).Decode(t, &pg)
		out := []int64{}
		for _, r := range pg.Data {
			out = append(out, r.Number)
		}
		return out
	}
	for query, want := range map[string][]int64{
		"":                                  {1001, 1002, 1003},
		"?sortBy=NUMBER&sortDirection=DESC": {1003, 1002, 1001},
		"?status=sent":                      {1002},
		"?status=draft":                     {1001, 1003},
		"?sortBy=TOTAL&sortDirection=DESC":  {1002, 1001, 1003},
		"?customerId=" + f.customer:         {1001, 1002, 1003},
		"?search=elm":                       {1001, 1002, 1003},
		"?search=oak":                       {},
	} {
		if got := numbers(query); !slices.Equal(got, want) {
			t.Errorf("%q: %v", query, got)
		}
	}
}

func TestTheListsMatchTheDatabase(t *testing.T) {
	f := setup(t)
	if err := estimates.List.Check(context.Background(), f.Pool); err != nil {
		t.Fatal(err)
	}
	if err := estimates.Lines.Check(context.Background(), f.Pool); err != nil {
		t.Fatal(err)
	}
}

func TestTheTaxRateIsAPercentage(t *testing.T) {
	for _, ok := range []string{"0", "7.25", "99.9"} {
		if _, err := estimates.TaxRate(ok); err != nil {
			t.Errorf("%q: %v", ok, err)
		}
	}
	for _, bad := range []string{"", "seven", "-1", "100"} {
		if _, err := estimates.TaxRate(bad); err == nil {
			t.Errorf("%q was taken", bad)
		}
	}
}

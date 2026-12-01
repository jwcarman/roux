package pricebook_test

import (
	"context"
	"slices"
	"testing"

	"github.com/jwcarman/roux/authn/authntest"
	"github.com/jwcarman/roux/cqrs"
	"github.com/jwcarman/roux/rouxtest"

	"plumbing/internal/pricebook"
)

func setup(t *testing.T) (*rouxtest.App, *authntest.Browser, *authntest.Browser) {
	t.Helper()
	a := rouxtest.New(t, "pricebook")
	a.Role("USER")
	a.Migrate(cqrs.Module{}.Migrations()...)
	a.Migrate(pricebook.Module{}.Migrations()...)
	svc := pricebook.Service{Clock: a.Clock.Now, Locale: func() string { return "en-US" }}
	cqrs.Mount(a.Kit(), pricebook.Endpoints(svc)...)
	a.Serve()
	return a, a.SignedIn(a.Person("Olive Owner", "OWNER")), a.SignedIn(a.Person("Pat Plumber", "USER"))
}

func item(name string, cents int64, taxable bool) map[string]any {
	return map[string]any{"name": name, "description": "", "price": map[string]any{"minorUnits": cents, "currency": "USD"}, "taxable": taxable}
}

func add(t *testing.T, b *authntest.Browser, name string, cents int64) string {
	t.Helper()
	return b.Post("/api/commands/addPriceItem", item(name, cents, true)).Want(t, 200, "add "+name).JSON(t)["result"].(map[string]any)["id"].(string)
}

func rows(t *testing.T, b *authntest.Browser, query string) []pricebook.PriceItemRow {
	t.Helper()
	var pg struct{ Data []pricebook.PriceItemRow }
	b.Get("/api/queries/priceItems"+query).Want(t, 200, query).Decode(t, &pg)
	return pg.Data
}

func names(rs []pricebook.PriceItemRow) []string {
	out := []string{}
	for _, r := range rs {
		out = append(out, r.Name)
	}
	return out
}

func TestOnlyTheOwnerSeesOrChangesThePriceBook(t *testing.T) {
	_, owner, user := setup(t)
	id := add(t, owner, "Drain cleaning", 18900)
	user.Get("/api/queries/priceItems").Want(t, 403, "list")
	user.Get("/api/queries/priceChoices").Want(t, 403, "choices")
	user.Post("/api/commands/addPriceItem", item("Snake", 100, false)).Want(t, 403, "add")
	user.Post("/api/commands/retirePriceItem", map[string]any{"id": id}).Want(t, 403, "retire")
	user.Post("/api/commands/restorePriceItem", map[string]any{"id": id}).Want(t, 403, "restore")
}

func TestAnItemIsAddedAndOfferedWithItsPrice(t *testing.T) {
	_, owner, _ := setup(t)
	add(t, owner, "Drain cleaning", 18900)
	got := rows(t, owner, "")[0]
	if got.Name != "Drain cleaning" || got.Price.MinorUnits != 18900 || !got.Taxable || got.Status != pricebook.PriceItemRowStatusActive || !got.CanRetire || got.CanRestore {
		t.Fatalf("row %+v", got)
	}
	var choices pricebook.PriceChoices
	owner.Get("/api/queries/priceChoices").Want(t, 200, "choices").Decode(t, &choices)
	if len(choices.Items) != 1 || choices.Items[0].Label != "Drain cleaning ($189.00)" {
		t.Fatalf("choices %+v", choices)
	}
}

func TestARetiredItemIsListedButNotOfferedAndCanBeRestored(t *testing.T) {
	_, owner, _ := setup(t)
	id := add(t, owner, "Drain cleaning", 18900)
	add(t, owner, "Faucet install", 22500)
	owner.Post("/api/commands/retirePriceItem", map[string]any{"id": id}).Want(t, 200, "retire")
	owner.Post("/api/commands/retirePriceItem", map[string]any{"id": id}).Want(t, 409, "retire again")
	if got := names(rows(t, owner, "?status=retired")); !slices.Equal(got, []string{"Drain cleaning"}) {
		t.Fatalf("retired %v", got)
	}
	if got := names(rows(t, owner, "?status=active")); !slices.Equal(got, []string{"Faucet install"}) {
		t.Fatalf("active %v", got)
	}
	r := rows(t, owner, "?status=retired")[0]
	if r.CanRetire || !r.CanRestore || r.Status != pricebook.PriceItemRowStatusRetired {
		t.Fatalf("retired row %+v", r)
	}
	var choices pricebook.PriceChoices
	owner.Get("/api/queries/priceChoices").Want(t, 200, "choices").Decode(t, &choices)
	if len(choices.Items) != 1 {
		t.Fatalf("choices %+v", choices)
	}
	owner.Post("/api/commands/restorePriceItem", map[string]any{"id": id}).Want(t, 200, "restore")
	owner.Post("/api/commands/restorePriceItem", map[string]any{"id": id}).Want(t, 409, "restore again")
	owner.Post("/api/commands/retirePriceItem", map[string]any{"id": "00000000-0000-0000-0000-000000000001"}).Want(t, 404, "unknown")
}

func TestAnItemNeedsAUniqueNameAndAPriceNotBelowZero(t *testing.T) {
	_, owner, _ := setup(t)
	add(t, owner, "Drain cleaning", 18900)
	for _, c := range []struct {
		why, field string
		body       map[string]any
	}{
		{"a name taken ignoring case", "name", item("DRAIN CLEANING", 100, true)},
		{"a negative price", "price", item("Snake", -1, true)},
		{"another currency", "price", map[string]any{"name": "Snake", "price": map[string]any{"minorUnits": 1, "currency": "EUR"}}},
	} {
		got := owner.Post("/api/commands/addPriceItem", c.body).Want(t, 400, c.why).JSON(t)
		if errs, _ := got["errors"].([]any); len(errs) != 1 || errs[0].(map[string]any)["field"] != c.field {
			t.Errorf("%s: %v", c.why, got)
		}
	}
}

func TestTheListSearchesAndSortsByPrice(t *testing.T) {
	_, owner, _ := setup(t)
	add(t, owner, "Water heater flush", 15000)
	add(t, owner, "Drain cleaning", 18900)
	add(t, owner, "Faucet install", 9900)
	for query, want := range map[string][]string{
		"":                                 {"Drain cleaning", "Faucet install", "Water heater flush"},
		"?sortBy=PRICE&sortDirection=ASC":  {"Faucet install", "Water heater flush", "Drain cleaning"},
		"?sortBy=PRICE&sortDirection=DESC": {"Drain cleaning", "Water heater flush", "Faucet install"},
		"?search=heater":                   {"Water heater flush"},
	} {
		if got := names(rows(t, owner, query)); !slices.Equal(got, want) {
			t.Errorf("%q: %v", query, got)
		}
	}
}

func TestTheListMatchesTheDatabase(t *testing.T) {
	a, _, _ := setup(t)
	if err := pricebook.List.Check(context.Background(), a.Pool); err != nil {
		t.Fatal(err)
	}
}

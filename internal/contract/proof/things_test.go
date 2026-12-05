package proof_test

import (
	"context"
	"encoding/json"
	"fmt"
	"maps"
	"os"
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/jwcarman/roux/activity"
	"github.com/jwcarman/roux/app"
	"github.com/jwcarman/roux/authn/authntest"
	"github.com/jwcarman/roux/cqrs"
	"github.com/jwcarman/roux/internal/contract"
	"github.com/jwcarman/roux/internal/contract/proof"
	"github.com/jwcarman/roux/links"
	"github.com/jwcarman/roux/money"
	"github.com/jwcarman/roux/organization"
	"github.com/jwcarman/roux/page"
	"github.com/jwcarman/roux/problem"
	"github.com/jwcarman/roux/rouxtest"
)

func setup(t *testing.T) (*rouxtest.App, *authntest.Browser) {
	t.Helper()
	a, _ := setupLinks(t)
	return a, a.SignedIn(a.Person("Wren Writer", "WRITER"))
}

// setupLinks serves the proof and hands back its service, for tests of what nobody signs in for.
func setupLinks(t *testing.T) (*rouxtest.App, *proof.Service) {
	t.Helper()
	a := rouxtest.New(t, "contract_proof", cqrs.Module{}.Migrations()...)
	a.Role("WRITER", proof.ThingsRead, proof.ThingsWrite)
	svc := &proof.Service{Clock: a.Clock.Now}
	cqrs.Mount(kitIn(t, a, "USD"), proof.Endpoints(svc)...)
	a.Serve()
	return a, svc
}

func TestLinkEndpointsServeWhoeverHoldsTheLink(t *testing.T) {
	a, svc := setupLinks(t)
	thing := uuid.New()
	token, err := links.Issue(context.Background(), a.Pool, a.Clock.Now(), "thing", thing)
	if err != nil {
		t.Fatal(err)
	}
	stranger := a.Browser()
	stranger.Get("/api/queries/sharedThing?token="+token).Want(t, 200, thing.String())
	stranger.Get("/api/queries/sharedThings?token="+token).Want(t, 200, `"name":"Shared"`)
	stranger.Get("/api/queries/sharedPart?token="+token+"&part=lid").Want(t, 200, thing.String())
	stranger.Get("/api/queries/sharedPart?token="+token).Want(t, 400, "part")
	stranger.Post("/api/commands/likeThing", map[string]any{"token": token, "note": " Lovely "}).Want(t, 200, thing.String())
	stranger.Post("/api/commands/likeThing", map[string]any{"token": token, "note": strings.Repeat("x", 21)}).Want(t, 400, "note")
	if got := svc.Likes(); !slices.Equal(got, []string{"Lovely"}) {
		t.Fatalf("likes = %q", got)
	}
}

// kitIn is a's kit for an organization that deals in currency ("" for none).
func kitIn(t *testing.T, a *rouxtest.App, currency money.Currency) *app.Kit {
	t.Helper()
	calendar, err := organization.NewCalendar("UTC", "en-US", a.Clock.Now)
	if err != nil {
		t.Fatal(err)
	}
	if currency != "" {
		calendar = calendar.WithCurrency(currency)
	}
	kit := a.Kit()
	kit.Organization = calendar.Context
	return kit
}

// violations is each field's message in a refusal.
func violations(t *testing.T, got map[string]any) map[string]string {
	t.Helper()
	out := map[string]string{}
	errs, _ := got["errors"].([]any)
	for _, e := range errs {
		v := e.(map[string]any)
		out[v["field"].(string)] = v["message"].(string)
	}
	return out
}

func kettle(owner uuid.UUID) map[string]any {
	return map[string]any{"name": " Kettle ", "size": "small", "madeOn": "2026-11-24", "tags": []string{"steel"}, "ownerIds": []string{owner.String()}}
}

func TestTheGeneratedFileIsCurrent(t *testing.T) {
	set, err := contract.Load(".")
	if err != nil {
		t.Fatal(err)
	}
	want, err := contract.GoFile(set.Features[0])
	if err != nil {
		t.Fatal(err)
	}
	got, err := os.ReadFile("contract.gen.go")
	if err != nil || string(got) != string(want) {
		if os.Getenv("UPDATE") != "" {
			if err := os.WriteFile("contract.gen.go", want, 0o600); err != nil {
				t.Fatal(err)
			}
			return
		}
		t.Fatalf("contract.gen.go is stale: run UPDATE=1 go test ./internal/contract/proof")
	}
}

func TestACommandAddsAThingAndRecordsItsActivity(t *testing.T) {
	a, wren := setup(t)
	owner := uuid.New()
	got := wren.Post("/api/commands/addThing", kettle(owner)).Want(t, 200, "add").JSON(t)
	if events := got["events"].([]any); !slices.Equal(events, []any{"thingsChanged", "activityRecorded"}) {
		t.Errorf("events = %v", events)
	}
	id := uuid.MustParse(got["result"].(map[string]any)["id"].(string))
	req, err := page.Config{}.Resolve(nil, nil, "", "")
	if err != nil {
		t.Fatal(err)
	}
	for _, anchor := range []uuid.UUID{id, owner} {
		h, err := activity.History(context.Background(), a.Pool, nil, anchor, req)
		if err != nil {
			t.Fatal(err)
		}
		if len(h.Data) != 1 || h.Data[0].Description != "Added Kettle" || h.Data[0].Type != "thing.added" {
			t.Errorf("history of %s = %+v", anchor, h.Data)
		}
	}
	var row proof.ThingRow
	wren.Get("/api/queries/thing?id="+id.String()).Want(t, 200, "the thing").Decode(t, &row)
	if row.Name != "Kettle" || row.Size != proof.ThingRowSizeSmall || row.MadeOn != "2026-11-24" || row.At != nil {
		t.Errorf("row = %+v", row)
	}
}

func TestACommandReportsEveryShapeProblemAtOnce(t *testing.T) {
	_, wren := setup(t)
	got := wren.Post("/api/commands/addThing", map[string]any{"size": "huge", "madeOn": "Tuesday", "at": "25:00", "ownerIds": []string{"x"}}).
		Want(t, 400, "bad shape").JSON(t)
	want := map[string]string{
		"name": problem.MustNotBeBlank, "size": "Must be one of small, large", "madeOn": problem.BadFormat,
		"at": problem.BadFormat, "ownerIds": problem.InvalidValue,
	}
	if v := violations(t, got); !maps.Equal(v, want) {
		t.Errorf("violations = %v, want %v", v, want)
	}
}

func TestACommandsOwnRulesRunOnTheCleanInput(t *testing.T) {
	_, wren := setup(t)
	body := kettle(uuid.New())
	body["name"] = "   "
	got := wren.Post("/api/commands/addThing", body).Want(t, 400, "blank name").JSON(t)
	if v := violations(t, got); v["name"] != problem.MustNotBeBlank || len(v) != 1 {
		t.Errorf("violations = %v", v)
	}
}

func TestAQueryParsesItsArgs(t *testing.T) {
	_, wren := setup(t)
	wren.Post("/api/commands/addThing", kettle(uuid.New())).Want(t, 200, "add")
	for query, field := range map[string]string{"size=huge": "size", "from=nope": "from", "owner=x": "owner"} {
		got := wren.Get("/api/queries/things?"+query).Want(t, 400, query).JSON(t)
		if v := violations(t, got); v[field] == "" {
			t.Errorf("%s: violations = %v, want one on %s", query, v, field)
		}
	}
	// An email or a phone arg is refused in the browser's words, as the input field is.
	for query, want := range map[string][2]string{"maker=ann@": {"maker", problem.ValidEmail}, "line=call+me": {"line", problem.ValidPhone}} {
		got := wren.Get("/api/queries/things?"+query).Want(t, 400, query).JSON(t)
		if v := violations(t, got); v[want[0]] != want[1] || len(v) != 1 {
			t.Errorf("%s: violations = %v, want %s: %q", query, v, want[0], want[1])
		}
	}
	var pg struct {
		Data []proof.ThingRow `json:"data"`
	}
	wren.Get("/api/queries/things?maker=ann@example.com&line=614-555-0142").Want(t, 200, "an email and a phone arg")
	wren.Get("/api/queries/things?size=small&from=2026-11-01&search=kett").Want(t, 200, "filtered").Decode(t, &pg)
	if len(pg.Data) != 1 {
		t.Errorf("rows = %+v", pg.Data)
	}
	wren.Get("/api/queries/things?size=large").Want(t, 200, "none").Decode(t, &pg)
	if len(pg.Data) != 0 {
		t.Errorf("large rows = %+v", pg.Data)
	}
}

func TestALookupRefusesAMissingRequiredArg(t *testing.T) {
	_, wren := setup(t)
	got := wren.Get("/api/queries/thing").Want(t, 400, "no id").JSON(t)
	if v := violations(t, got); v["id"] != problem.MustNotBeEmpty {
		t.Errorf("violations = %v", v)
	}
	wren.Get("/api/queries/thingCount").Want(t, 200, "a lookup with no args")
}

func TestAListInAResultIsNeverNull(t *testing.T) {
	out, err := json.Marshal(proof.ThingRow{})
	if err != nil {
		t.Fatal(err)
	}
	var got map[string]any
	if err := json.Unmarshal(out, &got); err != nil {
		t.Fatal(err)
	}
	if tags, ok := got["tags"].([]any); !ok || len(tags) != 0 {
		t.Errorf("tags = %v in %s, want []", got["tags"], out)
	}
}

func TestATypeIsAPaginatorsRowItsColumnsSnakeCase(t *testing.T) {
	page.New(page.ListConfig[proof.ThingsSort, proof.ThingRow]{
		From:        "thing_list",
		Sorts:       map[proof.ThingsSort][]page.Term{proof.ThingsSortName: {page.By("name")}},
		DefaultSort: proof.ThingsSortName,
	})
	field, _ := reflect.TypeFor[proof.ThingRow]().FieldByName("AddedAt")
	if got := field.Tag.Get("db"); got != "added_at" {
		t.Errorf("AddedAt's column = %q, want added_at", got)
	}
}

func TestAQueryWithNoSortsIsInAFixedOrderAndMayAnswerActivity(t *testing.T) {
	_, wren := setup(t)
	got := wren.Post("/api/commands/addThing", kettle(uuid.New())).Want(t, 200, "add").JSON(t)
	id := got["result"].(map[string]any)["id"].(string)
	var pg struct {
		Data []activity.Entry `json:"data"`
	}
	wren.Get("/api/queries/thingHistory?id="+id).Want(t, 200, "history").Decode(t, &pg)
	if len(pg.Data) != 1 || pg.Data[0].Description != "Added Kettle" {
		t.Errorf("history = %+v", pg.Data)
	}
	wren.Get("/api/queries/thingHistory?id="+id+"&sortBy=NAME").Want(t, 400, "a sort it does not take")
}

func TestAQueryAskedWithoutADirectionTakesTheContractsDefaultSortDirection(t *testing.T) {
	svc, wren := setupWith(t)
	wren.Get("/api/queries/things").Want(t, 200, "things")
	if got := svc.Asked().Direction; got != page.Desc {
		t.Errorf("no sortDirection: %q, want DESC", got)
	}
	wren.Get("/api/queries/things?sortDirection=ASC").Want(t, 200, "things, ascending")
	if got := svc.Asked().Direction; got != page.Asc {
		t.Errorf("sortDirection=ASC: %q, want ASC", got)
	}
}

func TestAQuerysPageSizesAreTheContracts(t *testing.T) {
	_, wren := setup(t)
	var pg struct {
		Pagination page.Pagination `json:"pagination"`
	}
	for query, want := range map[string]int{"": 2, "?pageSize=50": 3} {
		wren.Get("/api/queries/things"+query).Want(t, 200, "things"+query).Decode(t, &pg)
		if pg.Pagination.PageSize != want {
			t.Errorf("%q: page size %d, want %d", query, pg.Pagination.PageSize, want)
		}
	}
}

func setupWith(t *testing.T) (*proof.Service, *authntest.Browser) {
	t.Helper()
	return setupIn(t, "USD")
}

// setupIn is setupWith for an organization that deals in currency ("" for none).
func setupIn(t *testing.T, currency money.Currency) (*proof.Service, *authntest.Browser) {
	t.Helper()
	a := rouxtest.New(t, "contract_proof", cqrs.Module{}.Migrations()...)
	a.Role("WRITER", proof.ThingsRead, proof.ThingsWrite)
	svc := &proof.Service{Clock: a.Clock.Now}
	cqrs.Mount(kitIn(t, a, currency), proof.Endpoints(svc)...)
	a.Serve()
	return svc, a.SignedIn(a.Person("Wren Writer", "WRITER"))
}

func usd(minorUnits any) map[string]any {
	return map[string]any{"minorUnits": minorUnits, "currency": "USD"}
}

func TestAMoneyInputIsAnAmountInTheOrganizationsCurrencyAndAResultCarriesIt(t *testing.T) {
	svc, wren := setupIn(t, "USD")
	wren.Post("/api/commands/priceThing", map[string]any{"name": "Kettle", "price": usd(4500), "tip": nil}).Want(t, 200, "priced")
	wren.Post("/api/commands/priceThing", map[string]any{"name": "Mug", "price": usd(0), "tip": usd(50)}).Want(t, 200, "free, with a tip")
	prices := svc.Prices()
	if len(prices) != 2 || prices[0].Price != (money.Money{MinorUnits: 4500, Currency: "USD"}) || prices[0].Tip != nil ||
		*prices[1].Tip != (money.Money{MinorUnits: 50, Currency: "USD"}) {
		t.Errorf("prices = %+v", prices)
	}
	var pg page.Page[map[string]any]
	if err := json.Unmarshal(wren.Get("/api/queries/things?search=Kettle").Want(t, 200, "things").Body, &pg); err != nil {
		t.Fatal(err)
	}
	if cost := pg.Data[0]["cost"]; !reflect.DeepEqual(cost, map[string]any{"minorUnits": 4500.0, "currency": "USD"}) {
		t.Errorf("cost = %v", cost)
	}
}

func TestAMoneyInputIsRefusedUnderItsFieldInTheBrowsersWords(t *testing.T) {
	_, wren := setupIn(t, "USD")
	for name, c := range map[string]struct {
		body map[string]any
		want map[string]string
	}{
		"missing":       {map[string]any{"name": "A"}, map[string]string{"price": problem.MustNotBeEmpty}},
		"null":          {map[string]any{"name": "A", "price": nil}, map[string]string{"price": problem.MustNotBeEmpty}},
		"text":          {map[string]any{"name": "A", "price": "45.00"}, map[string]string{"price": money.MustBeAnAmount}},
		"a fraction":    {map[string]any{"name": "A", "price": usd(1.5)}, map[string]string{"price": money.MustBeAnAmount}},
		"no currency":   {map[string]any{"name": "A", "price": map[string]any{"minorUnits": 1}}, map[string]string{"price": money.MustBeAnAmount}},
		"negative":      {map[string]any{"name": "A", "price": usd(-1)}, map[string]string{"price": money.MustNotBeNegative}},
		"another":       {map[string]any{"name": "A", "price": map[string]any{"minorUnits": 1, "currency": "EUR"}}, map[string]string{"price": money.MustBeIn("USD")}},
		"every at once": {map[string]any{"name": " ", "price": usd(-1), "tip": map[string]any{"minorUnits": 1, "currency": "EUR"}}, map[string]string{"name": problem.MustNotBeBlank, "price": money.MustNotBeNegative, "tip": money.MustBeIn("USD")}},
	} {
		got := wren.Post("/api/commands/priceThing", c.body).Want(t, 400, name).JSON(t)
		if v := violations(t, got); !maps.Equal(v, c.want) {
			t.Errorf("%s: violations = %v, want %v", name, v, c.want)
		}
	}
}

func TestAnAppWhoseContractTakesMoneyWithoutACurrencyDoesNotStart(t *testing.T) {
	defer func() {
		if r := recover(); r == nil || !strings.Contains(fmt.Sprint(r), `cqrs: priceThing takes an amount of money ("price", "tip"), and the organization deals in no currency; set ORG_CURRENCY (USD)`) {
			t.Errorf("recovered %v", r)
		}
	}()
	setupIn(t, "")
}

func note(over map[string]any) map[string]any {
	body := map[string]any{"title": "Mug", "ids": []string{uuid.NewString()}, "count": 1, "weight": 2}
	maps.Copy(body, over)
	return body
}

func TestACommandChecksTheContractsLimitsAllAtOnce(t *testing.T) {
	_, wren := setupWith(t)
	got := wren.Post("/api/commands/noteThing", note(map[string]any{"title": " abcdef ", "ids": []string{}, "count": 0, "weight": 10.5})).
		Want(t, 400, "every limit broken").JSON(t)
	want := map[string]string{
		"title": problem.MustBeBetween(1, 5), "ids": problem.MustNotBeEmpty,
		"count": problem.MustBeAtLeast(1), "weight": problem.MustBeAtMost(10),
	}
	if v := violations(t, got); !maps.Equal(v, want) {
		t.Errorf("violations = %v, want %v", v, want)
	}
}

func TestACommandRefusesAListOverItsMaxAndOptionalTextOverItsMax(t *testing.T) {
	_, wren := setupWith(t)
	got := wren.Post("/api/commands/noteThing", note(map[string]any{
		"ids": []string{uuid.NewString(), uuid.NewString(), uuid.NewString()}, "note": "abcdef",
	})).Want(t, 400, "too many").JSON(t)
	want := map[string]string{"ids": problem.MustBeAtMost(2), "note": problem.MustBeBetween(0, 5)}
	if v := violations(t, got); !maps.Equal(v, want) {
		t.Errorf("violations = %v, want %v", v, want)
	}
}

func TestACommandHandsItsHandlerTrimmedTextAndNilForBlank(t *testing.T) {
	svc, wren := setupWith(t)
	wren.Post("/api/commands/noteThing", note(map[string]any{"title": " ab ", "note": "   "})).Want(t, 200, "clean")
	wren.Post("/api/commands/noteThing", note(map[string]any{"title": "😀😀😀😀😀", "note": " x "})).Want(t, 200, "emoji are one each")
	notes := svc.Notes()
	if len(notes) != 2 || notes[0].Title != "ab" || notes[0].Note != nil || notes[1].Title != "😀😀😀😀😀" || *notes[1].Note != "x" {
		t.Errorf("notes = %+v", notes)
	}
}

// Each kind's missing and malformed value is refused in the browser's words (contracts/shapes.json;
// web/roux-web/src/form/rules.contract.test.ts reads the same file).
func TestShapeMessagesMatchTheFixture(t *testing.T) {
	_, wren := setupWith(t)
	data, err := os.ReadFile("../../../contracts/shapes.json")
	if err != nil {
		t.Fatal(err)
	}
	var fixture struct {
		Cases []struct {
			Name, Kind, Message string
			Value               *string
		}
	}
	if err := json.Unmarshal(data, &fixture); err != nil {
		t.Fatal(err)
	}
	field := map[string]string{"date": "day", "time": "at", "integer": "count", "number": "weight", "boolean": "flag",
		"id": "owner", "moment": "when", "choice": "size", "text": "label", "email": "mail", "phone": "call"}
	for _, c := range fixture.Cases {
		t.Run(c.Name, func(t *testing.T) {
			body := map[string]any{"day": "2026-11-30", "at": "09:00", "count": 1, "weight": 1.5, "flag": true,
				"owner": uuid.NewString(), "when": "2026-11-30T09:00:00Z", "size": "small", "label": "Mug",
				"mail": "ann@example.com", "call": "614-555-0142"}
			name := field[c.Kind]
			if c.Value == nil {
				delete(body, name)
			} else {
				body[name] = *c.Value
			}
			got := wren.Post("/api/commands/shapeThing", body).Want(t, 400, c.Name).JSON(t)
			if v := violations(t, got); v[name] != c.Message || len(v) != 1 {
				t.Errorf("violations = %v, want %s: %q", v, name, c.Message)
			}
		})
	}
	wren.Post("/api/commands/shapeThing", map[string]any{"day": "2026-11-30", "at": "09:00", "count": 1, "weight": 1.5,
		"flag": true, "owner": uuid.NewString(), "when": "2026-11-30T09:00:00Z", "size": "small", "label": "Mug",
		"mail": " ann@example.com ", "call": "614-555-0142"}).Want(t, 200, "whole")
}

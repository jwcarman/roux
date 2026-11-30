package proof_test

import (
	"context"
	"encoding/json"
	"maps"
	"os"
	"reflect"
	"slices"
	"testing"

	"github.com/google/uuid"

	"github.com/jwcarman/roux/activity"
	"github.com/jwcarman/roux/authn/authntest"
	"github.com/jwcarman/roux/cqrs"
	"github.com/jwcarman/roux/internal/contract"
	"github.com/jwcarman/roux/internal/contract/proof"
	"github.com/jwcarman/roux/page"
	"github.com/jwcarman/roux/problem"
	"github.com/jwcarman/roux/rouxtest"
)

func setup(t *testing.T) (*rouxtest.App, *authntest.Browser) {
	t.Helper()
	a := rouxtest.New(t, "contract_proof", cqrs.Module{}.Migrations()...)
	a.Role("WRITER", proof.ThingsRead, proof.ThingsWrite)
	cqrs.Mount(a.Kit(), proof.Endpoints(&proof.Service{Clock: a.Clock.Now})...)
	a.Serve()
	return a, a.SignedIn(a.Person("Wren Writer", "WRITER"))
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
	var pg struct {
		Data []proof.ThingRow `json:"data"`
	}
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
	a := rouxtest.New(t, "contract_proof", cqrs.Module{}.Migrations()...)
	a.Role("WRITER", proof.ThingsRead, proof.ThingsWrite)
	svc := &proof.Service{Clock: a.Clock.Now}
	cqrs.Mount(a.Kit(), proof.Endpoints(svc)...)
	a.Serve()
	return svc, a.SignedIn(a.Person("Wren Writer", "WRITER"))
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
		"id": "owner", "moment": "when", "choice": "size", "text": "label"}
	for _, c := range fixture.Cases {
		t.Run(c.Name, func(t *testing.T) {
			body := map[string]any{"day": "2026-11-30", "at": "09:00", "count": 1, "weight": 1.5, "flag": true,
				"owner": uuid.NewString(), "when": "2026-11-30T09:00:00Z", "size": "small", "label": "Mug"}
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
		"flag": true, "owner": uuid.NewString(), "when": "2026-11-30T09:00:00Z", "size": "small", "label": "Mug"}).Want(t, 200, "whole")
}

package items_test

import (
	"context"
	"maps"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/jwcarman/roux/problem"

	"roux-the-day/internal/items"
)

func TestEveryEndpointChecksItsPermission(t *testing.T) {
	f := setup(t)
	id := f.add(f.asAda, nil)["id"].(string)
	none := f.SignedIn(f.Identity())
	anon := f.Browser()
	edit := item{"id": id, "title": "X", "day": "2026-11-24", "assigneeIds": []string{f.ada.String()}, "version": 1}
	for _, c := range []struct {
		method, path string
		body         any
	}{
		{"GET", "/api/queries/items", nil},
		{"GET", "/api/queries/itemCounts", nil},
		{"GET", "/api/queries/assignable", nil},
		{"GET", "/api/queries/item?id=" + id, nil},
		{"POST", "/api/commands/addItem", item{"title": "X", "day": "2026-11-25"}},
		{"POST", "/api/commands/updateItem", edit},
		{"POST", "/api/commands/deleteItem", item{"id": id}},
	} {
		anon.Do(c.method, c.path, c.body, true).Want(t, 401, "anonymous "+c.method+" "+c.path)
		none.Do(c.method, c.path, c.body, true).Want(t, 403, "no permission "+c.method+" "+c.path)
	}
}

func TestEditingAnItemAnswersItsDetail(t *testing.T) {
	f := setup(t)
	got := f.add(f.asAda, item{
		"title": "  Draft the agenda ", "notes": "two pages", "day": "2026-11-25", "at": "10:30",
		"assigneeIds": []string{f.grace.String(), f.ada.String()},
	})
	if got["title"] != "Draft the agenda" || got["notes"] != "two pages" || got["day"] != "2026-11-25" || got["at"] != "10:30" || got["done"] != false {
		t.Errorf("detail %v", got)
	}
	if names := got["assigneeNames"].([]any); len(names) != 2 || names[0] != "Ada Lovelace" || names[1] != "Grace Hopper" {
		t.Errorf("names %v", names)
	}
	if got["createdBy"] != f.ada.String() || got["canDelete"] != true || got["version"] != float64(1) {
		t.Errorf("author %v", got)
	}
	again := f.detail(f.asG, got["id"].(string)).Want(t, 200, "the item lookup").JSON(t)
	if again["canDelete"] != false || again["title"] != "Draft the agenda" {
		t.Errorf("as Grace %v", again)
	}
}

func TestAnEstimateIsKeptChangedAndCleared(t *testing.T) {
	f := setup(t)
	got := f.add(f.asAda, item{"estimate": 45})
	if got["estimate"] != float64(45) {
		t.Fatalf("estimate %v", got["estimate"])
	}
	id := got["id"].(string)
	changed := result(t, f.edit(f.asAda, item{"id": id, "version": 1, "title": "X", "day": "2026-11-24",
		"assigneeIds": []string{f.ada.String()}, "estimate": 90}).Want(t, 200, "a new estimate"))
	if changed["estimate"] != float64(90) {
		t.Errorf("estimate %v", changed["estimate"])
	}
	cleared := result(t, f.edit(f.asAda, item{"id": id, "version": 2, "title": "X", "day": "2026-11-24",
		"assigneeIds": []string{f.ada.String()}, "estimate": nil}).Want(t, 200, "no estimate"))
	if cleared["estimate"] != nil {
		t.Errorf("estimate %v", cleared["estimate"])
	}
}

func TestACostAndAFinishTimeAreKeptChangedAndCleared(t *testing.T) {
	f := setup(t)
	usd := func(minorUnits int) map[string]any {
		return map[string]any{"minorUnits": minorUnits, "currency": "USD"}
	}
	got := f.add(f.asAda, item{"cost": usd(45000), "finishedAt": "2026-11-24T15:30:00Z"})
	if !reflect.DeepEqual(got["cost"], map[string]any{"minorUnits": float64(45000), "currency": "USD"}) ||
		got["finishedAt"] != "2026-11-24T15:30:00Z" {
		t.Fatalf("cost %v, finishedAt %v", got["cost"], got["finishedAt"])
	}
	id := got["id"].(string)
	changed := result(t, f.edit(f.asAda, item{"id": id, "version": 1, "title": "X", "day": "2026-11-24",
		"assigneeIds": []string{f.ada.String()}, "cost": usd(0), "finishedAt": "2026-11-24T16:00:00-05:00"}).Want(t, 200, "a new cost"))
	if !reflect.DeepEqual(changed["cost"], map[string]any{"minorUnits": float64(0), "currency": "USD"}) ||
		changed["finishedAt"] != "2026-11-24T21:00:00Z" {
		t.Errorf("cost %v, finishedAt %v", changed["cost"], changed["finishedAt"])
	}
	cleared := result(t, f.edit(f.asAda, item{"id": id, "version": 2, "title": "X", "day": "2026-11-24",
		"assigneeIds": []string{f.ada.String()}, "cost": nil, "finishedAt": nil}).Want(t, 200, "no cost"))
	if cleared["cost"] != nil || cleared["finishedAt"] != nil {
		t.Errorf("cost %v, finishedAt %v", cleared["cost"], cleared["finishedAt"])
	}
}

func TestACostIsInTheOrganizationsCurrencyAndNotNegative(t *testing.T) {
	f := setup(t)
	for name, c := range map[string]struct {
		cost    any
		message string
	}{
		"another currency": {map[string]any{"minorUnits": 100, "currency": "EUR"}, "Must be in USD"},
		"negative":         {map[string]any{"minorUnits": -1, "currency": "USD"}, "Must not be negative"},
		"not an amount":    {"450", "Must be an amount"},
	} {
		r := f.asAda.Post("/api/commands/addItem", item{"title": "X", "cost": c.cost}).Want(t, 400, name)
		if !strings.Contains(string(r.Body), `"field":"cost","message":"`+c.message+`"`) {
			t.Errorf("%s: %s", name, r.Body)
		}
	}
}

func TestAnAllDayItemHasNoTime(t *testing.T) {
	f := setup(t)
	if got := f.add(f.asAda, item{"at": nil}); got["at"] != nil {
		t.Errorf("at %v", got["at"])
	}
}

func TestAnItemNeedsATitleADayAndAnAssignee(t *testing.T) {
	f := setup(t)
	id := f.add(f.asAda, nil)["id"].(string)
	fifty := make([]string, 51)
	for i := range fifty {
		fifty[i] = uuid.NewString()
	}
	for name, c := range map[string]struct {
		body  item
		field string
	}{
		"blank title":           {item{"title": "  "}, "title"},
		"title of 121":          {item{"title": strings.Repeat("x", 121)}, "title"},
		"notes of 2001":         {item{"notes": strings.Repeat("x", 2001)}, "notes"},
		"no day":                {item{"day": ""}, "day"},
		"a bad day":             {item{"day": "2026-02-30"}, "day"},
		"a day with a time":     {item{"day": "2026-11-24T10:00"}, "day"},
		"24:00":                 {item{"at": "24:00"}, "at"},
		"seconds":               {item{"at": "10:30:00"}, "at"},
		"no assignees":          {item{"assigneeIds": []string{}}, "assigneeIds"},
		"51 assignees":          {item{"assigneeIds": fifty}, "assigneeIds"},
		"not an id":             {item{"assigneeIds": []string{"ada"}}, "assigneeIds"},
		"nobody's id":           {item{"assigneeIds": []string{uuid.NewString()}}, "assigneeIds"},
		"a deactivated person":  {item{"assigneeIds": []string{f.grace.String()}}, "assigneeIds"},
		"no version":            {item{"version": nil}, "version"},
		"an id that is not one": {item{"id": "nope"}, "id"},
	} {
		t.Run(name, func(t *testing.T) {
			if name == "a deactivated person" {
				f.Deactivate(f.grace)
			}
			full := item{"id": id, "version": 1, "title": "Order the venue", "day": "2026-11-24", "assigneeIds": []string{f.ada.String()}}
			maps.Copy(full, c.body)
			r := f.edit(f.asAda, full).Want(t, 400, name)
			if !strings.Contains(string(r.Body), `"field":"`+c.field+`"`) {
				t.Errorf("%s: %s", name, r.Body)
			}
		})
	}
}

func TestATitleOf120IsFine(t *testing.T) {
	f := setup(t)
	f.add(f.asAda, item{"title": strings.Repeat("é", 120), "notes": strings.Repeat("é", 2000)})
}

// The limits are the contract's (items.contract.json), in the words the browser uses too.
func TestTheLimitsSpeakTheContractsWords(t *testing.T) {
	f := setup(t)
	id := f.add(f.asAda, nil)["id"].(string)
	many := make([]string, 51)
	for i := range many {
		many[i] = uuid.NewString()
	}
	full := item{"id": id, "version": 1, "title": strings.Repeat("x", 121), "notes": strings.Repeat("x", 2001),
		"day": "2026-11-24", "assigneeIds": many}
	body := string(f.edit(f.asAda, full).Want(t, 400, "every limit").Body)
	for _, want := range []string{
		`{"field":"title","message":"` + problem.MustBeBetween(1, 120) + `"}`,
		`{"field":"notes","message":"` + problem.MustBeBetween(0, 2000) + `"}`,
		`{"field":"assigneeIds","message":"` + problem.MustBeAtMost(50) + `"}`,
	} {
		if !strings.Contains(body, want) {
			t.Errorf("lacks %s: %s", want, body)
		}
	}
}

func TestDuplicateAssigneesCountOnce(t *testing.T) {
	f := setup(t)
	got := f.add(f.asAda, item{"assigneeIds": []string{f.ada.String(), f.ada.String()}})
	if names := got["assigneeNames"].([]any); len(names) != 1 {
		t.Errorf("names %v", names)
	}
}

// The clock is 2026-11-24 12:00 UTC: Tuesday 24 November in New York.
func listFixture(t *testing.T) *fx {
	f := setup(t)
	for _, it := range []item{
		{"title": "Last week", "day": "2026-11-17"},
		{"title": "Yesterday", "day": "2026-11-23", "at": "09:00"},
		{"title": "Done yesterday", "day": "2026-11-23", "at": "10:00"},
		{"title": "Today", "day": "2026-11-24", "assigneeIds": []string{f.grace.String()}},
		{"title": "Sunday", "day": "2026-11-29"},
		{"title": "Next Monday", "day": "2026-11-30"},
	} {
		if it["title"] == "Done yesterday" {
			it["done"] = true
		}
		f.add(f.asAda, it)
	}
	return f
}

func TestListFilters(t *testing.T) {
	f := listFixture(t)
	for query, want := range map[string][]string{
		"":                               {"Last week", "Yesterday", "Done yesterday", "Today", "Sunday", "Next Monday"},
		"?when=all":                      {"Last week", "Yesterday", "Done yesterday", "Today", "Sunday", "Next Monday"},
		"?when=overdue":                  {"Last week", "Yesterday"},
		"?when=today":                    {"Today"},
		"?when=week":                     {"Yesterday", "Done yesterday", "Today", "Sunday"},
		"?status=done":                   {"Done yesterday"},
		"?status=open&when=week":         {"Yesterday", "Today", "Sunday"},
		"?when=overdue&status=done":      {},
		"?search=yesterday":              {"Yesterday", "Done yesterday"},
		"?from=2026-11-23&to=2026-11-29": {"Yesterday", "Done yesterday", "Today", "Sunday"},
		"?from=2026-11-29":               {"Sunday", "Next Monday"},
		"?to=2026-11-17":                 {"Last week"},
		"?from=2026-11-24&to=2026-11-24": {"Today"},
	} {
		got := f.titles(f.asAda, query)
		if !slices.Equal(got, want) {
			t.Errorf("%q: %v", query, got)
		}
	}
	if got := f.titles(f.asG, "?assignee=me"); !slices.Equal(got, []string{"Today"}) {
		t.Errorf("Grace's: %v", got)
	}
}

func TestTheWeekRunsMondayToSunday(t *testing.T) {
	f := listFixture(t)
	// Moving the clock days ahead outlasts a session: sign in again after each move.
	f.At(time.Date(2026, 11, 30, 12, 0, 0, 0, time.UTC)) // Monday 30 November
	if got := f.titles(f.SignedIn(f.ada), "?when=week"); !slices.Equal(got, []string{"Next Monday"}) {
		t.Errorf("the next week: %v", got)
	}
	f.At(time.Date(2026, 11, 30, 3, 0, 0, 0, time.UTC).Add(7 * 24 * time.Hour)) // still Sunday 6 December in New York
	if got := f.titles(f.SignedIn(f.ada), "?when=week"); !slices.Equal(got, []string{"Next Monday"}) {
		t.Errorf("Sunday night: %v", got)
	}
}

func TestTodayIsTheTeamsToday(t *testing.T) {
	f := listFixture(t)
	f.zone = "Pacific/Auckland" // 2026-11-24 12:00 UTC is already Wednesday the 25th there
	if got := f.titles(f.asAda, "?when=today"); len(got) != 0 {
		t.Errorf("today in Auckland: %v", got)
	}
	if got := f.titles(f.asAda, "?when=overdue"); !slices.Equal(got, []string{"Last week", "Yesterday", "Today"}) {
		t.Errorf("overdue in Auckland: %v", got)
	}
}

func TestADaylightSavingDayIsOneDay(t *testing.T) {
	f := listFixture(t)
	// 2026-11-01 is the day New York's clocks go back; 23:30 that night is 04:30 UTC the next day.
	f.add(f.asAda, item{"title": "The long day", "day": "2026-11-01"})
	f.At(time.Date(2026, 11, 2, 4, 30, 0, 0, time.UTC))
	if got := f.titles(f.asAda, "?when=today"); !slices.Equal(got, []string{"The long day"}) {
		t.Errorf("today: %v", got)
	}
}

func TestListRefusesAnUnknownWhenStatusOrAssignee(t *testing.T) {
	f := setup(t)
	for query, field := range map[string]string{
		"?when=tomorrow":                      "when",
		"?status=closed":                      "status",
		"?assignee=" + uuid.NewString():       "assignee", // anyone or me, not a person
		"?sortBy=PRICE":                       "sortBy",
		"?search=" + strings.Repeat("x", 201): "search",
		"?from=soon":                          "from",
		"?to=2026-13-01":                      "to",
		"?from=2026-11-29&to=2026-11-23":      "to",
	} {
		r := f.asAda.Get("/api/queries/items"+query).Want(t, 400, query)
		if !strings.Contains(string(r.Body), `"field":"`+field+`"`) {
			t.Errorf("%s: %s", query, r.Body)
		}
	}
}

func TestListSortsByDayTitleOrAssignee(t *testing.T) {
	f := setup(t)
	f.add(f.asAda, item{"title": "b", "day": "2026-11-25", "at": "09:00", "assigneeIds": []string{f.grace.String()}})
	f.add(f.asAda, item{"title": "A", "day": "2026-11-25", "at": nil, "assigneeIds": []string{f.olive.String()}})
	f.add(f.asAda, item{"title": "c", "day": "2026-11-24", "at": "18:00", "assigneeIds": []string{f.ada.String()}})
	for query, want := range map[string][]string{
		"":                               {"c", "A", "b"},
		"?sortBy=DAY&sortDirection=DESC": {"b", "A", "c"},
		"?sortBy=TITLE":                  {"A", "b", "c"},
		"?sortBy=ASSIGNEE":               {"c", "b", "A"},
	} {
		if got := f.titles(f.asAda, query); !slices.Equal(got, want) {
			t.Errorf("%q: %v", query, got)
		}
	}
}

// edit is an updateItem of the plain item, to the assignees, from the version.
func edit(id string, version int, assignees ...uuid.UUID) item {
	ids := []string{}
	for _, a := range assignees {
		ids = append(ids, a.String())
	}
	return item{"id": id, "title": "Order the venue", "day": "2026-11-24", "assigneeIds": ids, "version": version}
}

func TestEditingFromAStaleVersionIsAConflict(t *testing.T) {
	f := setup(t)
	id := f.add(f.asAda, nil)["id"].(string)
	f.edit(f.asAda, edit(id, 1, f.ada)).Want(t, 200, "an edit")
	f.edit(f.asG, edit(id, 1, f.grace)).Want(t, 409, "a stale edit")
	f.edit(f.asG, edit(uuid.NewString(), 1, f.ada)).Want(t, 404, "nobody's item")
}

func TestChangingOnlyAssigneesBumpsTheVersion(t *testing.T) {
	f := setup(t)
	id := f.add(f.asAda, nil)["id"].(string)
	got := result(t, f.edit(f.asAda, edit(id, 1, f.grace)).Want(t, 200, "reassign"))
	if got["version"] != float64(2) || got["assigneeNames"].([]any)[0] != "Grace Hopper" {
		t.Errorf("after %v", got)
	}
	f.edit(f.asG, edit(id, 1, f.ada)).Want(t, 409, "the old version")
	if got := result(t, f.edit(f.asG, item{
		"id": id, "title": "Venue booked", "notes": "deposit paid", "day": "2026-11-26", "at": "08:15",
		"assigneeIds": []string{f.ada.String()}, "done": true, "version": 2,
	}).Want(t, 200, "edit")); got["title"] != "Venue booked" || got["done"] != true || got["at"] != "08:15" || got["notes"] != "deposit paid" {
		t.Errorf("edited %v", got)
	}
}

func TestAnItemKeepsADeactivatedAssignee(t *testing.T) {
	f := setup(t)
	id := f.add(f.asAda, item{"assigneeIds": []string{f.grace.String()}})["id"].(string)
	f.Deactivate(f.grace)
	if got := f.titles(f.asAda, ""); !slices.Equal(got, []string{"Order the venue"}) {
		t.Fatalf("listed %v", got)
	}
	detail := f.detail(f.asAda, id).Want(t, 200, "the item lookup").JSON(t)
	if ids := detail["assigneeIds"]; !reflect.DeepEqual(ids, []any{f.grace.String()}) {
		t.Errorf("assigneeIds %v", ids)
	}
	// The active team to choose from, then Grace, still on it but inactive: shown where chosen, so she can be removed.
	want := []any{
		map[string]any{"value": f.ada.String(), "label": "Ada Lovelace", "inactive": false},
		map[string]any{"value": f.olive.String(), "label": "Olive Owner", "inactive": false},
		map[string]any{"value": f.grace.String(), "label": "Grace Hopper", "inactive": true},
	}
	if people := detail["people"]; !reflect.DeepEqual(people, want) {
		t.Errorf("people %v", people)
	}
	f.edit(f.asAda, edit(id, 1, f.grace)).Want(t, 400, "keeping them")
	f.edit(f.asAda, edit(id, 1, f.ada)).Want(t, 200, "replacing them")
}

func TestOnlyTheAuthorOrAnOwnerMayDelete(t *testing.T) {
	f := setup(t)
	first := f.add(f.asAda, nil)["id"].(string)
	second := f.add(f.asAda, nil)["id"].(string)
	f.remove(f.asG, first).Want(t, 403, "Grace deletes Ada's")
	f.remove(f.asAda, first).Want(t, 200, "Ada deletes her own")
	f.remove(f.asOlive, second).Want(t, 200, "an owner deletes Ada's")
	f.remove(f.asAda, second).Want(t, 404, "gone")
	f.remove(f.asAda, "nope").Want(t, 400, "not an id")
	if got := f.detail(f.asOlive, first).Want(t, 404, "gone").JSON(t); got["status"] != float64(404) {
		t.Errorf("%v", got)
	}
	f.detail(f.asOlive, "nope").Want(t, 400, "not an id")
}

func TestTheListMatchesTheDatabase(t *testing.T) {
	f := setup(t)
	if err := items.List.Check(context.Background(), f.Pool); err != nil {
		t.Fatal(err)
	}
}

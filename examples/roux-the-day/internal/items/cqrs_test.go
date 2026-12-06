package items_test

import (
	"reflect"
	"slices"
	"strings"
	"testing"

	"github.com/google/uuid"

	"roux-the-day/internal/items"
)

// rows is the titles and statuses of the items query's page, in order.
func (f *fx) rows(query string) (titles, statuses []string) {
	f.T.Helper()
	var pg struct {
		Data []struct {
			Title  string `json:"title"`
			Status string `json:"status"`
		} `json:"data"`
	}
	f.asAda.Get("/api/queries/items"+query).Want(f.T, 200, "GET items"+query).Decode(f.T, &pg)
	titles, statuses = []string{}, []string{}
	for _, r := range pg.Data {
		titles = append(titles, r.Title)
		statuses = append(statuses, r.Status)
	}
	return titles, statuses
}

func TestItemsQueryFiltersByWhenStatusAndAssignee(t *testing.T) {
	f := listFixture(t)
	for query, want := range map[string][]string{
		"":                                 {"Last week", "Yesterday", "Done yesterday", "Today", "Sunday", "Next Monday"},
		"?when=all&status=&assignee=":      {"Last week", "Yesterday", "Done yesterday", "Today", "Sunday", "Next Monday"},
		"?when=overdue":                    {"Last week", "Yesterday"},
		"?when=today":                      {"Today"},
		"?when=week":                       {"Yesterday", "Done yesterday", "Today", "Sunday"},
		"?status=done":                     {"Done yesterday"},
		"?status=open&when=week":           {"Yesterday", "Today", "Sunday"},
		"?assignee=anyone":                 {"Last week", "Yesterday", "Done yesterday", "Today", "Sunday", "Next Monday"},
		"?assignee=me":                     {"Last week", "Yesterday", "Done yesterday", "Sunday", "Next Monday"},
		"?search=yesterday":                {"Yesterday", "Done yesterday"},
		"?when=overdue&status=done":        {},
		"?sortBy=TITLE&search=yesterday":   {"Done yesterday", "Yesterday"},
		"?pageSize=2&pageIndex=1&when=all": {"Done yesterday", "Today"},
	} {
		got, _ := f.rows(query)
		if !slices.Equal(got, want) {
			t.Errorf("%q: %v", query, got)
		}
	}
	if titles, statuses := f.rows("?when=week"); !slices.Equal(statuses, []string{"Open", "Done", "Open", "Open"}) {
		t.Errorf("%v statuses %v", titles, statuses)
	}
	f.asAda.Get("/api/queries/items?when=someday").Want(t, 400, "an unknown when")
}

func TestItemCountsCountsOpenOverdueToday(t *testing.T) {
	f := listFixture(t)
	var got items.ItemCounts
	f.asAda.Get("/api/queries/itemCounts").Want(t, 200, "GET itemCounts").Decode(t, &got)
	// Open: all but "Done yesterday"; overdue: Last week, Yesterday; today: Today.
	if got.Open != 5 || got.Overdue != 2 || got.Today != 1 || !got.AnyOverdue {
		t.Errorf("counts %+v", got)
	}
}

func TestItemCountsSayNothingIsOverdueWhenNothingIs(t *testing.T) {
	f := setup(t)
	var got items.ItemCounts
	f.asAda.Get("/api/queries/itemCounts").Want(t, 200, "GET itemCounts").Decode(t, &got)
	if got.Overdue != 0 || got.AnyOverdue {
		t.Errorf("counts %+v", got)
	}
}

func TestAddItemAssignsTheCaller(t *testing.T) {
	f := setup(t)
	var out struct {
		Result struct {
			ID uuid.UUID `json:"id"`
		} `json:"result"`
		Events []string `json:"events"`
	}
	f.asG.Post("/api/commands/addItem", item{"title": " Book the room ", "day": "2026-11-25"}).
		Want(t, 200, "POST addItem").Decode(t, &out)
	if !slices.Equal(out.Events, []string{"itemsChanged"}) {
		t.Errorf("events %v", out.Events)
	}
	got := f.detail(f.asG, out.Result.ID.String()).Want(t, 200, "the item lookup").JSON(t)
	names := got["assigneeNames"].([]any)
	if got["title"] != "Book the room" || got["day"] != "2026-11-25" || got["at"] != nil || got["done"] != false ||
		len(names) != 1 || names[0] != "Grace Hopper" || got["createdBy"] != f.grace.String() {
		t.Errorf("item %v", got)
	}
}

func TestAddItemAssignsWhomItNamesEachOnce(t *testing.T) {
	f := setup(t)
	var out struct {
		Result struct {
			ID uuid.UUID `json:"id"`
		} `json:"result"`
	}
	ids := []string{f.ada.String(), f.olive.String(), f.ada.String()}
	f.asG.Post("/api/commands/addItem", item{"title": "Plan", "day": "2026-11-25", "assigneeIds": ids}).
		Want(t, 200, "POST addItem").Decode(t, &out)
	got := f.detail(f.asG, out.Result.ID.String()).Want(t, 200, "the item lookup").JSON(t)
	names := got["assigneeNames"].([]any)
	if len(names) != 2 || !slices.Contains(names, any("Ada Lovelace")) || !slices.Contains(names, any("Olive Owner")) {
		t.Errorf("names %v", names)
	}
}

func TestAddItemWithNoAssigneesAssignsTheCaller(t *testing.T) {
	f := setup(t)
	var out struct {
		Result struct {
			ID uuid.UUID `json:"id"`
		} `json:"result"`
	}
	f.asG.Post("/api/commands/addItem", item{"title": "Plan", "assigneeIds": []string{}}).
		Want(t, 200, "POST addItem").Decode(t, &out)
	names := f.detail(f.asG, out.Result.ID.String()).Want(t, 200, "the item lookup").JSON(t)["assigneeNames"].([]any)
	if len(names) != 1 || names[0] != "Grace Hopper" {
		t.Errorf("names %v", names)
	}
}

func TestAddItemRefusesADeactivatedAssignee(t *testing.T) {
	f := setup(t)
	f.Deactivate(f.ada)
	r := f.asG.Post("/api/commands/addItem", item{"title": "Plan", "assigneeIds": []string{f.ada.String()}}).
		Want(t, 400, "a deactivated assignee")
	if !strings.Contains(string(r.Body), `"field":"assigneeIds"`) {
		t.Errorf("body %s", r.Body)
	}
}

func TestAddItemKeepsItsEstimateAndMayBeDone(t *testing.T) {
	f := setup(t)
	var out struct {
		Result struct {
			ID uuid.UUID `json:"id"`
		} `json:"result"`
	}
	f.asG.Post("/api/commands/addItem", item{"title": "Logged", "estimate": 30, "done": true,
		"cost": map[string]any{"minorUnits": 1250, "currency": "USD"}, "finishedAt": "2026-11-24T15:30:00Z"}).
		Want(t, 200, "POST addItem").Decode(t, &out)
	got := f.detail(f.asG, out.Result.ID.String()).Want(t, 200, "the item lookup").JSON(t)
	if got["estimate"] != float64(30) || got["done"] != true || got["finishedAt"] != "2026-11-24T15:30:00Z" ||
		!reflect.DeepEqual(got["cost"], map[string]any{"minorUnits": float64(1250), "currency": "USD"}) {
		t.Errorf("item %v", got)
	}
	f.asG.Post("/api/commands/addItem", item{"title": "Plain"}).Want(t, 200, "POST addItem").Decode(t, &out)
	got = f.detail(f.asG, out.Result.ID.String()).Want(t, 200, "the item lookup").JSON(t)
	if got["estimate"] != nil || got["done"] != false || got["cost"] != nil || got["finishedAt"] != nil {
		t.Errorf("item %v", got)
	}
}

func TestAssignableIsTheActiveTeamByName(t *testing.T) {
	f := setup(t)
	f.Deactivate(f.grace)
	var got struct {
		People []struct {
			Value uuid.UUID `json:"value"`
			Label string    `json:"label"`
		} `json:"people"`
	}
	f.asAda.Get("/api/queries/assignable").Want(t, 200, "GET assignable").Decode(t, &got)
	if len(got.People) != 2 || got.People[0].Label != "Ada Lovelace" || got.People[0].Value != f.ada ||
		got.People[1].Label != "Olive Owner" || got.People[1].Value != f.olive {
		t.Errorf("people %+v", got.People)
	}
}

func TestOnlyAWriterMayEditAnItem(t *testing.T) {
	f := setup(t)
	f.Role("READER", "items.read")
	reader := f.SignedIn(f.Person("Rita Reader", "READER"))
	id := f.add(f.asAda, nil)["id"].(string)
	if got := f.detail(f.asG, id).Want(t, 200, "as a writer").JSON(t); got["canEdit"] != true {
		t.Errorf("a writer: canEdit %v", got["canEdit"])
	}
	if got := f.detail(reader, id).Want(t, 200, "as a reader").JSON(t); got["canEdit"] != false {
		t.Errorf("a reader: canEdit %v", got["canEdit"])
	}
}

func TestAReaderMayLoadAssignableSoTheItemsPageLoads(t *testing.T) {
	f := setup(t)
	f.Role("READER", "items.read")
	reader := f.SignedIn(f.Person("Rita Reader", "READER"))
	reader.Get("/api/queries/assignable").Want(t, 200, "GET assignable as a reader")
}

func TestAddItemWithoutADayIsForTheTeamsToday(t *testing.T) {
	f := setup(t)
	f.zone = "Pacific/Auckland" // the clock's 2026-11-24 12:00 UTC is already Wednesday the 25th there
	for name, body := range map[string]item{
		"no day":    {"title": "No day"},
		"null day":  {"title": "Null day", "day": nil},
		"blank day": {"title": "Blank day", "day": "  "},
	} {
		var out struct {
			Result struct {
				ID uuid.UUID `json:"id"`
			} `json:"result"`
		}
		f.asG.Post("/api/commands/addItem", body).Want(t, 200, name).Decode(t, &out)
		if got := f.detail(f.asG, out.Result.ID.String()).Want(t, 200, name).JSON(t); got["day"] != "2026-11-25" {
			t.Errorf("%s: day %v", name, got["day"])
		}
	}
}

func TestAddItemKeepsItsTimeAndBlankIsAllDay(t *testing.T) {
	f := setup(t)
	for name, c := range map[string]struct {
		body item
		at   any
	}{
		"a time":     {item{"title": "Standup", "day": "2026-11-25", "at": "09:30"}, "09:30"},
		"no time":    {item{"title": "All day", "day": "2026-11-25"}, nil},
		"blank time": {item{"title": "Blank", "day": "2026-11-25", "at": " "}, nil},
	} {
		var out struct {
			Result struct {
				ID uuid.UUID `json:"id"`
			} `json:"result"`
		}
		f.asG.Post("/api/commands/addItem", c.body).Want(t, 200, name).Decode(t, &out)
		if got := f.detail(f.asG, out.Result.ID.String()).Want(t, 200, name).JSON(t); got["at"] != c.at {
			t.Errorf("%s: at %v", name, got["at"])
		}
	}
}

func TestAddItemValidates(t *testing.T) {
	f := setup(t)
	for name, c := range map[string]struct {
		body  item
		field string
	}{
		"blank title": {item{"title": "  ", "day": "2026-11-25"}, "title"},
		"no title":    {item{"day": "2026-11-25"}, "title"},
		"long title":  {item{"title": strings.Repeat("x", 121), "day": "2026-11-25"}, "title"},
		"day format":  {item{"title": "X", "day": "24-11-2026"}, "day"},
		"time format": {item{"title": "X", "day": "2026-11-25", "at": "9.30am"}, "at"},
		"51 people":   {item{"title": "X", "assigneeIds": fiftyOne()}, "assigneeIds"},
		"a day long":  {item{"title": "X", "estimate": 1441}, "estimate"},
		"negative":    {item{"title": "X", "estimate": -1}, "estimate"},
		"a fraction":  {item{"title": "X", "estimate": 1.5}, "estimate"},
	} {
		r := f.asAda.Post("/api/commands/addItem", c.body).Want(t, 400, name)
		if !strings.Contains(string(r.Body), `"field":"`+c.field+`"`) {
			t.Errorf("%s: %s", name, r.Body)
		}
	}
}

// fiftyOne is one more id than addItem takes.
func fiftyOne() []string {
	ids := make([]string, 51)
	for i := range ids {
		ids[i] = uuid.NewString()
	}
	return ids
}

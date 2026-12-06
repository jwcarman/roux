package items_test

import (
	"maps"
	"testing"

	"github.com/google/uuid"

	"github.com/jwcarman/roux/authn/authntest"
	"github.com/jwcarman/roux/authz"
	"github.com/jwcarman/roux/cqrs"
	"github.com/jwcarman/roux/rouxtest"

	"roux-the-day/internal/items"
)

// fx is the items API over a fresh schema, with a team: Olive (superadmin), Ada and Grace (user), as app.json declares them.
type fx struct {
	*rouxtest.App
	zone                string
	olive, ada, grace   uuid.UUID
	asOlive, asAda, asG *authntest.Browser
}

func setup(t *testing.T) *fx {
	t.Helper()
	a := rouxtest.New(t, cqrs.Module{}, items.Module{})
	f := &fx{App: a, zone: "America/New_York"}
	svc := items.Service{Clock: a.Clock.Now, Zone: func() string { return f.zone }}
	cqrs.Mount(a.Kit(), items.Endpoints(svc)...)
	a.Serve()
	f.olive = a.Person("Olive Owner", authz.SuperAdmin)
	f.ada = a.Person("Ada Lovelace", "user")
	f.grace = a.Person("Grace Hopper", "user")
	f.asOlive, f.asAda, f.asG = a.SignedIn(f.olive), a.SignedIn(f.ada), a.SignedIn(f.grace)
	return f
}

// item is what a write sends; add fills in what a test does not care about.
type item map[string]any

// add makes an item as the app does, a quick add and then an edit with the rest, and answers the
// edit's detail: its version is 1.
func (f *fx) add(b *authntest.Browser, body item) map[string]any {
	f.T.Helper()
	var added struct {
		Result struct {
			ID string `json:"id"`
		} `json:"result"`
	}
	b.Post("/api/commands/addItem", item{"title": "New", "day": "2026-11-24"}).Want(f.T, 200, "addItem").Decode(f.T, &added)
	full := item{
		"id": added.Result.ID, "version": 0,
		"title": "Order the venue", "notes": "", "day": "2026-11-24", "at": nil, "assigneeIds": []string{f.ada.String()},
	}
	maps.Copy(full, body)
	return result(f.T, f.edit(b, full).Want(f.T, 200, "updateItem"))
}

// edit sends the updateItem command.
func (f *fx) edit(b *authntest.Browser, body item) authntest.Reply {
	return b.Post("/api/commands/updateItem", body)
}

// detail asks the item lookup for the item.
func (f *fx) detail(b *authntest.Browser, id string) authntest.Reply {
	return b.Get("/api/queries/item?id=" + id)
}

// remove sends the deleteItem command.
func (f *fx) remove(b *authntest.Browser, id string) authntest.Reply {
	return b.Post("/api/commands/deleteItem", item{"id": id})
}

// result is a command's answer: its result, without the events.
func result(t *testing.T, r authntest.Reply) map[string]any {
	t.Helper()
	out, ok := r.JSON(t)["result"].(map[string]any)
	if !ok {
		t.Fatalf("no result in %s", r.Body)
	}
	return out
}

// titles is the titles of a list's page, in order.
func (f *fx) titles(b *authntest.Browser, query string) []string {
	f.T.Helper()
	var pg struct {
		Data []struct {
			Title string `json:"title"`
		} `json:"data"`
	}
	b.Get("/api/queries/items"+query).Want(f.T, 200, "GET items"+query).Decode(f.T, &pg)
	out := []string{}
	for _, r := range pg.Data {
		out = append(out, r.Title)
	}
	return out
}

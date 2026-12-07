# A feature

A feature is a Go package in `internal/<feature>/` and a folder in `frontend/src/<feature>/`. On the
server: its tables, made by its own SQL migrations; a domain service that holds its rules and reads
and writes them with pgx; its queries and commands, declared in its contract file and implemented by its handlers
([Queries and commands](cqrs.md)); and a module that brings them into the app. In the browser: a surface drawn from roux's catalog, its
generated types and its binding ([Surfaces](surfaces.md)). There is no ORM and no feature-specific
React.

This guide builds one feature, `labels` (the tags an item can carry, a name and a colour), in the app
`roux-app`, from the table to the screen and their tests. It is the same feature the skill's recipe
builds, and `check-recipe.sh` builds and tests that recipe in a fresh copy of the template, so the
code here compiles and passes.

## The files

| File | What it is |
| --- | --- |
| `internal/labels/migrations/001_label.sql` | The table, the list's view, and the grants of the feature's permissions |
| `internal/labels/labels.contract.json` | The contract: the permissions, the types, the query, the lookup and the commands |
| `internal/labels/contract.gen.go` | Generated from the contract by `make generate`: the types, `Handlers`, `Endpoints` |
| `internal/labels/labels.go` | The module, its migrations |
| `internal/labels/service.go` | The domain service: the rules, the SQL, the list |
| `internal/labels/handlers.go` | The handlers the contract asks for, and the command's own rule |
| `internal/labels/labels_test.go` | The endpoints over a real database, one test per rule ([Testing](testing.md)) |
| `cmd/server/modules.go` | The module in the list |
| `app.json` | Who holds the feature's permissions (`grants`), and its sidebar entry |
| `frontend/src/labels/`, `frontend/src/routes/_signedIn/labels/` | The list and record pages, their bindings, routes and tests, written by `roux new surface` |

The template ships the surfaces' setup (the A2UI SDK, two scripts, Vite's chunks, `make generate`
and the app's binder), so the first feature adds only these files ([Surfaces](surfaces.md#setting-up-an-app)).

## The table

```sql
-- The team's labels. Names are unique ignoring case.
create table label (
    id          uuid        primary key default gen_random_uuid(),
    name        text        not null check (char_length(name) between 1 and 40),
    colour      text        not null,
    version     bigint      not null default 0,
    created_at  timestamptz not null,
    created_by  uuid        not null references roux_identity (id),
    modified_at timestamptz not null,
    modified_by uuid        not null references roux_identity (id)
);

create unique index label_name_key on label (lower(name));

-- The list: one row per label with every column it shows, sorts by or searches.
create view label_list as
select l.id, l.name, l.colour, l.version,
       u.display_name as created_by_name
  from label l
  join roux_user u on u.id = l.created_by;
```

- **A migration is a `.sql` file in the feature's `migrations/` folder**, run in name order
  (`001_label.sql`, then `002_...`), each in its own transaction, once. roux records each file it
  ran with a checksum (in `schema_history`), and **an edited file that has run stops startup**, so
  never edit one that has run anywhere. A later change is a new file (`002_label_order.sql` with
  `alter table label add column ...`). On your own machine, where the data may go, `make db-reset`
  starts the dev database over (the refusal names it), and `make dev` runs every migration afresh.
- **`id uuid primary key default gen_random_uuid()`.** The database makes the id.
- **`version bigint not null default 0`**, raised by every update, so an edit made from an old copy
  can be refused ([Errors](errors.md#refuse-a-stale-save)).
- **Who and when:** `created_at`, `created_by`, `modified_at`, `modified_by`, set by the service
  from its clock and the caller. A reference to a person is `references roux_identity (id)` (a
  person who signs in) or `references roux_user (id)` (a member of the team; see [Users](users.md)).
- **Text is `text` with a `check` on its length**, the same number as the contract's `max`, so the
  database refuses what the command would.
- **Unique ignoring case** is a unique index on `lower(...)`. The service checks first, so the
  person sees a message under the field; the index guards the race the check cannot see (two saves
  at once), which roux answers `409`.
- **The list is a view**: one row per label with every column the screen shows, sorts by or
  searches, joined values (`created_by_name`) among them ([Tables and paging](tables-and-paging.md)).
- **No grants in SQL.** Who holds the feature's permissions is `app.json`'s
  ([Turning it on](#turning-it-on)).

## The contract

When the screens were drawn first, write the contract from what they require:
`go tool roux requires` lists each query, lookup, query's args and command the surfaces need, with
their fields ([What a drawn surface requires](surfaces.md#what-a-drawn-surface-requires-go-tool-roux-requires)).

```json
{
  "permissions": {
    "labels.read": "See the team's labels",
    "labels.manage": "Add and change labels"
  },
  "types": {
    "LabelRow": {
      "id": "id",
      "name": "text",
      "colour": "text",
      "createdByName": "text",
      "version": "integer"
    },
    "Label": {
      "id": "id",
      "name": "text",
      "colour": { "choice": ["gray", "red", "yellow", "green", "blue"] },
      "version": "integer"
    },
    "Added": { "id": "id" },
    "LabelChanged": { "id": "id" }
  },
  "queries": {
    "labels": {
      "permission": "labels.read",
      "dependsOn": ["labelsChanged"],
      "args": { "colour": { "choice": ["gray", "red", "yellow", "green", "blue"], "optional": true } },
      "row": "LabelRow",
      "sorts": ["NAME", "COLOUR", "CREATED_BY"],
      "defaultSort": "NAME",
      "search": true,
      "pageSize": 25
    }
  },
  "lookups": {
    "label": { "permission": "labels.read", "dependsOn": ["labelsChanged"], "args": { "id": "id" }, "result": "Label" }
  },
  "commands": {
    "addLabel": {
      "permission": "labels.manage",
      "emits": ["labelsChanged"],
      "input": {
        "name": { "type": "text", "max": 40 },
        "colour": { "choice": ["gray", "red", "yellow", "green", "blue"] }
      },
      "result": "Added"
    },
    "editLabel": {
      "permission": "labels.manage",
      "emits": ["labelsChanged"],
      "input": {
        "id": "id",
        "name": { "type": "text", "max": 40 },
        "colour": { "choice": ["gray", "red", "yellow", "green", "blue"] },
        "version": "integer"
      },
      "result": "LabelChanged"
    }
  }
}
```

The contract is what the feature serves, as data ([Queries and commands](cqrs.md#the-contract-file)):
the permissions it checks, with what each means; the row and result types; the `labels` query,
with the arg that filters it, its sorts, its search and its page size; and the `addLabel` command,
with its input (a name of at most 40 characters, written as an object to give it its limit) and the
event it emits; the `label` lookup, one label by id; and the `editLabel` command, which changes one
from the version it was loaded at. A record's edit takes its `id` and `version`, and every other
input is a field of the record by name, so the page can copy the record into its form (`Label`'s
colour is the command's choice for the same reason; the list's row reports what is stored, `text`). `make generate` writes it into
`internal/labels/contract.gen.go`, and into the front end's `contract.gen.ts` and
`permissions.gen.ts`:

- `LabelsRead`, `LabelsManage` and `Permissions`; `LabelsChanged`;
- `LabelRow`, `Label`, `Added` and `LabelChanged`, with a `json` tag and a `db` tag (snake_case: `created_by_name`) on each
  field; `LabelsArgs` (`Colour *LabelsArgsColour`, `nil` when not sent); `LabelsSort` and its
  words (`LabelsSortName`...); `AddLabel` (`Name string`, `Colour AddLabelColour`), the command's
  input with its shape and limits already checked (the name trimmed, 1 to 40 characters); `LabelArgs`
  and `EditLabel` likewise;
- `Handlers`, one method per endpoint, and `Endpoints(h Handlers)`;
- in `contract.gen.ts`, `commandSchemas.addLabel` and `commandSchemas.editLabel`: the same rules, in the same words, for the
  browser, which the screen's form fields take.

## The module

```go
// Package labels is the team's labels: the tags an item can carry. Everyone may see them; only
// an owner may add them. Its endpoints are labels.contract.json's.
package labels

import (
	"context"
	"embed"
	"time"

	"github.com/jwcarman/roux/app"
	"github.com/jwcarman/roux/cqrs"
	"github.com/jwcarman/roux/pgdb"
)

//go:embed migrations/*.sql
var migrations embed.FS

// Module is the labels feature: its table and its queries and commands.
type Module struct {
	// Clock is the time changes are stamped with; time.Now when nil.
	Clock func() time.Time
}

func (Module) Name() string { return "labels" }

func (Module) Migrations() []pgdb.Migration {
	return []pgdb.Migration{{Name: "labels", FS: migrations, Dir: "migrations", After: []string{"roux-users"}}}
}

func (m Module) Mount(_ context.Context, k *app.Kit) error {
	now := m.Clock
	if now == nil {
		now = time.Now
	}
	cqrs.Mount(k, Endpoints(Service{Clock: now})...)
	return nil
}
```

- **`//go:embed migrations/*.sql`** puts the SQL in the binary. `Migrations()` names them: `Name`
  is unique in the app (lowercase words joined by `-`), and `After` names the migrations that must
  run first.
- **`Mount`** builds the service and serves the contract's endpoints with `cqrs.Mount`. A module
  with work to do after every module is mounted also has `Start(ctx, k) error` (making a first
  record, say).
- **The clock is a field**, `time.Now` when nil, so a test sets the time.

## The domain service

```go
package labels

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

// NameTaken is what a clash of names says, under the name field.
const NameTaken = "Another label has this name"

// NotFound is what a label that isn't there says.
const NotFound = "No such label"

// Service is the labels' operations; it implements the contract's Handlers (handlers.go). It
// takes the database it works in, so a command's transaction (and the command log in it) is the
// one it writes in.
type Service struct {
	Clock func() time.Time
}

// list is the labels query's paginator: a term for each of the contract's sorts. Each LabelRow
// field is a column of the view (createdByName is created_by_name).
var list = page.New(page.ListConfig[LabelsSort, LabelRow]{
	From: "label_list",
	Sorts: map[LabelsSort][]page.Term{
		LabelsSortName:      {page.By("lower(name)")},
		LabelsSortColour:    {page.By("colour"), page.By("lower(name)")},
		LabelsSortCreatedBy: {page.By("lower(created_by_name)")},
	},
	DefaultSort: LabelsSortName,
	Search:      []page.Field{page.Contains("name"), page.Contains("created_by_name")},
})

// Add adds a label. Its name is the only one ignoring case: another is refused under the name.
func (s Service) Add(ctx context.Context, tx pgx.Tx, caller *authn.Principal, name, colour string) (uuid.UUID, error) {
	var taken bool
	if err := tx.QueryRow(ctx, `select exists (select 1 from label where lower(name) = lower($1))`, name).
		Scan(&taken); err != nil {
		return uuid.Nil, err
	}
	if taken {
		return uuid.Nil, problem.InvalidField("name", NameTaken)
	}
	var id uuid.UUID
	err := tx.QueryRow(ctx, `
		insert into label (name, colour, created_at, created_by, modified_at, modified_by)
		values ($1, $2, $3, $4, $3, $4) returning id`,
		name, colour, s.Clock(), caller.IdentityID).Scan(&id)
	return id, err
}

// Get is one label; an unknown one is a 404.
func Get(ctx context.Context, db page.Querier, id uuid.UUID) (Label, error) {
	rows, err := db.Query(ctx, `select id, name, colour, version from label where id = $1`, id)
	if err != nil {
		return Label{}, err
	}
	l, err := pgx.CollectExactlyOneRow(rows, pgx.RowToStructByPos[Label])
	if errors.Is(err, pgx.ErrNoRows) {
		return Label{}, problem.NotFound(NotFound)
	}
	return l, err
}

// Edit changes a label's name and colour, from the version the caller loaded: an unknown label is
// a 404, one changed since is a 409 (problem.StaleVersion), and a name another label has is
// refused under the name.
func (s Service) Edit(ctx context.Context, tx pgx.Tx, caller *authn.Principal, id uuid.UUID, version int64, name, colour string) error {
	var current int64
	err := tx.QueryRow(ctx, `select version from label where id = $1 for update`, id).Scan(&current)
	if errors.Is(err, pgx.ErrNoRows) {
		return problem.NotFound(NotFound)
	}
	if err != nil {
		return err
	}
	if current != version {
		return problem.StaleVersion()
	}
	var taken bool
	if err := tx.QueryRow(ctx, `select exists (select 1 from label where lower(name) = lower($1) and id <> $2)`, name, id).
		Scan(&taken); err != nil {
		return err
	}
	if taken {
		return problem.InvalidField("name", NameTaken)
	}
	_, err = tx.Exec(ctx, `
		update label set name = $2, colour = $3, version = version + 1, modified_at = $4, modified_by = $5
		 where id = $1`,
		id, name, colour, s.Clock(), caller.IdentityID)
	return err
}
```

The service is where the feature's rules live, whatever drives it: the queries and commands today,
an agent's tool or a scheduled job later ([Queries and commands](cqrs.md#ports-and-adapters)).

- **It takes the database it works in**: a `page.Querier` (the pool, or a transaction) for a read,
  the command's `pgx.Tx` for a write, so the change commits with the command log.
- **SQL text is a constant; values are always arguments** (`$1`, `$2`). Never build SQL from what a
  request sent.
- **A rule about the data is the service's**, raised as a `*problem.Problem` returned as the error
  ([Errors](errors.md)): a name another label has is `problem.InvalidField("name", NameTaken)`, a
  `400` shown under the name field. A message of the feature's own is a constant, so a test can
  name it. Anything else returned is a `500` that says nothing about why and logs the cause.
- **The list is a `page.New` paginator** over the view, keyed by the contract's sorts, with the
  fields a search looks in ([Tables and paging](tables-and-paging.md#the-server)). Its row is the
  contract's `LabelRow`, whose `db` tags are the view's columns.
- **Time comes from the service's clock**, today from the organization's zone
  ([Dates and time](dates-and-time.md)).
- **An edit is from the version the screen loaded.** `for update` holds the row while the edit
  checks it; a version that moved on is `problem.StaleVersion()`, a `409` the screen shows before
  reloading the record; the change bumps the version. An unknown id is `problem.NotFound`, a `404`.

## The handlers

```go
package labels

import (
	"context"

	"github.com/jackc/pgx/v5"

	"github.com/jwcarman/roux/authn"
	"github.com/jwcarman/roux/page"
)

// Labels is the labels query: a page of them, narrowed by a search and, when given, a colour.
func (Service) Labels(ctx context.Context, db page.Querier, _ *authn.Principal, req page.Request, search string, args LabelsArgs) (page.Page[LabelRow], error) {
	return list.Page(ctx, db, req, search, page.WhereIf(args.Colour != nil, "colour = ?", args.Colour))
}

// Validate is addLabel's own rules, after the contract's (a name of 1 to 40 characters once trimmed,
// a colour it knows): none.
func (a AddLabel) Validate() (AddLabel, error) { return a, nil }

// AddLabel is the addLabel command: the service adds it.
func (s Service) AddLabel(ctx context.Context, tx pgx.Tx, caller *authn.Principal, in AddLabel) (Added, error) {
	id, err := s.Add(ctx, tx, caller, in.Name, string(in.Colour))
	return Added{ID: id}, err
}

// Label is the label lookup: one label, by id.
func (Service) Label(ctx context.Context, db page.Querier, _ *authn.Principal, args LabelArgs) (Label, error) {
	return Get(ctx, db, args.ID)
}

// Validate is editLabel's own rules, after the contract's: none.
func (e EditLabel) Validate() (EditLabel, error) { return e, nil }

// EditLabel is the editLabel command: the service changes it.
func (s Service) EditLabel(ctx context.Context, tx pgx.Tx, caller *authn.Principal, in EditLabel) (LabelChanged, error) {
	err := s.Edit(ctx, tx, caller, in.ID, in.Version, in.Name, string(in.Colour))
	return LabelChanged{ID: in.ID}, err
}
```

- **`Service` implements `Handlers`**: a method missing, or one whose signature isn't the
  contract's, fails to compile, naming it.
- **A handler is thin.** Its input has been checked twice: the contract's shape and limits (a member
  missing, a blank or too long name, a colour outside the choice, each a `400` under its field, all
  at once), then the input's own `Validate`, for rules the contract can't say (two fields in order;
  here there are none). It calls the service and answers.
- **A change worth a history** is the command's `activity` line in the contract, or
  `activity.Append` in the service ([The activity log](activity-log.md)).

## Turning it on

In `cmd/server/modules.go`, the module joins the list after the command log (`cqrs.Module{}`, which
must come first):

```go
mods = append(mods, email, texts, members, cqrs.Module{}, labels.Module{})
```

Its permissions are granted in `app.json`: each joins the `grants` of the roles that should hold it,
and one no role grants is superadmin's alone. Every member may see the labels; only the owner may add
and change them:

```json
{ "id": "user", "name": "Team member", "grants": ["users.read", "labels.read"], "start": "/" }
```

Then `make generate` again (`app.gen.ts` holds each role's permissions), and `go tool roux check`
prints who holds what ([Roles and permissions](roles.md)).

## The server's test

```go
package labels_test

import (
	"slices"
	"strings"
	"testing"

	"github.com/jwcarman/roux/authn/authntest"
	"github.com/jwcarman/roux/authz"
	"github.com/jwcarman/roux/cqrs"
	"github.com/jwcarman/roux/rouxtest"

	"roux-app/internal/labels"
)

// setup is the labels' endpoints over a database of the test's own, with Olive (superadmin) and Ada (user) signed in.
func setup(t *testing.T) (owner, user *authntest.Browser) {
	t.Helper()
	a := rouxtest.New(t, cqrs.Module{}, labels.Module{})
	cqrs.Mount(a.Kit(), labels.Endpoints(labels.Service{Clock: a.Clock.Now})...)
	a.Serve()
	return a.SignedIn(a.Person("Olive Owner", authz.SuperAdmin)), a.SignedIn(a.Person("Ada Lovelace", "user"))
}

// names is the names on the labels query's page, as b sees it.
func names(t *testing.T, b *authntest.Browser, query string) []string {
	t.Helper()
	var pg struct {
		Data []labels.LabelRow `json:"data"`
	}
	b.Get("/api/queries/labels"+query).Want(t, 200, "labels"+query).Decode(t, &pg)
	out := []string{}
	for _, r := range pg.Data {
		out = append(out, r.Name)
	}
	return out
}

func add(name, colour string) map[string]any { return map[string]any{"name": name, "colour": colour} }

func TestAnOwnerAddsALabelThatEveryoneSees(t *testing.T) {
	owner, user := setup(t)
	got := owner.Post("/api/commands/addLabel", add(" Urgent ", "red")).Want(t, 200, "add").JSON(t)
	if events := got["events"].([]any); len(events) != 1 || events[0] != "labelsChanged" {
		t.Fatalf("answer %v", got)
	}
	var pg struct {
		Data []labels.LabelRow `json:"data"`
	}
	user.Get("/api/queries/labels").Want(t, 200, "list").Decode(t, &pg)
	if len(pg.Data) != 1 || pg.Data[0].Name != "Urgent" || pg.Data[0].CreatedByName != "Olive Owner" {
		t.Fatalf("list %+v", pg.Data)
	}
}

func TestOnlyAnOwnerAddsLabels(t *testing.T) {
	_, user := setup(t)
	user.Post("/api/commands/addLabel", add("Waiting", "yellow")).Want(t, 403, "a team member")
}

func TestALabelNeedsANameAndAColourItKnows(t *testing.T) {
	owner, _ := setup(t)
	for _, c := range []struct {
		why, field string
		body       map[string]any
	}{
		{"a blank name (the contract's rule)", "name", add(" ", "red")},
		{"a name over 40 characters (the contract's max)", "name", add(strings.Repeat("x", 41), "red")},
		{"a colour it doesn't know (the contract's choice)", "colour", add("Urgent", "mauve")},
		{"no name (the contract's required member)", "name", map[string]any{"colour": "red"}},
	} {
		got := owner.Post("/api/commands/addLabel", c.body).Want(t, 400, c.why).JSON(t)
		if errs, _ := got["errors"].([]any); len(errs) != 1 || errs[0].(map[string]any)["field"] != c.field {
			t.Errorf("%s: errors %v", c.why, got)
		}
	}
}

func TestTwoLabelsMayNotShareANameIgnoringCase(t *testing.T) {
	owner, _ := setup(t)
	owner.Post("/api/commands/addLabel", add("Waiting", "yellow")).Want(t, 200, "first")
	got := owner.Post("/api/commands/addLabel", add("WAITING", "green")).Want(t, 400, "second").JSON(t)
	if errs := got["errors"].([]any); errs[0].(map[string]any)["message"] != labels.NameTaken {
		t.Fatalf("got %v", got)
	}
}

func TestTheListSearchesFiltersSortsAndRefusesWhatItDoesNotKnow(t *testing.T) {
	owner, user := setup(t)
	owner.Post("/api/commands/addLabel", add("Urgent", "red")).Want(t, 200, "first")
	owner.Post("/api/commands/addLabel", add("Waiting", "yellow")).Want(t, 200, "second")
	for query, want := range map[string][]string{
		"":                                 {"Urgent", "Waiting"},
		"?colour=red":                      {"Urgent"},
		"?search=wait":                     {"Waiting"},
		"?sortBy=NAME&sortDirection=DESC":  {"Waiting", "Urgent"},
		"?colour=&search=&pageIndex=0":     {"Urgent", "Waiting"},
		"?sortBy=COLOUR&sortDirection=ASC": {"Urgent", "Waiting"},
	} {
		if got := names(t, user, query); !slices.Equal(got, want) {
			t.Errorf("%q: %v", query, got)
		}
	}
	user.Get("/api/queries/labels?colour=mauve").Want(t, 400, "an unknown colour")
	user.Get("/api/queries/labels?sortBy=NOPE").Want(t, 400, "an unknown sort")
	user.Get("/api/queries/labels?shade=dark").Want(t, 400, "an unknown parameter")
}

func TestAnOwnerEditsALabelFromTheVersionTheyLoaded(t *testing.T) {
	owner, user := setup(t)
	id := owner.Post("/api/commands/addLabel", add("Urgent", "red")).Want(t, 200, "add").JSON(t)["result"].(map[string]any)["id"].(string)
	var got labels.Label
	user.Get("/api/queries/label?id="+id).Want(t, 200, "the label").Decode(t, &got)
	if got.Name != "Urgent" || got.Version != 0 {
		t.Fatalf("label %+v", got)
	}
	edit := map[string]any{"id": id, "name": "Soon", "colour": "yellow", "version": 0}
	user.Post("/api/commands/editLabel", edit).Want(t, 403, "a team member")
	owner.Post("/api/commands/editLabel", edit).Want(t, 200, "edit")
	owner.Post("/api/commands/editLabel", edit).Want(t, 409, "an edit from a stale version")
	user.Get("/api/queries/label?id="+id).Want(t, 200, "after").Decode(t, &got)
	if got.Name != "Soon" || got.Colour != "yellow" || got.Version != 1 {
		t.Fatalf("after %+v", got)
	}
	user.Get("/api/queries/label?id=00000000-0000-0000-0000-000000000000").Want(t, 404, "an unknown label")
}
```

`rouxtest.New` is the feature over a database of the test's own with roux's tables and the modules
given, its roles read from `app.json`; `Person` is a member of the team in one of them, by id,
and `SignedIn` a browser signed in as them, with the CSRF token. One test per behaviour: a success,
the permission, the input's rules, the service's rules, and the list's filters, sorts and refusals.
[Testing](testing.md) says more.

## The screens

A list page and a record page are written by roux from the contract, never drawn by hand:

```bash
go tool roux new surface /labels --query labels --command addLabel
go tool roux new surface '/labels/$labelId' --lookup label --command editLabel
cd frontend && npm run surfaces
```

The route says which page it is: `/labels` is a list (`--query`, with its add command if it has
one), `/labels/$labelId` one record (`--lookup`, with its edit command if it has one; quote a route
with a `$`). Each writes four files and formats them with the app's Prettier:

| File | What it is |
| --- | --- |
| `frontend/src/labels/labels.surface.json` | The list: a heading with a New label Dialog (the add form), a search, and a DataTable of the query's rows, a column per field, sortable where the query sorts |
| `frontend/src/labels/labels.binding.ts` | The query's page and its args, the add form's draft, and `addLabel` |
| `frontend/src/routes/_signedIn/labels/index.tsx` | The route: the query's permission and `<Surface>` |
| `frontend/src/routes/_signedIn/labels/-index.test.tsx` | The page through its route, against MSW: the list, and an add with what it sends |
| `frontend/src/labels/label.surface.json` | One label: its name as the heading, a Details card of its fields, and an Edit Dialog (the edit form) |
| `frontend/src/labels/label.binding.ts` | The lookup, a draft of it for the form, and `editLabel` |
| `frontend/src/routes/_signedIn/labels/$labelId.tsx` | The route: the lookup's permission and `<Surface>` |
| `frontend/src/routes/_signedIn/labels/-$labelId.test.tsx` | The page through its route: the record, and a save with what it sends |

Each surface starts with its `data` block, naming what fills each top-level path: the list's
`{"labels": {"query": "labels"}, "labelsArgs": {"argsOf": "labels"}, "draft": {"sends": "addLabel"}}`,
the record's `{"label": {"query": "label"}, "labelDraft": {"draft": "label"}}`
([What fills each path](surfaces.md#what-fills-each-path-data)).

The list's binding, as written:

```ts
// The labels surface (labels.surface.json) bound to the labels query and the addLabel command.
import { bind } from "../surfaces";
import type { LabelsSurface } from "./labels.surface.gen";

/** The list's first page, in its default order. */
const FIRST_ARGS = { search: "", pageIndex: 0, sortBy: "NAME", sortDirection: "ASC" };
/** The add form before anything is typed. */
const EMPTY = { name: "", colour: "" };

/** The labels, a page at a time; a label is added in a dialog. */
export const labelsBinding = bind<LabelsSurface>(({ d, query, local, command }) => ({
  data: {
    labels: query("labels", {
      search: d.labelsArgs.search,
      pageIndex: d.labelsArgs.pageIndex,
      sortBy: d.labelsArgs.sortBy,
      sortDirection: d.labelsArgs.sortDirection,
    }),
    labelsArgs: local(FIRST_ARGS),
    draft: local(EMPTY),
  },
  events: {
    addLabel: command("addLabel", (label) => label, {
      onSuccess: [{ reset: d.draft }, { toast: "Label added" }],
    }),
  },
}));
```

The record's: the form is a `draft` of the lookup, so it opens filled with the record and saves with
the version it was loaded at; the id comes from the route ([Editing a record](surfaces.md#editing-a-record)):

```ts
// The label surface (label.surface.json) bound to the label lookup and the editLabel command.
import { bind } from "../surfaces";
import type { LabelSurface } from "./label.surface.gen";

/** One label, from the route's $labelId; it is edited in a dialog, a draft of the label. */
export const labelBinding = bind<LabelSurface>(({ query, draft, param, command }) => ({
  data: {
    label: query("label", { id: param("labelId") }),
    labelDraft: draft(query("label", { id: param("labelId") })),
  },
  events: {
    editLabel: command("editLabel", (label, route) => ({ ...label, id: route.labelId }), {
      onSuccess: [{ toast: "Label saved" }],
    }),
  },
}));
```

`roux new surface` refuses what it can't draw, naming the fix, and writes nothing: a list's query in
a fixed order (a DataTable sorts), a query arg the route doesn't have (that list belongs in a Card
on its parent's page), an edit without `version` or with an input the record lacks, an id input it
can't offer without a choices lookup, a file that exists. It never overwrites: from then on the files
are the app's, edited like any other ([Surfaces](surfaces.md)): a column's `format`, a filter
field, the heading. Run `npm run surfaces` after every change to a surface's JSON, and add a test
for each event an edit adds; the front end's coverage gate is 100%.

`roux new surface` adds the list's entry to `app.json`'s sidebar, with icon `list` and a stand-in
description: make both fit, build the front end (so `routeTree.gen.ts` lists the page) and
`go tool roux generate` ([The shell](shell.md)).

## Endpoints that are not queries or commands

A few endpoints are neither a read a screen shows nor a change it makes: a file download, a webhook
from another service, an endpoint for a client that signs in by a header. Those are handlers, as
roux's own endpoints are:

```go
k.Handle("GET /api/labels/export", LabelsRead, func(w http.ResponseWriter, r *http.Request) error {
	// ...
	return api.JSON(w, http.StatusOK, out)
})
```

- **`k.Handle(pattern, permission, fn)`** checks the CSRF token, a sign-in and the permission
  before `fn` runs. A route for anyone signed in is `k.HandleSignedIn`, and one for anybody (signed
  out too) `k.HandlePublic`; an empty permission panics at startup, and one no role holds stops it,
  naming the route. Never mount an app route with `k.Mux.Handle`: it would be open, and startup
  warns that it is.
- **The pattern is Go's** (`net/http`): a method, a space, a path, `{id}` read with
  `r.PathValue("id")`.
- **A handler returns an error** and writes nothing when it does: roux answers a
  `*problem.Problem` as itself and anything else as a `500`. **`api.Decode`** reads one JSON object,
  refusing a member it doesn't know with a `400`; **`api.JSON(w, status, v)`** answers.

## Check it

- `make check` runs gofmt, `go vet`, golangci-lint and every test. The database tests start
  PostgreSQL in Docker, or use `TEST_DATABASE_URL`. `make verify` runs every check, fastest first:
  the static checks, the tests, the release build, the Playwright suite.
- A migration that fails stops every test that runs it, naming the file and PostgreSQL's error.
- `make generate` writes what the contracts make; `go test ./cmd/server` checks every grant, and
  that the generated files are current (`rouxtest.Generated`).
- In `frontend/`: `npm run surfaces:check`, `npm run coverage`, `npm run build` (where a binding
  that misses something fails) and `npm run lint`.

## Don't

- Don't write a feature's screen, form or list in React; draw it as a surface. What the catalog
  can't draw is a new primitive ([Adding a primitive](adding-a-primitive.md)).
- Don't write a query, command, row type or permission constant by hand; declare it in the
  feature's contract file and run `make generate`.
- Don't put a rule in a handler; put it in the service, where every adapter keeps it.
- Don't begin a transaction in a handler or the service a command calls; write in the command's
  `pgx.Tx`.
- Don't build SQL from what a request sent; pass values as arguments.
- Don't edit a migration that has run; add one.
- Don't edit a generated file (`contract.gen.go`, `permissions.gen.ts`, `contract.gen.ts`,
  `*.surface.gen.ts`).
- Don't answer a refusal by writing to the response; return a `*problem.Problem`.
- Don't catch a unique violation to turn the race into a field error: no test can make two saves
  race, and roux already answers it `409`.

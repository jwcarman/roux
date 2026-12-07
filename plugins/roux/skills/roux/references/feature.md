# Add a feature: the recipe

A new resource's server side end to end: the table, the contract, the domain service, the handlers,
the Go tests, and turning it on. The example is `labels` (a name and a colour) in an app whose Go
module is `roux-app`: replace `label`/`Label`/`labels` with the feature's names throughout, and
`roux-app` with the module line of the app's `go.mod`. In a grown app, copy the nearest feature's
shape and use this for the order and the names. Its pages come after: `surfaces.md`.

## Contents

- Rules — SQL, migrations, where rules go
- Steps — the recipe: table, contract, service, handlers, Go tests, turning it on, then the pages
- Add a field to an existing feature — a new column through to the pages
- Check — how to know it is done
- Pitfalls — what goes wrong, and the fix

## Rules

- SQL is constant text; values are always `$1` arguments: SQL built from what a request sent is an
  injection.
- Never edit a migration that has run (roux keeps a checksum); add a new one. A dev database that
  ran an edited one is refused at startup: `make db-reset` (its data goes) when the user says so.
- A rule about the data (a unique name, a state a record must be in) is the service's, raised as a
  `problem`; a rule about one field is the contract's limit; `Validate` is for the rest (step 4).

## Steps

### 1. The table: `internal/labels/migrations/001_label.sql`

<!-- file: internal/labels/migrations/001_label.sql -->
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

- Files run in name order, each once, in its own transaction. A later change is a new file
  (`002_label_order.sql`).
- The `check` repeats the contract's `max`; the unique index guards the race the service's own
  check cannot see (roux answers it `409`).
- No grants here: who holds a permission is `app.json`'s (step 6), never SQL.

### 2. The contract: `internal/labels/labels.contract.json`

What the feature serves, as data: its permissions, the types its endpoints answer, its queries and
its commands. `go tool roux generate` (`make generate`) writes the Go and TypeScript from it; the
Go that implements it is checked by the compiler.
A page drawn before its contract: write the contract from `go tool roux requires` (`surfaces.md`,
"Design first").

<!-- file: internal/labels/labels.contract.json -->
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

`make generate` turns it into Go and TypeScript once the package exists (step 3).

- The contract's shape and limits are checked before your code runs, each a `400` under its field:
  a required member missing, text blank once trimmed, a choice outside its words, text over its
  `max`. Text arrives trimmed; an optional one left blank is `nil`. The browser's forms check the
  same rules (`commandSchemas`).
- A lookup is one record (`GET /api/queries/label?id=...`). A record's edit takes its `id`, the
  `version` it was loaded at, and the record's other fields by name, so a page can copy the record
  into its form. A row reports what is stored (`colour` is `text`); the record its edit copies has
  the command's choice.
- Every field type (`date`, `money`, `email`, lists...), limit and choice, and each generated name:
  `cqrs.md`. Name types after the feature (`LabelRow`, not `Row`): a clash fails `make generate`.

### 3. The module and the domain service: `internal/labels/labels.go`, `internal/labels/service.go`

<!-- file: internal/labels/labels.go -->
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

- `After` names `roux-users`: the view joins `roux_user`.

Now generate the contract's code (the generator needs the package beside the contract):

<!-- run: . -->
```bash
make generate
```

- It writes `internal/labels/contract.gen.go` (the permission constants `LabelsRead`,
  `LabelsManage` and `Permissions`; the event `LabelsChanged`; the types; the args `LabelsArgs`; the
  sorts `LabelsSortName`...; each command's checked input `AddLabel`, `EditLabel`; the `Handlers`
  interface and `Endpoints`), `frontend/src/contract.gen.ts` and `frontend/src/permissions.gen.ts`.
  Commit them; never open or edit them. `go doc ./internal/labels Handlers` prints the methods step 4
  writes.

<!-- file: internal/labels/service.go -->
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

- An edit is from the version the screen loaded: `for update` holds the row, a version that moved
  on is `problem.StaleVersion()` (a `409`; the screen says so), and the change bumps it.
- The list is a `page.New` paginator over the view, with a term for each of the contract's sorts (a
  sort without one is a `500` when asked for). Page sizes are the contract's. More: `lists.md`.

### 4. The handlers: `internal/labels/handlers.go`

<!-- file: internal/labels/handlers.go -->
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

- `Service` must implement `Handlers`: a method missing, or one whose signature differs from the
  contract, fails to compile, naming it.
- Each command's input needs `Validate() (T, error)`, for rules the contract can't say (two fields in
  order, ids without repeats), in roux's words (`problem.MustBeAfter`, `problem.InvalidField`). With
  none, it returns `(in, nil)`.
- A query is `GET /api/queries/<name>`; a command is `POST /api/commands/<name>`, answering
  `{result, events}`. After a command, pages refetch the queries that depend on what it emits.

### 5. The Go tests: `internal/labels/labels_test.go`, `list_test.go`

<!-- file: internal/labels/labels_test.go -->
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

- `rouxtest.New(t, cqrs.Module{}, labels.Module{})` is a database of the test's own with roux's
  tables and the modules' migrations, copied from a template migrated once; the roles are the app's
  `app.json`'s. `a.Person(name, role)` makes a member holding a role by its id (`authz.SuperAdmin`,
  `"user"`),
  `a.SignedIn(id)` a browser signed in as them; `Want(t, status, what)` fails with the body.
- One test per behaviour: a success, the permission (`403`), each limit and `Validate` rule (`400`),
  each service rule, the list's filters, sorts and refusals. Nothing forces the Go paths, so write
  each. The tests need PostgreSQL: `TEST_DATABASE_URL`, else Docker. More: `tests.md`.

Each query also gets a list test: `list.Check` runs every sort both ways and the search against the
database, so a misspelled view, column, sort or search field fails the build.
`internal/labels/export_test.go`:

<!-- file: internal/labels/export_test.go -->
```go
package labels

// List is the labels list, for its test.
var List = list
```

`internal/labels/list_test.go`:

<!-- file: internal/labels/list_test.go -->
```go
package labels_test

import (
	"context"
	"testing"

	"github.com/jwcarman/roux/rouxtest"

	"roux-app/internal/labels"
)

func TestTheListMatchesTheDatabase(t *testing.T) {
	a := rouxtest.New(t, labels.Module{})
	if err := labels.List.Check(context.Background(), a.Pool); err != nil {
		t.Fatal(err)
	}
}
```

### 6. Turn it on: `cmd/server/modules.go`

The import, beside the file's other imports:

<!-- fragment: modules-import -->
```go
"roux-app/internal/labels"
```

The module, at the end of the line that adds `email`, `members` and `cqrs.Module{}` (after them, so
`k.Organization()` holds the `ORG_*` settings and the command log's table exists):

<!-- fragment: modules-append -->
```go
mods = append(mods, email, texts, members, cqrs.Module{}, labels.Module{})
```

Its permissions, granted in `app.json` (the app's root): add each to the `grants` of the roles that
should hold it. A permission no role grants is superadmin's alone. Every member may see the labels;
only the owner may add and change them, so `labels.read` joins the template's `user` role and
`labels.manage` goes nowhere:

<!-- fragment: app-json-role -->
```json
{ "id": "user", "name": "Team member", "grants": ["users.read", "labels.read"], "start": "/" }
```

Then regenerate, so `app.gen.ts` holds the grant (a stale one fails `rouxtest.Generated`):

<!-- run: . -->
```bash
make generate
```

`go tool roux check` prints each role and what it holds. The front end's `permissions.gen.ts`
(`LABELS_READ`, `LABELS_MANAGE`) and `contract.gen.ts` (the `labels` query, the `addLabel` command
and their types) were written by `make generate` in step 3.

### Next: the pages

The server is done; its pages come from the contract: `surfaces.md`, "Steps". A session
building only the server stops here.

## Add a field to an existing feature

1. A **new** migration: `alter table label add column ...` (a `not null` column on a table with
   rows needs a `default`); `drop view` and `create view` again when the list shows it.
2. The contract: the field in the row's type and the command's input, with its limits
   (`{ "type": "text", "max": 200 }`); `make generate`. Then Go: a rule beyond the contract's in
   `Validate`, the service's method and its SQL (a row's field is the view's column of
   that name in snake_case).
3. The compiler names every handler and caller the change breaks: fix each.
4. A Go test for the new rule's refusal.
5. The pages: `surfaces.md`, "Adding a field to an existing page".

## Check

Run the skill's check script (SKILL.md, "Before you finish") until it ends `check: ok`.

## Pitfalls

- A command without `cqrs.Module{}` turned on before the feature: the command log's table is
  missing and every command is a `500`.
- A permission granted in a migration: there is no grant table; grant it in `app.json`.
- A `go tool roux generate` that refuses a sidebar `to`: the page's route is not in
  `routeTree.gen.ts` yet; `cd frontend && npm run build`, then generate again.
- A choice spelled differently in the contract and a page's options: a `400`.
- Test data that breaks your own rules: read each body against the contract and `Validate`.

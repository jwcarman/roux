# Add a feature: the recipe

A new resource end to end: the table, the domain service, the feature's queries and commands
(`cqrs`), its tests, then its screen: a surface drawn from roux's catalog, its generated types, its
binding, the route and the nav entry. **No feature-specific React.** The example is `labels` (a name
and a colour) in an app whose Go module is `roux-app`; replace `label`/`Label`/`labels` with the
feature's names throughout, and `roux-app` with the module line of the app's `go.mod`.

## First: find the nearest feature

In a grown app, open the existing feature most like the new one (`internal/<feature>/` and
`frontend/src/<feature>/`) and copy its files' shape. Use this recipe for the order, the exact roux
names and the checks. In a new app there is none: follow it as written. The template ships the surfaces' setup (the
A2UI SDK, the `surfaces` scripts, `src/surfaces.ts`, the empty `contract.gen.ts` and its test), so
the first feature adds only its own files.

## Rules

- A feature is one Go package, `internal/<feature>/`, with its SQL in `migrations/` beside it. SQL
  is constant text; values are always `$1` arguments (SQL built from what a request sent is an
  injection).
- **The contract is the feature's ports** (`<feature>.contract.json`, `cqrs.md`): its permissions,
  types, queries and commands, as data. `make generate` writes the Go (`contract.gen.go`: the types,
  the `Handlers` interface, `Endpoints`) and the front end's types; the feature's `Service`
  implements `Handlers`, and `cqrs.Mount` serves them. A handler is thin: its input is already
  checked (the contract's shape, then `Validate`), so it calls the domain service, where the rules
  live (`Service.Add`). A command's handler gets the `pgx.Tx` because roux is Postgres-only and the
  command log must commit with the change.
- **The screen is a surface** (`surfaces.md`): `<id>.surface.json` drawn only from roux's catalog,
  `<id>.surface.gen.ts` generated from it, `<id>.binding.ts` written. A thing the catalog can't
  draw is a new primitive (`surfaces.md`, "Adding a primitive"), never a hand-written screen.
- Refusals are `*problem.Problem` values returned as the error (`problem.Validation`,
  `problem.InvalidField`, `problem.NotFound`, `problem.Conflict`). Never write an error response:
  roux answers a problem as itself and anything else as a `500`. A field problem shows under its
  field on the surface. Messages are shown verbatim: write them for people.
- Every endpoint has a permission, never a role: roles are data the owner can change. Permissions
  are granted in the feature's migration, by role name.
- Never edit a migration that has run (roux keeps a checksum); add a new one. A dev database that
  ran an edited one is refused at startup: `make db-reset` (its data goes) when the user says so. Never hand-edit a
  generated file (`contract.gen.go`, `permissions.gen.ts`, `contract.gen.ts`, `*.surface.gen.ts`,
  `routeTree.gen.ts`): `make generate`, the build and `npm run surfaces` rewrite them.
- Time comes from the module's clock (`time.Now` when nil), today from the organization's zone
  (`dates.md`), so tests set the time.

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

-- Every member may see the labels; only an owner may add them.
insert into roux_role_permission (role_id, permission)
select r.id, 'labels.read' from roux_role r where r.name in ('USER', 'OWNER')
on conflict do nothing;

insert into roux_role_permission (role_id, permission)
select r.id, 'labels.manage' from roux_role r where r.name = 'OWNER'
on conflict do nothing;
```

- Files run in name order, each once, in its own transaction. A later change is a new file
  (`002_label_order.sql`).
- The `check` repeats the contract's `max`; the unique index guards the race the service's own
  check cannot see (roux answers it `409`).
- The grants are by role **name**, never id. Grant to `OWNER` every permission; to `USER` (the app's
  role) what members may do.

### 2. The contract: `internal/labels/labels.contract.json`

What the feature serves, as data: its permissions, the types its endpoints answer, its queries and
its commands. `go tool roux generate` (`make generate`) writes the Go and TypeScript from it; the
Go that implements it is checked by the compiler.

<!-- file: internal/labels/labels.contract.json -->
```json
{
  "permissions": {
    "labels.read": "See the team's labels",
    "labels.manage": "Add labels"
  },
  "types": {
    "LabelRow": {
      "id": "id",
      "name": "text",
      "colour": "text",
      "createdByName": "text",
      "version": "integer"
    },
    "Added": { "id": "id" }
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
  "commands": {
    "addLabel": {
      "permission": "labels.manage",
      "emits": ["labelsChanged"],
      "input": {
        "name": { "type": "text", "max": 40 },
        "colour": { "choice": ["gray", "red", "yellow", "green", "blue"] }
      },
      "result": "Added"
    }
  }
}
```

<!-- run: . -->
```bash
make generate
```

- It writes `internal/labels/contract.gen.go`: the permission constants (`LabelsRead`,
  `LabelsManage`) and `Permissions`, the event constants (`LabelsChanged`), the types (`LabelRow`,
  `Added`), the args (`LabelsArgs`), the sorts (`LabelsSort`, `LabelsSortName`...), each command's
  clean input (`AddLabel`), the `Handlers` interface and `Endpoints(h Handlers)`. It also writes
  `frontend/src/contract.gen.ts` and `frontend/src/permissions.gen.ts`. Never edit them; commit
  them. `cmd/server`'s `rouxtest.Generated` test fails, naming the file, when one is stale.
- Field types are `text`, `email`, `phone`, `integer`, `number`, `boolean`, `id`, `date` (`2026-11-24`), `time`
  (`14:30`), `moment` (a timestamp), `delivery` (`roux_delivery.state`), `money` (`money.md`), a type the file names (`LabelRow`), or
  `users.Member`; `?` is
  optional, `[]` a list. A choice is `{ "choice": [...] }` (`"optional": true` for an optional one),
  and its Go type is per owner (`LabelsArgsColour`, `AddLabelColour`, with a constant per word:
  `AddLabelColourRed`). In TypeScript a command input's choice is `string`, as a form sends it.
  A row reports what is stored, so its colour is `text`.
- The shape and limits are checked before your code runs: a required member missing, text blank
  once trimmed, a choice outside its words, a date that is not one, text over its `max`, each a
  `400` under its field, all at once. Text arrives trimmed; an optional one left blank is `nil`.
  Args are single values; input fields are single values or lists of them.
- A command input's field may be an object to give it limits: `{ "type": "text", "max": 40 }`
  (`min` with a `max` for text; `min`, `max` for `integer`, `number` and lists, `"type": "id[]"`;
  `"optional": true`). The same rules, in the same words, are the browser's: the generated
  `commandSchemas` in `contract.gen.ts`, which a surface's form fields take.
- Names are the app's one namespace: endpoints camelCase and unique, types named after the feature
  (`LabelRow`, not `Row`). A clash fails `make generate`, naming both files.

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
	return []pgdb.Migration{{Name: "labels", FS: migrations, Dir: "migrations", After: []string{"roux-users", "app-roles"}}}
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

- `After` must name `app-roles` (the migration that creates `USER`): without it the grant to `USER`
  may run first, finds no role, and grants nothing, silently.

The feature's rules, whatever drives them: the endpoints today, an agent's tool or a job later.

<!-- file: internal/labels/service.go -->
```go
package labels

import (
	"context"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/jwcarman/roux/authn"
	"github.com/jwcarman/roux/page"
	"github.com/jwcarman/roux/problem"
)

// NameTaken is what a clash of names says, under the name field.
const NameTaken = "Another label has this name"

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
```

- A rule about the data (a unique name, a state an item must be in) is the service's, raised as a
  `problem`; a rule about the input alone is `Validate`'s (step 4).
- The list is a `page.New` paginator over the view, sorted by the contract's `LabelsSort` words; a
  sort the contract lists and the paginator lacks is a `500` when it is asked for, so give each a
  term. The page sizes are the contract's (`pageSize`, `maxPageSize`; 20 and 100 when left out),
  not the paginator's. Sorts, search and views: `lists.md`.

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
```

- `Service` must implement `Handlers`: a method missing, or one whose signature differs from the
  contract, fails to compile, naming it. A handler is thin: it calls the service, where the rules
  live.
- Each command's input type needs `Validate() (T, error)`: the feature's own rules about the input,
  after the contract's shape and limits (two fields in order, a set of ids without repeats); it
  returns the input the handler gets. A limit is the contract's `max`, never a check here. Its words
  are roux's (`problem.MustBeAfter`, `problem.InvalidField`).
- A query is `GET /api/queries/<name>` (roux's page parameters plus the args); a command is
  `POST /api/commands/<name>` answering `{result, events}`. After a command, the screens refetch the
  queries that depend on what it emits.

### 5. The Go test: `internal/labels/labels_test.go`

<!-- file: internal/labels/labels_test.go -->
```go
package labels_test

import (
	"slices"
	"strings"
	"testing"

	"github.com/jwcarman/roux/authn/authntest"
	"github.com/jwcarman/roux/cqrs"
	"github.com/jwcarman/roux/rouxtest"

	"roux-app/internal/labels"
)

// setup is the labels' endpoints over a fresh schema, with Olive (OWNER) and Ada (USER) signed in.
func setup(t *testing.T) (owner, user *authntest.Browser) {
	t.Helper()
	a := rouxtest.New(t, "labels")
	a.Role("USER") // the app's own role, before labels grants to it
	a.Migrate(cqrs.Module{}.Migrations()...)
	a.Migrate(labels.Module{}.Migrations()...)
	cqrs.Mount(a.Kit(), labels.Endpoints(labels.Service{Clock: a.Clock.Now})...)
	a.Serve()
	return a.SignedIn(a.Person("Olive Owner", "OWNER")), a.SignedIn(a.Person("Ada Lovelace", "USER"))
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
	user.Post("/api/commands/addLabel", add("Waiting", "yellow")).Want(t, 403, "a USER")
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
```

- `rouxtest.New(t, "labels")` is a fresh schema with roux's tables. `a.Role("USER")` creates the
  app's role before the feature's migration grants to it; `cqrs.Module{}`'s migration makes the
  command log.
- `a.Person(name, role)` makes a member; `a.SignedIn(id)` is a browser signed in as them, with the
  CSRF token. `Want(t, status, what)` fails with the body when the status differs; `.JSON(t)` and
  `.Decode(t, &v)` read the answer.
- One test per behaviour: a success, the permission (`403`), the input's rules (`400`), the
  service's rules, and the query's filters, sorts and refusals. The frontend's 100% gate forces its
  paths; nothing forces the Go ones, so write each.
- The tests need PostgreSQL: `TEST_DATABASE_URL` if set, else a container per run (Docker).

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

Its generated permissions, in `permissions()` (the roles test checks every grant against them):

<!-- fragment: permissions -->
```go
return slices.Concat(app.RouxPermissions(), labels.Permissions)
```

A later feature adds one more argument to `permissions()`. The front end's
`permissions.gen.ts` (`LABELS_READ`, `LABELS_MANAGE`) and `contract.gen.ts` (the `labels` query,
the `addLabel` command and their types) were written by `make generate` in step 2.

### 7. The surface: `frontend/src/labels/labels.surface.json`

The screen, drawn only from roux's catalog (`surfaces.md` lists every component and prop):

<!-- file: frontend/src/labels/labels.surface.json -->
```json
{
  "id": "labels",
  "components": [
    { "id": "root", "component": "Column", "children": ["title", "filters", "table", "addCard"] },
    { "id": "title", "component": "Heading", "text": "Labels", "size": "xl" },
    { "id": "filters", "component": "Card", "children": ["filterForm"] },
    { "id": "filterForm", "component": "Form", "children": ["search", "shown"] },
    { "id": "search", "component": "InputField", "label": "Search", "value": { "@path": "/labelsArgs/search" } },
    {
      "id": "shown",
      "component": "SelectField",
      "label": "Show",
      "value": { "@path": "/labelsArgs/colour" },
      "options": [
        { "value": "", "label": "Every colour" },
        { "value": "gray", "label": "Gray" },
        { "value": "red", "label": "Red" },
        { "value": "yellow", "label": "Yellow" },
        { "value": "green", "label": "Green" },
        { "value": "blue", "label": "Blue" }
      ]
    },
    {
      "id": "table",
      "component": "DataTable",
      "rows": { "@path": "/labels" },
      "pageIndex": { "@path": "/labelsArgs/pageIndex" },
      "sortBy": { "@path": "/labelsArgs/sortBy" },
      "sortDirection": { "@path": "/labelsArgs/sortDirection" },
      "emptyText": "No labels yet",
      "columns": [
        { "header": "Name", "field": "name", "sort": "NAME" },
        { "header": "Colour", "field": "colour", "format": "badge", "sort": "COLOUR" },
        { "header": "Added by", "field": "createdByName", "sort": "CREATED_BY" }
      ]
    },
    { "id": "addCard", "component": "Card", "title": "Add a label", "children": ["addForm"] },
    { "id": "addForm", "component": "Form", "children": ["draftName", "draftColour", "add"] },
    { "id": "draftName", "component": "InputField", "label": "Name", "value": { "@path": "/draft/name" } },
    {
      "id": "draftColour",
      "component": "SelectField",
      "label": "Colour",
      "placeholder": "Choose a colour",
      "value": { "@path": "/draft/colour" },
      "options": [
        { "value": "gray", "label": "Gray" },
        { "value": "red", "label": "Red" },
        { "value": "yellow", "label": "Yellow" },
        { "value": "green", "label": "Green" },
        { "value": "blue", "label": "Blue" }
      ]
    },
    {
      "id": "add",
      "component": "Button",
      "label": "Add label",
      "action": {
        "event": {
          "name": "addLabel",
          "context": { "name": { "@path": "/draft/name" }, "colour": { "@path": "/draft/colour" } }
        }
      }
    }
  ]
}
```

- Top-level paths are the surface's data: `/labels` (the query's page), `/labelsArgs` (its search,
  filter, page and sort), `/draft` (the add form).
- A form's fields carry no rules: the `add` Button's `context` sends each field's path as one of
  `addLabel`'s inputs, and each field takes that input's rule from the contract (Name is required
  and at most 40 characters, checked on blur and before the submit; the server's message for
  `name` shows under Name). `<Surface>` refuses a field its submit doesn't send, naming the fix.
- A column's `sort` is one of the service's `Sort` values; its `field` a JSON member of the row.
- An option's `value` is spelled as the contract's `choice` spells it.

Then generate its types, `frontend/src/labels/labels.surface.gen.ts` (`LabelsSurfaceData`,
`LabelsSurfaceEvents`), and run it again after every change to the JSON:

<!-- run: frontend -->
```bash
npm run surfaces
```

### 8. The binding: `frontend/src/labels/labels.binding.ts`

<!-- file: frontend/src/labels/labels.binding.ts -->
```ts
// The labels surface (labels.surface.json) bound to the labels query and the addLabel command.
import { bind } from "../surfaces";
import type { LabelsSurfaceData, LabelsSurfaceEvents } from "./labels.surface.gen";

/** The list's search, colour, page and sort to start with: every label, by name. */
const FIRST_ARGS = { search: "", colour: "", pageIndex: 0, sortBy: "NAME", sortDirection: "ASC" };

/** The list from the server; its filters and the add form kept on screen. */
export const labelsBinding = bind<LabelsSurfaceData, LabelsSurfaceEvents>(({ d, query, local, command }) => ({
  data: {
    labels: query("labels", {
      search: d.labelsArgs.search,
      colour: d.labelsArgs.colour,
      pageIndex: d.labelsArgs.pageIndex,
      sortBy: d.labelsArgs.sortBy,
      sortDirection: d.labelsArgs.sortDirection,
    }),
    labelsArgs: local(FIRST_ARGS),
    draft: local({ name: "", colour: "" }),
  },
  events: {
    addLabel: command("addLabel", (label) => label, {
      onSuccess: [{ reset: d.draft }, { toast: "Label added" }],
    }),
  },
}));
```

- Every top-level path is a `query(name, args)` or a `local(initial)`; every event a
  `command(name, build, { onSuccess })` or `none()`. The compiler checks it against the
  generated types and the contract: a path or event left out, a field the query doesn't answer, an
  input member missing, each fails `npm run build` at its line.
- An arg read from a path (`d.labelsArgs.colour`) refetches when it changes; any change but the
  page's sends the page back to 0.
- Each value goes as its input's rule reads it (trimmed, an optional blank as `null`); a problem the
  server answers shows under the field that sent it, any other in a toast. `onSuccess` runs after
  the queries that depend on `labelsChanged` have refetched.
- The binding is a module-level constant: a `bind()` inside a component makes a new binding each
  render, which restarts the surface.

### 9. The route and the nav entry

`frontend/src/routes/_signedIn/labels.tsx` (thin: the guard and the surface):

<!-- file: frontend/src/routes/_signedIn/labels.tsx -->
```tsx
import { createFileRoute } from "@tanstack/react-router";
import { requirePermission } from "@jwcarman/roux-web/session";
import { Surface } from "@jwcarman/roux-web/surface";
import { labelsBinding } from "../../labels/labels.binding";
import labelsSurface from "../../labels/labels.surface.json";
import { LABELS_READ } from "../../permissions.gen";

export const Route = createFileRoute("/_signedIn/labels")({
  beforeLoad: ({ context }) => requirePermission(context.me, LABELS_READ),
  component: () => <Surface surface={labelsSurface} binding={labelsBinding} />,
});
```

If the nearest feature's route uses a different guard import, copy it. The router plugin writes
`routeTree.gen.ts` on build and test.

`frontend/src/shell/nav.ts`, one more entry (`icon` from `react-icons/lu` only; `permission` the
one the route checks):

<!-- fragment: nav -->
```ts
import { LuHouse, LuPalette, LuTag, LuUsers } from "react-icons/lu"; // LuTag added to nav.ts's one icon import

{
  label: "Labels",
  to: "/labels",
  icon: LuTag,
  permission: "labels.read",
  description: "The tags an item can carry.",
},
```

### 10. The Vitest test: `frontend/src/labels/labels.binding.test.tsx`

The surface through its route, against MSW answers in the server's shapes:

<!-- file: frontend/src/labels/labels.binding.test.tsx -->
```tsx
// @vitest-environment jsdom
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { toaster } from "@jwcarman/roux-web/feedback";
import { invalidFields, pageOf, server } from "@jwcarman/roux-web/testing";
import type { LabelRow } from "../contract.gen";
import { LABELS_MANAGE, LABELS_READ } from "../permissions.gen";
import { renderRoute } from "../testing/route";

const URGENT: LabelRow = { id: "l-1", name: "Urgent", colour: "red", createdByName: "Olive Owner", version: 0 };

/** The labels on the server; each labels request's query string and each addLabel body, in order. */
let rows: LabelRow[];
let asked: URLSearchParams[];
let added: unknown[];

beforeEach(() => {
  rows = [URGENT];
  asked = [];
  added = [];
  document.cookie = "XSRF-TOKEN=token";
  server.use(
    http.get("/api/queries/labels", ({ request }) => {
      asked.push(new URL(request.url).searchParams);
      return HttpResponse.json(pageOf(rows, { pageIndex: 0, pageSize: 25 }));
    }),
    http.post("/api/commands/addLabel", async ({ request }) => {
      const body = (await request.json()) as { name: string; colour: string };
      added.push(body);
      if (body.name === "Taken") return invalidFields({ name: "Another label has this name" });
      rows = [...rows, { ...URGENT, id: "l-2", name: body.name, colour: body.colour }];
      return HttpResponse.json({ result: { id: "l-2" }, events: ["labelsChanged"] });
    }),
  );
});
afterEach(() => {
  act(() => toaster.remove());
});

const open = () => renderRoute("/labels", { permissions: [LABELS_READ, LABELS_MANAGE] });
const latest = () => Object.fromEntries(asked[asked.length - 1]);

describe("the labels surface", () => {
  it("lists the labels: name, colour and who added it", async () => {
    open();
    const table = await screen.findByRole("table", {}, { timeout: 5000 });
    expect(within(table).getByText("Urgent")).toBeInTheDocument();
    expect(within(table).getByText("Olive Owner")).toBeInTheDocument();
    expect(latest()).toEqual({ search: "", colour: "", pageIndex: "0", sortBy: "NAME", sortDirection: "ASC" });
  });

  it("asks for one colour's labels when it is chosen", async () => {
    open();
    await screen.findByRole("table", {}, { timeout: 5000 });
    await userEvent.selectOptions(screen.getByLabelText("Show"), "Yellow");
    await waitFor(() => expect(latest()).toMatchObject({ colour: "yellow", pageIndex: "0" }));
  });

  it("adds a label, then the list refreshes and the draft clears", async () => {
    open();
    await screen.findByRole("table", {}, { timeout: 5000 });
    await userEvent.type(screen.getByLabelText(/^Name/), "Waiting");
    await userEvent.selectOptions(screen.getByLabelText(/^Colour/), "Yellow");
    await userEvent.click(screen.getByRole("button", { name: "Add label" }));

    expect(await screen.findByText("Waiting")).toBeInTheDocument();
    expect(added).toEqual([{ name: "Waiting", colour: "yellow" }]);
    expect(await screen.findByText("Label added")).toBeInTheDocument();
    expect(screen.getByLabelText<HTMLInputElement>(/^Name/).value).toBe("");
  });

  it("shows the server's word on a field under that field", async () => {
    open();
    await screen.findByRole("table", {}, { timeout: 5000 });
    await userEvent.type(screen.getByLabelText(/^Name/), "Taken");
    await userEvent.selectOptions(screen.getByLabelText(/^Colour/), "Red");
    await userEvent.click(screen.getByRole("button", { name: "Add label" }));
    expect(await screen.findByText("Another label has this name")).toBeInTheDocument();
  });

  it("sends someone without the permission home", async () => {
    const { router } = renderRoute("/labels", { permissions: [] });
    await screen.findByRole("heading", { name: /^Welcome/ });
    expect(router.state.location.pathname).toBe("/");
  });
});
```

- Answer with MSW (`server.use`), never by mocking roux or the surface. `pageOf(rows, ...)` is a
  query's page; a command answers `{ result, events }`; `invalidFields({ field: message })` is a
  `400` with field problems. Type the rows with the contract's types (`LabelRow`).
- The fake server is strict: a request no handler answers fails the test.
- The first render loads the A2UI runtime: give the first `findBy...` a `{ timeout: 5000 }`.
- Coverage is 100%: the binding's `build` runs only when a test clicks the button.

## Add a field to an existing feature

1. A **new** migration: `alter table label add column ...` (a `not null` column on a table with
   rows needs a `default`); `drop view` and `create view` again when the list shows it.
2. The contract: the field in the row's type and the command's input, with its limits
   (`{ "type": "text", "max": 200 }`); `make generate`. Then Go: a rule beyond the contract's in
   `Validate`, the service's method and its SQL (a row's field is the view's column of
   that name in snake_case).
3. The compiler names every handler and caller the change breaks: fix each.
4. The surface: the field (`InputField`, `SelectField`) in the form and its member in the button's
   `context`, the column in the table; `npm run surfaces`; the binding's `local` draft gets the
   member.
5. Tests: the server's refusal for the new rule; the request body in the surface's test; every MSW
   answer that builds the row gets the field.

## Check

From the app's root, run the skill's check script (`bash <skill base directory>/scripts/check.sh`)
and fix what it reports until it ends `check: ok`. In the order the build needs, it runs `gofmt -w`,
`make generate` (the contracts' Go and TypeScript), `go vet`, golangci-lint, the Go tests when a database is reachable, then the
frontend: Prettier, `npm run surfaces` (the surfaces' types), its tests with the 100% coverage gate,
its type-checked build (where a binding that misses something fails) and ESLint.

When it says the Go tests were skipped (no `TEST_DATABASE_URL` and no Docker), say so to the user,
and read each test against step 5: role names exist, bodies satisfy `Validate`, `a.Role` comes
before `a.Migrate`.

## Pitfalls

- A hand-written React page or form for a feature: draw it as a surface. What the catalog can't
  draw is a new primitive in roux-web (`surfaces.md`), not app React.
- Rules in a handler: it calls the service; a rule there is lost to every other adapter.
- Go types written by hand for what the contract declares (a row, an input, a permission): the
  contract's are generated; a second one clashes or drifts.
- A command without `cqrs.Module{}` turned on (or turned on after the feature): the command log's
  table is missing and every command is a `500`.
- `bind()` inside a component: the surface restarts on each render.
- A surface edited without `npm run surfaces`: the build and `surfaces:check` fail on the stale
  `*.surface.gen.ts`.
- A migration without `After: []string{"roux-users", "app-roles"}`, or `rouxtest.New` without
  `a.Role("USER")` before `a.Migrate(...)`: the grant to `USER` silently grants nothing.
- A choice spelled differently in the contract and the surface's options: a `400`.
- A type named like another feature's (`Row`, `Input`): `make generate` refuses it, naming both.
- Test data that breaks your own rules: read each body against `Validate`.
- SQL built with `+` from a value: always `$n` arguments.

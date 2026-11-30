# Queries and commands

A feature's reads and changes are its endpoints: a **query** is a paged list, a **lookup** is one
value that isn't a list, and a **command** is a change. Each has a name, a permission, the shapes it
takes and answers, and the events that tie them together. A feature declares them in its
**contract file**, `internal/<feature>/<feature>.contract.json`; `go tool roux generate` (`make
generate`) writes the Go the feature implements and the TypeScript a screen's binding is checked
against ([Surfaces](surfaces.md)). The contract is data; the handlers behind it are Go.

## Ports and adapters

The queries and commands are **the app's ports**. Everything that uses the feature goes through
them, and everything behind them is the feature's own:

- **Driving adapters** call the ports. `cqrs.Mount` is the HTTP adapter: it serves each endpoint at
  its own URL, behind roux's sign-in, permission and CSRF checks. A surface and its binding drive
  that adapter from the browser. Later adapters can drive the same ports with the same validation,
  permissions, idempotency and events: an agent's tools (a product manager agent, or an owner's
  assistant, running `addItem`), a command-line tool, scheduled jobs.
- **The domain service** is where the feature's rules live: what makes a name unique, which day an
  item is due when none was given, who may see what. The endpoints are thin, so a rule written in
  the service holds whatever drives it.
- **Driven adapters** are what the service uses. In roux that is Postgres.

A handler stays thin: by the time it runs, its input has been decoded and checked, so it
translates the input into a call on the domain service and returns the result. In Roux The Day,
the `AddItem` handler works out today's date when the input has none and calls the items service's
`create`; the rules about items are the service's.

There is one deliberate impurity. A command's handler receives the `pgx.Tx` the change is made in, rather than
an abstract repository: roux is Postgres-only, and the command log (below) must commit in the same
transaction as the change, so a replayed request can never repeat a change that already happened.
The service takes that transaction and writes in it; it never begins its own.

## The contract file

Roux The Day's items, shortened:

```json
{
  "permissions": {
    "items.read": "See the team's items",
    "items.write": "Add items, and change or delete their own"
  },
  "types": {
    "ItemRow": { "id": "id", "title": "text", "day": "date", "at": "time?", "assigneeNames": "text[]" },
    "ItemCounts": { "open": "integer", "overdue": "integer", "today": "integer" },
    "Added": { "id": "id" }
  },
  "queries": {
    "items": {
      "permission": "items.read",
      "dependsOn": ["itemsChanged"],
      "args": { "status": { "choice": ["open", "done"], "optional": true }, "from": "date?" },
      "row": "ItemRow",
      "sorts": ["DAY", "TITLE"],
      "defaultSort": "DAY",
      "search": true
    }
  },
  "lookups": {
    "itemCounts": { "permission": "items.read", "dependsOn": ["itemsChanged"], "result": "ItemCounts" }
  },
  "commands": {
    "addItem": {
      "permission": "items.write",
      "emits": ["itemsChanged"],
      "input": { "title": "text", "day": "date?" },
      "result": "Added"
    }
  }
}
```

- **permissions**: each permission the feature checks, with what it means. An endpoint's
  `permission` must be one of them or one of roux's (`app.RouxPermissions()`).
- **types**: the shapes the endpoints answer, by name. A field's type is one word: `text`,
  `integer`, `number`, `boolean`, `id` (a UUID), `date` (`2026-11-24`), `time` (`14:30`), `moment`
  (a timestamp), a type the file names, or `users.Member`, roux's member type. `?` makes it
  optional, `[]` a list. A choice is `{ "choice": ["open", "done"] }`, with `"optional": true` for
  an optional one.
- **queries**: `args` (single values: they arrive as query parameters), the `row` type (a type the
  file names, or `activity.Entry` for a history or a feed), the `sorts` a client may ask for
  (UPPER_CASE words) and the `defaultSort`, whether it takes a `search`, and the `pageSize` and
  `maxPageSize` (20 and 100 when left out). A query with no `sorts` is in a fixed order (a history,
  newest first) and refuses a `sortBy`.
- **lookups**: `args` and the `result` type.
- **commands**: the `input` (single values or lists of them), the `result` type, the events it
  `emits`, and optionally an `activity` line ([Activity log](activity-log.md)).

Names are the app's one namespace: endpoints are camelCase and unique across every feature
(a command's name is a verb), and types are named after their feature (`ItemRow`, not `Row`). The
file is read strictly: an unknown key, a type it doesn't name, a permission nobody declares, a
default sort that isn't one of the sorts, each stops `make generate` with the file, the place and
what to do: `contract: internal/items/items.contract.json: query items: defaultSort "DATE" is not
one of its sorts [DAY TITLE]`.

## What it generates

`make generate` writes `internal/<feature>/contract.gen.go` beside each contract, and the front
end's `frontend/src/contract.gen.ts` and `frontend/src/permissions.gen.ts`. It removes a
`contract.gen.go` whose contract is gone. Never edit them; commit them.

The Go, for the items above:

- the permissions as constants (`ItemsRead`, `ItemsWrite`) and `Permissions`, every one, for the
  app's `permissions()`; the events as constants (`ItemsChanged`);
- each type as a struct (`ItemRow`) whose fields carry their `json` name and a `db` tag, the name
  in snake_case (`assigneeNames` is `assignee_names`), so a `page.New` paginator over a view with
  those columns answers it directly. An optional value is a pointer; a list is never `null` in JSON;
- each read's args (`ItemsArgs`, with `Status *ItemsArgsStatus` and `From *time.Time`), each query's
  sorts (`ItemsSort`, `ItemsSortDay`, `ItemsSortTitle`), and each choice as a type with a constant
  per word, named after its owner (`ItemsArgsStatusOpen`);
- each command's input (`AddItem`, with `Title string` and `Day *time.Time`), already checked for
  shape;
- `Handlers`, the interface the feature implements, one method per endpoint:

  ```go
  type Handlers interface {
  	Items(ctx context.Context, db page.Querier, caller *authn.Principal, req page.Request, search string, args ItemsArgs) (page.Page[ItemRow], error)
  	ItemCounts(ctx context.Context, db page.Querier, caller *authn.Principal) (ItemCounts, error)
  	AddItem(ctx context.Context, tx pgx.Tx, caller *authn.Principal, in AddItem) (Added, error)
  }
  ```

  A read with no args takes no args parameter. A command with an activity line adds
  `Now() time.Time`, the time the line is stamped with.
- `Endpoints(h Handlers) []cqrs.Endpoint`, the endpoints `cqrs.Mount` serves.

The feature's service implements `Handlers` and its module mounts them:

```go
cqrs.Mount(k, items.Endpoints(items.Service{Clock: now})...)
```

A method missing, or one whose signature isn't the contract's, fails to compile, naming it: the Go
can't drift from the contract. A query's paginator orders by the contract's sorts, with a term for
each (`page.ListConfig[ItemsSort, ItemRow]`).

## Queries and lookups

A query is `GET /api/queries/<name>`. It takes roux's page parameters (`pageIndex`, `pageSize`,
`sortBy`, `sortDirection`, `search`) and its args, and answers a `page.Page[R]` (`{data,
pagination}`, [Tables and paging](tables-and-paging.md)). A lookup is also `GET
/api/queries/<name>`, with args but no page parameters, and answers its value as it is: counts above
a list, one record, a short fixed set of options.

Args are parsed before the handler runs: a required arg missing, a word outside a choice, a date
that is not one, a parameter the read doesn't take, or a sort it doesn't know, each is a `400` on
that parameter. An optional arg not sent is `nil`.

## Commands

A command is `POST /api/commands/<name>` and answers `{result, events}`, the result and the events
it emitted. Its body is checked in two steps, each answering a `problem.Validation` that names
every mistake at once, each under its field, so a surface shows each message where it belongs:

1. **The contract's shape**: a required member missing (`Must not be blank`), a word outside a
   choice (`Must be one of open, done`), an id, date or time that isn't one, a member the input
   doesn't have.
2. **The feature's own rules**: the input type's `Validate() (T, error)`, which the feature writes
   beside its handlers. It gets the shaped input and returns the clean one (trimmed), or the
   problem:

   ```go
   func (a AddItem) Validate() (AddItem, error) {
   	var v violations
   	a.Title = title(a.Title, v.add) // trimmed; 1 to MaxTitle characters
   	return a, v.err()
   }
   ```

The handler gets the clean input. A rule about stored data belongs to the service, raised as a
problem (`problem.InvalidField("name", NameTaken)`), and it shows under the field the same way.

## Events

A command `Emits` the events its success means (`labelsChanged`); a query or lookup lists the events
it `DependsOn`. After a command succeeds, a screen refetches every query on it that depends on one
of the command's events, before it tells the person the change is done. One event per kind of change
is enough: a feature's list and its counts both depend on it.

## The command log and idempotency

`cqrs.Module{}` is the command log's table. An app turns it on once, in `cmd/server/modules.go`,
before any module that registers commands.

A command request may carry an `Idempotency-Key` header (`cqrs.IdempotencyKey`), a UUID. The key,
the caller and the answer are stored in the command log in the command's own transaction, so the key
is recorded only when the change commits. A request repeating the key answers the stored answer,
with the header `Idempotent-Replayed: true`, and runs nothing. A second request with the key while
the first is still running waits for it. The same key from another caller, or for another command,
is a `409`; a key that isn't a UUID is a `400`.

The surface runtime sends a fresh key per attempt: it keeps the key after a failure, so that
pressing the button again after a lost answer can't add the record twice, and makes a new one after
a success. Like Stripe's keys, a key is bound to its first request, not its body: when the network
fails after the server committed, and the person then edits the form and saves again, they get the
first attempt's stored result, not their edit. The edit itself is not saved; they can make it again
once the screen shows the first result.

## Stale writes

`cqrs` has no version check of its own. A command that edits a record from what the person last saw
takes the `version` it read in its input; the service selects the row `for update`, compares the
versions first, and answers `problem.StaleVersion()` (a `409`) when they differ, as a hand-written
handler does ([Errors](errors.md)).

## The runtime underneath

The generated `Endpoints` builds the values of package `github.com/jwcarman/roux/cqrs`, which serve
them:

- `cqrs.Query[A, R]` (`Name`, `Permission`, `DependsOn`, `Paging`, `Run`), `cqrs.Lookup[A, R]` and
  `cqrs.Command[I, O]` (`Name`, `Permission`, `Emits`, `Run`), each a `cqrs.Endpoint`;
- `cqrs.Input[I]`, the `Validate() (I, error)` a command's input implements;
- `cqrs.NoArgs`, the args of a read that takes none; `cqrs.Answer[O]`, a command's `{result,
  events}`;
- `cqrs.Mount(k, endpoints...)`, which serves them behind roux's sign-in, permission and CSRF
  checks; a repeated name stops the app at start-up, naming it;
- `Describe()` on each endpoint, a `cqrs.Description` (`Kind`, `Name`, `Permission`, `Events`,
  `In`, `Out`), whose `cqrs.Kind` is `cqrs.KindQuery`, `cqrs.KindLookup` or `cqrs.KindCommand`.

An app doesn't write these by hand: its contract file is the one way to add an endpoint.

## Testing

A feature's Go tests mount its endpoints over a fresh schema with `rouxtest`, the command log's
migration first, and call them as signed-in browsers:

```go
a := rouxtest.New(t, "labels")
a.Role("USER")
a.Migrate(cqrs.Module{}.Migrations()...)
a.Migrate(labels.Module{}.Migrations()...)
cqrs.Mount(a.Kit(), labels.Endpoints(labels.Service{Clock: a.Clock.Now})...)
a.Serve()
owner := a.SignedIn(a.Person("Olive Owner", "OWNER"))
owner.Post("/api/commands/addLabel", map[string]any{"name": "Urgent", "colour": "red"}).Want(t, 200, "add")
```

Test the permission (`403`), each rule of `Validate` (`400` naming its field), each of the service's
rules, and the query's filters, sorts and refusals. The template's `cmd/server` test,
`rouxtest.Generated(t, "../..")`, fails when a generated file is stale, naming it and `make
generate`. The recipe in the skill (`feature.md`) has the whole set, built and run by
`check-recipe.sh`.

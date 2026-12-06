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
      "input": { "title": { "type": "text", "max": 120 }, "day": "date?" },
      "result": "Added"
    }
  }
}
```

- **permissions**: each permission the feature checks, with what it means. An endpoint's
  `permission` must be one of them or one of roux's (`app.RouxPermissions()`).
- **types**: the shapes the endpoints answer, by name. A field's type is one word: `text`, `email`
  (an email address), `phone` (a phone number), `integer`, `number`, `boolean`, `id` (a UUID), `date` (`2026-11-24`), `time` (`14:30`), `moment`
  (a timestamp), `delivery` (a record's delivery, `roux_delivery.state`: `delivered`, `sent`, `sending` or
  `not_delivered`; see [Email](email.md); never a list), `money` (an amount in the organization's currency, `{ "minorUnits": 45000, "currency": "USD" }`:
  [Money](money.md); never a list or a placeholder), a type the file names, or `users.Member`, roux's member type. `?` makes it
  optional, `[]` a list. A choice is `{ "choice": ["open", "done"] }`, with `"optional": true` for
  an optional one.
- **queries**: `args` (single values: they arrive as query parameters), the `row` type (a type the
  file names, or `activity.Entry` for a history or a feed), the `sorts` a client may ask for
  (UPPER_CASE words) and the `defaultSort`, the `defaultSortDirection` when none is asked for
  (`"ASC"`, the default, or `"DESC"`), whether it takes a `search`, and the `pageSize` and
  `maxPageSize` (20 and 100 when left out). A query with no `sorts` is in a fixed order (a history,
  newest first) and refuses a `sortBy`. A list newest first is a sort on its created-at column with
  `"defaultSort": "CREATED", "defaultSortDirection": "DESC"`: the query answers newest first when
  no `sortDirection` is asked for, and `roux new surface` opens its page that way.
- **lookups**: `args` and the `result` type.
- **commands**: the `input` (single values or lists of them, each field a word or an object with
  its [limits](#limits)), the `result` type, the events it `emits`, and optionally an `activity`
  line ([Activity log](activity-log.md)).

An `email` or a `phone` is text that must be an email address or a phone number (digits, spaces and
`+ - ( ) .`, at least 7 digits). Both sides check it with the same rule: the browser's form refuses
it as the person types (`email()` and `phone()`), and the server refuses it under its field, in
the same words ("Must be a valid email address", "Is not in the expected format"), before your
handler runs (`problem.Email` and `problem.Phone`, which `contracts/email.json` and
`contracts/phone.json` hold). It arrives trimmed, as text does, and takes no limits. In Go and
TypeScript it is a `string`.

### Limits

A command input's field may be an object instead of a word, to give it limits:

```json
"input": {
  "title": { "type": "text", "max": 120 },
  "notes": { "type": "text", "max": 2000, "optional": true },
  "assigneeIds": { "type": "id[]", "min": 1, "max": 50 },
  "guests": { "type": "integer", "min": 1, "max": 12 }
}
```

- `type` is the field's word (`text`, `id[]`); `optional` is the object form's `?`. Write optional
  once: `"text?"` or `"optional": true`, not both. A list is never optional (an empty list is none),
  so `"optional": true` on one is refused.
- `min` and `max` (whole numbers) apply to `text` (characters, counted as code points, once trimmed;
  a `min` needs a `max`), `integer` and `number` (the value), and lists (the count). `max` is at
  least 1 and `min` is not more than `max`.
- Limits are for a command's input only: a type's field or a read's arg with one is refused, as is
  a limit on another kind (`min and max apply to text, integer, number and lists, not date`).

The generated Go checks them with the contract's shape, and the generated `commandSchemas` carries
them to the browser, where a form's fields take them, so a limit is written once. The database's
`check` repeats a text's `max`.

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

- the permissions as constants (`ItemsRead`, `ItemsWrite`) and `Permissions`, every one (granted in
  `app.json`; `app.gen.go` lists them all for `app.Config.AppJSON`); the events as constants (`ItemsChanged`);
- each type as a struct (`ItemRow`) whose fields carry their `json` name and a `db` tag, the name
  in snake_case (`assigneeNames` is `assignee_names`), so a `page.New` paginator over a view with
  those columns answers it directly. An optional value is a pointer; a list is never `null` in JSON;
- each read's args (`ItemsArgs`, with `Status *ItemsArgsStatus` and `From *time.Time`), each query's
  sorts (`ItemsSort`, `ItemsSortDay`, `ItemsSortTitle`), and each choice as a type with a constant
  per word, named after its owner (`ItemsArgsStatusOpen`);
- each command's input (`AddItem`, with `Title string` and `Day *time.Time`), already checked for
  shape and limits: text trimmed, an optional one left blank `nil`. The checks call
  `problem.TextLength(s, least, most)` (a text's length outside its limits, in characters) and
  `problem.Range(n, least, most)` (a number, or a list's count, outside its limits; a nil limit is
  none), `problem.Email(s)` (not an email address: `problem.ValidEmail`) and `problem.Phone(s)` (not
  a number a text can go to: `problem.ValidPhone`), each answering roux's message or `""`;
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

To see the methods a contract asks for without opening the generated file, run
`go doc ./internal/labels Handlers`: it prints the interface, one line per method.

The feature's service implements `Handlers` and its module mounts them:

```go
cqrs.Mount(k, items.Endpoints(items.Service{Clock: now})...)
```

The TypeScript, beside the types and the `Queries` and `Commands` tables, is `commandSchemas`: each
command's input as a Zod object of roux-web's rule helpers, with the contract's limits, in the
server's words (`addItem: z.object({ title: text().max(120), day: date().optional() })`). A
surface's form fields take their rules from it, and so does a page's form
([Forms](forms.md#write-the-schema)). `contract.commands.<name>.input` is the same schema, for the
runtime.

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

1. **The contract's shape and limits**: text left blank (`Must not be blank`), any other required
   member missing (`Must not be empty`), a word outside a choice (`Must be one of open, done`), a
   date or time that isn't one (`Is not in the expected format`), an id that isn't one (`Invalid
   value`), a member the input doesn't have, and each [limit](#limits) (`Must be between 1 and 120
   characters`, `Must be at most 50`). The browser's rules say the same words: `contracts/limits.json`
   and `contracts/shapes.json` are what both sides are tested against.
2. **The feature's own rules**: the input type's `Validate() (T, error)`, which the feature writes
   beside its handlers, for what the contract can't say: two fields in order, a list without
   repeats. It gets the checked input (trimmed) and returns the one the handler gets, or the
   problem:

   ```go
   // Validate is updateItem's rule beyond the contract's limits: each person once.
   func (u UpdateItem) Validate() (UpdateItem, error) {
   	var distinct []uuid.UUID
   	for _, id := range u.AssigneeIDs {
   		if !slices.Contains(distinct, id) {
   			distinct = append(distinct, id)
   		}
   	}
   	u.AssigneeIDs = distinct
   	return u, nil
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

`cqrs.Module{}` is the command log's table, and the emailed links' (`roux_link`). An app turns it on once, in `cmd/server/modules.go`,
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

## Emailed links

An endpoint for whoever holds an emailed link ([Email](email.md#emailed-links)), signed in or not,
names the link's kind where others name a permission:

```json
"queries": {
  "customerEstimateLines": { "link": "estimate", "dependsOn": ["estimatesChanged"], "row": "EstimateLineRow", "sorts": ["POSITION"], "defaultSort": "POSITION" }
},
"lookups": {
  "customerEstimate": { "link": "estimate", "dependsOn": ["estimatesChanged"], "result": "CustomerEstimate" }
},
"commands": {
  "customerAcceptEstimate": {
    "link": "estimate",
    "emits": ["estimatesChanged"],
    "input": { "signedBy": { "type": "text", "max": 100 } },
    "result": "EstimateChanged"
  }
}
```

- An endpoint has a `permission` or a `link`, never both and never neither. A `link` is a lowerCamel
  word, the kind `links.Issue` was given (`"estimate"`).
- Its handler gets the `links.Link` the token opens in place of the caller: `Link.Subject` is the
  record's id, so it reads or changes that record and no other.

  ```go
  CustomerEstimate(ctx context.Context, db page.Querier, link links.Link) (CustomerEstimate, error)
  CustomerAcceptEstimate(ctx context.Context, tx pgx.Tx, link links.Link, in CustomerAcceptEstimate) (EstimateChanged, error)
  ```

- The token is the client's to send: a `token` arg on a read (`?token=...`), a `token` member beside
  a command's input. The generated TypeScript adds `token: string` to the args and the input, so a
  binding passes the route's `$token` and the compiler says when it doesn't.
- A token that opens nothing of the kind (never issued, sent again since, revoked) is a `410`. Link
  endpoints are CSRF-checked like the rest, keep no command log (an `Idempotency-Key` is ignored: a
  repeat is the command's own rules' to refuse, as an estimate is accepted once), and are counted
  under `roux.role` `anonymous`.
- A command's who-columns have no person to name: the change was the customer's, by the link. Leave
  `modified_by` null for it.

## The runtime underneath

The generated `Endpoints` builds the values of package `github.com/jwcarman/roux/cqrs`, which serve
them:

- `cqrs.Query[A, R]` (`Name`, `Permission`, `DependsOn`, `Paging`, `Run`), `cqrs.Lookup[A, R]` and
  `cqrs.Command[I, O]` (`Name`, `Permission`, `Emits`, `Run`), each a `cqrs.Endpoint`;
- `cqrs.LinkQuery[A, R]` (`Name`, `Link`, `DependsOn`, `Paging`, `Run`), `cqrs.LinkLookup[A, R]` and
  `cqrs.LinkCommand[I, O]` (`Name`, `Link`, `Emits`, `Run`), the same for an [emailed
  link](#emailed-links): `Run` gets the `links.Link`, and `Description.Link` is its kind;
- `cqrs.Input[I]`, the `Validate() (I, error)` a command's input implements;
- `cqrs.NoArgs`, the args of a read that takes none; `cqrs.Answer[O]`, a command's `{result,
  events}`;
- `cqrs.Mount(k, endpoints...)`, which serves them behind roux's sign-in, permission and CSRF
  checks; a repeated name stops the app at start-up, naming it;
- `Describe()` on each endpoint, a `cqrs.Description` (`Kind`, `Name`, `Permission` or `Link`,
  `Events`, `In`, `Out`), whose `cqrs.Kind` is `cqrs.KindQuery`, `cqrs.KindLookup` or `cqrs.KindCommand`.

An app doesn't write these by hand: its contract file is the one way to add an endpoint.

## Testing

A feature's Go tests mount its endpoints over a database of their own with `rouxtest` (the app's
roles read from `app.json`), the command log's module first, and call them as signed-in browsers:

```go
a := rouxtest.New(t, cqrs.Module{}, labels.Module{})
cqrs.Mount(a.Kit(), labels.Endpoints(labels.Service{Clock: a.Clock.Now})...)
a.Serve()
owner := a.SignedIn(a.Person("Olive Owner", authz.SuperAdmin))
owner.Post("/api/commands/addLabel", map[string]any{"name": "Urgent", "colour": "red"}).Want(t, 200, "add")
```

Test the permission (`403`), each rule of `Validate` (`400` naming its field), each of the service's
rules, and the query's filters, sorts and refusals. The template's `cmd/server` test,
`rouxtest.Generated(t, "../..")`, fails when a generated file is stale, naming it and `make
generate`. The recipe in the skill (`feature.md`) has the whole set, built and run by
`check-recipe.sh`.

# cqrs: a feature's queries and commands

A feature's reads and changes are its endpoints: a **query** (a paged list), a **lookup** (one
value) and a **command** (a change). It declares them in its contract file,
`internal/<feature>/<feature>.contract.json`; `make generate` (`go tool roux generate`) writes
`contract.gen.go` (the types, `Handlers`, `Endpoints`) and the front end's `contract.gen.ts` and
`permissions.gen.ts`. The feature's `Service` implements `Handlers`. The endpoints are **the app's
ports**: `cqrs.Mount` is the HTTP adapter, a surface and its binding drive it from the browser, and
Postgres is a driven adapter behind the domain service. The recipe (`feature.md` steps 2 to 4)
builds a query and a command.

## Rules

- **The contract file is the one way to add an endpoint.** Never write `cqrs.Query`,
  `cqrs.Lookup`, `cqrs.Command`, a row type, an args type, an input type or a permission constant
  by hand: the contract declares them and `make generate` writes them. Edit the contract, run
  `make generate`, then fix what the compiler names.
- A handler is thin: the contract checked the shape and `Validate` the feature's rules, so it calls
  the domain service, where the rules live (Roux The Day's `AddItem` → `items.Service.create`). A
  rule in a handler is lost to every other adapter.
- A command's handler receives a `pgx.Tx`: the one deliberate impurity. roux is Postgres-only, and
  the command log must commit with the change, so the service writes in that transaction. Never
  begin another.
- Every endpoint has a name (camelCase, unique in the app; a command's is a verb) and a
  `permission` the contract declares (or roux's, `app.RouxPermissions()`), or, for a customer's
  page opened by an emailed link, a `link` (see "Emailed links"): one of the two, never both.
- A rule about one input field (required, a length, a number's range, a list's size) is the
  contract's limit (`{ "type": "text", "max": 120 }`): the generated Go checks it and
  `commandSchemas` gives it to the browser's forms. Never a check in `Validate`.
- Each command's input type needs `Validate() (T, error)` (`cqrs.Input`), written beside the
  handlers, for what the contract can't say (two fields in order, a list without repeats): it gets
  the checked input (trimmed) and returns the one the handler gets, or a `problem.Validation` with
  each violation's `Field` the input's JSON member. A command with no rules of its own returns
  `(in, nil)`.
- Name every type after its feature (`LabelRow`, not `Row`): the app's contract is one namespace,
  and `make generate` refuses two of one name, naming both files.
- Events: a command `emits` the events its success means; a query or lookup `dependsOn` the events
  after which a screen refetches it. One event per kind of change (`labelsChanged`).
- `cqrs.Module{}` is on in the template's `modules.go`, before every feature's module: it is the
  command log's table. Add features after it.
- Never edit `contract.gen.go`, `contract.gen.ts` or `permissions.gen.ts`; commit them. The
  template's `rouxtest.Generated` test fails when one is stale, naming it.

## The contract file

```json
{
  "permissions": { "labels.read": "See the team's labels", "labels.manage": "Add labels" },
  "types": {
    "LabelRow": { "id": "id", "name": "text", "colour": "text", "createdByName": "text", "version": "integer" },
    "LabelCount": { "count": "integer" },
    "Added": { "id": "id" }
  },
  "queries": {
    "labels": {
      "permission": "labels.read", "dependsOn": ["labelsChanged"],
      "args": { "colour": { "choice": ["gray", "red"], "optional": true } },
      "row": "LabelRow", "sorts": ["NAME", "COLOUR"], "defaultSort": "NAME", "search": true
    }
  },
  "lookups": {
    "labelCount": { "permission": "labels.read", "dependsOn": ["labelsChanged"], "result": "LabelCount" }
  },
  "commands": {
    "addLabel": {
      "permission": "labels.manage", "emits": ["labelsChanged"],
      "input": { "name": { "type": "text", "max": 40 }, "colour": { "choice": ["gray", "red"] } },
      "result": "Added"
    }
  }
}
```

- Field types: `text`, `email` (an email address), `phone` (a phone number), `integer`, `number`, `boolean`, `id`, `date` (`2026-11-24`), `time`
  (`14:30`), `moment` (a timestamp), `delivery` (`roux_delivery.state`, `email.md`; no `delivery[]`), `money` (`money.md`: checked in the organization's currency, which
  `ORG_CURRENCY` must set; no `money[]`), a type the file names, `users.Member`. `?` optional, `[]` a
  list. A choice: `{ "choice": [...] }`, `"optional": true` for an optional one.
- `email` and `phone` are text both sides check with one rule (`problem.Email`, `problem.Phone`; the
  browser's `email()`, `phone()`), refused under the field: "Must be a valid email address", "Is not
  in the expected format". Trimmed, no limits, a `string`. Use them for every address and number,
  never `text` plus a check in `Validate`.
- Args are single values (query parameters). Input fields are single values or lists of them, never
  a named type. A lookup with no `args` takes none.
- A command input's field may be an object with limits: `{ "type": "text", "max": 120 }`,
  `{ "type": "text", "max": 2000, "optional": true }`, `{ "type": "id[]", "min": 1, "max": 50 }`,
  `{ "type": "integer", "min": 1 }`. `min`/`max` apply to `text` (characters once trimmed; `min`
  needs `max`), `integer`, `number` and lists (the count); never on a type's field or a read's arg.
  Write optional once (`"text?"` or `"optional": true`); a list is never optional (empty is none).
- A query's `sorts` (UPPER_CASE) need a `defaultSort` among them; a query with none is in a fixed
  order and refuses `sortBy` (a history: `"row": "activity.Entry"`). `search: true` takes
  `search`. `pageSize` and `maxPageSize` are its page sizes (20 and 100 when left out); a
  paginator's own `DefaultPageSize` does nothing for a contract query.
- A command may have an `activity` line (`activity-log.md`).
- The file is read strictly: an unknown key, an unnamed type, an undeclared permission, each stops
  `make generate` with `contract: <file>: <where>: <what to do>`.

## Names (generated, for the file above)

- `LabelsRead`, `LabelsManage`, `Permissions` (every one: an argument of `permissions()` in
  `cmd/server/modules.go`); `LabelsChanged`.
- `LabelRow`, `LabelCount`, `Added`: structs with `json` and `db` tags (the field in snake_case:
  `createdByName` is `created_by_name`), so a `page.New` paginator over a view with those columns
  answers the row. Optional is a pointer; a list is never `null` in JSON.
- `LabelsArgs{Colour *LabelsArgsColour}`, `LabelsArgsColourGray`...; `LabelsSort`,
  `LabelsSortName`, `LabelsSortColour` (the paginator's sort keys:
  `page.ListConfig[LabelsSort, LabelRow]`, a term for each).
- `AddLabel{Name string; Colour AddLabelColour}`, `AddLabelColourGray`...: the command's input,
  shaped and within its limits (text trimmed; an optional one left blank `nil`); the feature adds
  its `Validate`. The generated checks call `problem.TextLength(s, least, most)`,
  `problem.Range(n, least, most)`, `problem.Email(s)` and `problem.Phone(s)`.
- `Handlers`: `Labels(ctx, db page.Querier, caller *authn.Principal, req page.Request, search string,
  args LabelsArgs) (page.Page[LabelRow], error)`; `LabelCount(ctx, db, caller) (LabelCount,
  error)` (no args, so no args parameter); `AddLabel(ctx, tx pgx.Tx, caller, in AddLabel) (Added,
  error)`. A command with an activity line adds `Now() time.Time`.
- `Endpoints(h Handlers) []cqrs.Endpoint`: `cqrs.Mount(k, Endpoints(Service{Clock: now})...)` in
  the module's `Mount`.
- In `contract.gen.ts`: each type, `LabelsArgs`, `AddLabel`, `Queries`, `Commands`,
  `commandSchemas` (each command's input as roux-web rules with its limits:
  `addLabel: z.object({ name: text().max(40), colour: oneOf(["gray", "red"]) })`) and `contract`
  (whose `commands.<name>.input` is that schema). A command input's choice is `string` in its
  interface (a form sends text); a row's and an arg's are unions.
- HTTP: a query or lookup is `GET /api/queries/<name>` (a query takes `pageIndex`, `pageSize`,
  `sortBy`, `sortDirection`, `search` and its args; answers `page.Page[R]`); a command is
  `POST /api/commands/<name>`, answering `{result, events}` (`cqrs.Answer[O]`).
- A bad arg (missing, outside its choice, not a date or id, unknown) or an unknown sort: a `400` on
  that parameter. A command's shape and limit problems (text blank: `Must not be blank`; another
  member missing: `Must not be empty`; a word outside a choice: `Must be one of gray, red`; a date
  or time that isn't one: `Is not in the expected format`; over a limit: `Must be between 1 and 40
  characters`, `Must be at most 50`; a member the input lacks) are one `400`, all at once, before
  `Validate` runs, in the browser's words.

The runtime the generated code builds, for reading it: `cqrs.Query[A, R]`, `cqrs.Lookup[A, R]`,
`cqrs.Command[I, O]` (each a `cqrs.Endpoint`, whose `Describe()` is a `cqrs.Description`: `Kind`,
`Name`, `Permission`, `Events`, `In`, `Out`; `cqrs.Kind` is `cqrs.KindQuery`, `cqrs.KindLookup` or
`cqrs.KindCommand`), `cqrs.Input[I]`, `cqrs.NoArgs`, `cqrs.Mount`, `cqrs.Module` (the command log
and the emailed links' table: `Name`, `Migrations`, `Mount`), and `cqrs.IdempotencyKey`, the `Idempotency-Key` request header.

## Emailed links

An endpoint for whoever holds an emailed link (`email.md`, "Emailed links") names the link's kind
in place of a permission: `"link": "estimate"`, on a query, lookup or command.

- Its handler gets `link links.Link` in place of `caller`: `link.Subject` is the record's id. Read
  or change that record only.

  ```go
  CustomerEstimate(ctx context.Context, db page.Querier, link links.Link) (CustomerEstimate, error)
  CustomerAcceptEstimate(ctx context.Context, tx pgx.Tx, link links.Link, in CustomerAcceptEstimate) (EstimateChanged, error)
  ```

- The generated TypeScript adds `token: string` to its args or input: a binding sends
  `param("token")` on reads and `(input, route) => ({ ...input, token: route.token })` on commands.
- A token that opens nothing of the kind is a `410` before the handler runs. A record that no
  longer takes its link (an estimate past its date) is the handler's own 410
  (`problem.New(http.StatusGone, ...)` naming when).
- No command log: an `Idempotency-Key` is ignored, so a link command's rules refuse a repeat
  themselves (accepted once). Who-columns (`modified_by`) are null for the customer's change.
- Runtime names, for reading the generated code: `cqrs.LinkQuery[A, R]`, `cqrs.LinkLookup[A, R]`,
  `cqrs.LinkCommand[I, O]` (`Link` in place of `Permission`), and `Description.Link`.

## Idempotency

A command request may carry `Idempotency-Key: <uuid>`. The key, the caller and the answer are stored
in the command log inside the command's own transaction, so a key is recorded only when the change
commits. A repeat with the key answers the stored answer with the header `Idempotent-Replayed: true`
and runs nothing, even if its body differs (as Stripe does). The same key from another caller, or
for another command, is a `409`; a key that is not a UUID a `400`.

The surface runtime sends a fresh key per attempt: it keeps the key after a failure (so a retry
after a lost answer can't add twice) and renews it after a success. So a person who edits the form
after a network failure and saves again gets the first attempt's stored result if that attempt did
commit, not their edit.

## Stale writes

`cqrs` has no version check of its own. A command that edits a record from the version it read
takes `version` in its input, and its service compares it under `for update` and answers
`problem.StaleVersion()` (a `409`) when it differs.

## Example

A lookup beside the recipe's query: `labelCount` in the contract above, then its handler:

```go
func (Service) LabelCount(ctx context.Context, db page.Querier, _ *authn.Principal) (LabelCount, error) {
	var c LabelCount
	err := db.QueryRow(ctx, `select count(*) from label`).Scan(&c.Count)
	return c, err
}
```

## Check

`make generate`, then the compiler names each handler to write or fix. Go tests through
`rouxtest`: `a.Migrate(cqrs.Module{}.Migrations()...)`, `cqrs.Mount(a.Kit(),
labels.Endpoints(svc)...)`, then `GET /api/queries/...` and `POST /api/commands/...` with
`a.SignedIn(...)` browsers: the permission (`403`), the shape and `Validate`'s rules (`400`), the
service's rules, the args' refusals.

## Pitfalls

- A command without `cqrs.Module{}`, or with it after the feature's module: no command log, a `500`.
- A handler beginning its own transaction or using the pool: the change and the command log commit
  apart, and a replay can repeat the change.
- `Field` in a violation that is not the input's JSON member: the surface can't place the message
  and toasts it instead.
- A permission no role holds: start-up stops, naming the route.
- A contract edited without `make generate`: `rouxtest.Generated` fails, naming the stale file.
- A sort in the contract with no term in the paginator: a `500` when it is asked for.
- An endpoint with both `permission` and `link`, or neither: `make generate` refuses it, naming it.

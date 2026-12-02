# cqrs: the contract file in full

Purpose: every contract field type, limit, arg, sort and generated name `feature.md` step 2 doesn't
show. Read it only for what the recipe lacks.

## Contents

- Rules — endpoints only in the contract, permissions, events, limits
- Names — contract keys, generated Go and TypeScript, HTTP and refusals
- Example — a lookup beside a query
- Check — how to know it is done
- Pitfalls — what goes wrong, and the fix

## Rules

- Add an endpoint only by editing the contract, then `make generate`, then fixing what the compiler
  names. Never write `cqrs.Query`, `cqrs.Lookup`, `cqrs.Command`, a row, args, input or permission
  constant by hand: a second copy drifts.
- Write a command's changes in the `pgx.Tx` its handler gets; never begin another: the command log
  must commit with the change, or a replay repeats it.
- Give each endpoint a `permission` (the contract's, or roux's `app.RouxPermissions()`) or, for a
  customer's page opened by an emailed link, a `link` (`email.md`); never both.
- Make a command `emit` the events its success means, and a query or lookup `dependsOn` them: pages
  refetch on them. One event per kind of change (`labelsChanged`).
- Keep `cqrs.Module{}` before every feature's module in `modules.go`: it owns the command log's table.
- Use `email` and `phone` for every address and number, never `text` plus a `Validate` check: both
  sides then check them with one rule (`problem.Email`, `problem.Phone`; the browser's `email()`,
  `phone()`).
- Put limits only on a command input's fields, never on a type's field or a read's arg.
- Edit a record from the version it was loaded at: the command takes `version`; the service
  compares it under `for update` and returns `problem.StaleVersion()` (`feature.md` step 3).

## Names

The contract's keys:

- Field types: `text`, `email`, `phone`, `integer`, `number`, `boolean`, `id`, `date` (`2026-11-24`),
  `time` (`14:30`), `moment` (a timestamp), `delivery` (`roux_delivery.state`, `email.md`; no
  `delivery[]`), `money` (`money.md`; `ORG_CURRENCY` must be set; no `money[]`), a type the file
  names, `users.Member`. `?` optional, `[]` a list. A choice: `{ "choice": [...] }`, with
  `"optional": true` when optional.
- Args are single values. Input fields are single values or lists of them, never a named type. A
  lookup without `args` takes none.
- Limits, as an object: `{ "type": "text", "max": 120 }`, `{ "type": "text", "max": 2000,
  "optional": true }`, `{ "type": "id[]", "min": 1, "max": 50 }`, `{ "type": "integer", "min": 1 }`.
  `min`/`max` apply to `text` (characters once trimmed; `min` needs `max`), `integer`, `number` and
  lists (the count). Write optional once (`"text?"` or `"optional": true`); a list is never optional.
- A query's `sorts` (UPPER_CASE) need a `defaultSort` among them; with none it is in a fixed order
  and refuses `sortBy`. `defaultSortDirection`: `"ASC"` (when left out) or `"DESC"`, the order when
  no `sortDirection` is asked for. Newest first: `"sorts": ["CREATED", ...], "defaultSort":
  "CREATED", "defaultSortDirection": "DESC"`, the `CREATED` term on the view's `created_at`. `search: true` takes `search`. `pageSize`, `maxPageSize`: its page sizes
  (20 and 100 when left out).
- A command's `activity` line: `activity-log.md`.

What `make generate` writes, for the example below:

- Go: `LabelsRead`, `LabelsManage`, `Permissions` (an argument of `permissions()` in
  `cmd/server/modules.go`); `LabelsChanged`.
- `LabelRow`, `LabelCount`, `Added`: structs with `json` and `db` tags (`createdByName` is
  `created_by_name`). Optional is a pointer; a list is never `null` in JSON.
- `LabelsArgs{Colour *LabelsArgsColour}`, `LabelsArgsColourGray`...; `LabelsSort`, `LabelsSortName`,
  `LabelsSortColour` (the paginator's keys: `page.ListConfig[LabelsSort, LabelRow]`).
- `AddLabel{Name string; Colour AddLabelColour}`, `AddLabelColourGray`...: the checked input (text
  trimmed; an optional blank `nil`). Its checks call `problem.TextLength(s, least, most)`,
  `problem.Range(n, least, most)`, `problem.Email(s)`, `problem.Phone(s)`.
- `Handlers`: `Labels(ctx, db page.Querier, caller *authn.Principal, req page.Request, search string,
  args LabelsArgs) (page.Page[LabelRow], error)`; `LabelCount(ctx, db, caller) (LabelCount, error)`
  (no args parameter without args); `AddLabel(ctx, tx pgx.Tx, caller, in AddLabel) (Added, error)`.
  A command with an activity line adds `Now() time.Time`. Print them: `go doc ./internal/labels
  Handlers`.
- `Endpoints(h Handlers) []cqrs.Endpoint`, served by `cqrs.Mount(k, Endpoints(Service{Clock: now})...)`.
- TypeScript (`contract.gen.ts`): each type, `LabelsArgs`, `AddLabel`, `Queries`, `Commands`,
  `commandSchemas` (`addLabel: z.object({ name: text().max(40), colour: oneOf(["gray", "red"]) })`)
  and `contract`. A command input's choice is `string`; a row's and an arg's are unions.
- The runtime it builds: `cqrs.Query[A, R]`, `cqrs.Lookup[A, R]`, `cqrs.Command[I, O]` (each a
  `cqrs.Endpoint`; `Describe()` is a `cqrs.Description`: `Kind`, `Name`, `Permission`, `Events`,
  `In`, `Out`; `cqrs.Kind` is `cqrs.KindQuery`, `cqrs.KindLookup` or `cqrs.KindCommand`),
  `cqrs.Input[I]`, `cqrs.NoArgs`, `cqrs.Mount`, `cqrs.Module` (`Name`, `Migrations`, `Mount`),
  `cqrs.Answer[O]`, `cqrs.IdempotencyKey`.

HTTP:

- `GET /api/queries/<name>`: a query takes `pageIndex`, `pageSize`, `sortBy`, `sortDirection`,
  `search` and its args, and answers `page.Page[R]`; a lookup takes its args.
- `POST /api/commands/<name>` answers `{result, events}`. With `Idempotency-Key: <uuid>`, a repeat
  answers the stored answer (`Idempotent-Replayed: true`) and runs nothing; the same key from another
  caller or command is a `409`, a key that isn't a UUID a `400`. The surface runtime sends the key.
- Refusals before your code runs: a bad arg or unknown sort is a `400` on that parameter; a
  command's shape and limit problems are one `400`, all at once: `Must not be blank`, `Must not be
  empty`, `Must be one of gray, red`, `Is not in the expected format`, `Must be between 1 and 40
  characters`, `Must be at most 50`, `Must be a valid email address`.
- `make generate` refuses an unknown key, an unnamed type or an undeclared permission:
  `contract: <file>: <where>: <what to do>`.

## Example

A lookup with no args beside a query, `labelCount`:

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

```go
func (Service) LabelCount(ctx context.Context, db page.Querier, _ *authn.Principal) (LabelCount, error) {
	var c LabelCount
	err := db.QueryRow(ctx, `select count(*) from label`).Scan(&c.Count)
	return c, err
}
```

## Check

`make generate`, then `go build ./...`: the compiler names each handler missing or wrong. Go tests
through `rouxtest` (`feature.md` step 5): the permission (`403`), each limit and `Validate` rule
(`400` on the field), each service rule, each arg's refusal.

## Pitfalls

- A violation whose `Field` isn't the input's JSON member: the page can't place it and toasts it.
- A permission no role holds: start-up stops, naming the route.
- A contract edited without `make generate`: `rouxtest.Generated` fails, naming the stale file.
- A paginator's `DefaultPageSize` for a contract query: ignored; the contract's `pageSize` rules.

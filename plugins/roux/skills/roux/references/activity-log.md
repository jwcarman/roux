# The activity log

A record's history, or a feed across records: who did what, and when. The app says what happened as
a typed Go struct, in the transaction that makes the change; roux stores it with the actor and time,
and the browser shows it with `ActivityList`.

## Contents

- Rules — what to record and how
- The contract's activity line — a command's `activity` sentence
- Names (package `github.com/jwcarman/roux/activity`) — the Go and browser names
- Steps — a typed kind of change, recorded and shown
- Check — how to know it is done
- Pitfalls — what goes wrong, and the fix

## Rules

- **A sentence made of the command's input and result is the command's `activity` line in its
  contract** (`cqrs.md`); `make generate` writes the kind, registers it, and the command appends it
  after the handler succeeds. Only a sentence that needs what the service alone knows (a plan's
  old name) is a hand-written kind the service appends with `activity.Append`.
- Append in the transaction that makes the change (the `tx` a command's handler is given), after
  the change can no longer fail: the activity commits or rolls back with it.
- A history or a feed is a contract query with `"row": "activity.Entry"` and no `sorts` (a fixed
  order, newest first), never a hand-written route.
- Never rename a `Type()` once rows exist: stored rows keep the old code. A new meaning is a new
  type.
- Never put what must not be kept forever in its fields (a password, a token): rows are never
  updated.
- `Describe()` cannot read the request or the organization: text that depends on the locale (an
  amount) is formatted by the service and passed in as a field.
- Not for column-by-column change tracking.
- An activity page (across records) is `activity.Feed` with a scope, never SQL of your own on
  `roux_activity`. Whoever a feed filters by is the anchor or a `related` id when appended (an
  allowance entry is related to the kid). That is safe: roux's user history shows only its own
  `user.*` kinds, never the app's. Never name an app's kinds `user.*`.

## The contract's activity line

```json
"addItem": {
  "permission": "items.write", "emits": ["itemsChanged"],
  "input": { "title": "text", "assigneeIds": "id[]" }, "result": "Added",
  "activity": { "type": "item.added", "text": "Added {input.title}", "anchor": "result.id", "related": ["input.assigneeIds"] }
}
```

- `text`: the sentence; each `{input.<field>}` / `{result.<field>}` is a single value of the input
  or result. `anchor`: an `id` field of either; `related`: `id` or `id[]` fields.
- Generated: the kind `ItemAdded` (`Type()`, `Describe()`, registered), the append in the command's
  transaction stamped with `Handlers`' `Now() time.Time` (the service implements it from its
  clock), and the event `activityRecorded` among the command's emits.

## Names (package `github.com/jwcarman/roux/activity`)

- `activity.Activity`: a struct with `Type() string` (lower-case, dotted, ≤ 100 characters,
  `"plan.renamed"`) and `Describe() string` (≤ 500 characters). Its fields are stored as JSON: give
  them `json` tags.
- `activity.Register[A]()`, in an `init`: the kind's rows are described again from their stored
  fields when read, so a reworded `Describe()` shows on old rows; a row whose fields no longer
  decode keeps its stored sentence. Registering a type twice panics. A contract's kinds are
  registered for you.
- `activity.Append(ctx, tx, now, anchor, a, related...)`: one row; the actor is whoever is signed
  in (from `ctx`). `anchor` is the record's id, a bare `uuid.UUID` with no foreign key (the history
  outlives the record); `related` ids put it in their histories too. A mistake in the code (no
  anchor, not a struct, a bad type, a blank description) is an error, answered `500`.
- `activity.History(ctx, db, names, id, req)` → `page.Page[activity.Entry]`, newest first, anchored
  or related. `activity.Entry` is `{ id, occurredAt, type, description, actorId, actorName,
  details }`.
- `activity.Feed(ctx, db, names, req, scope)` → the same page, across records. `scope` is
  `activity.Everything()` or `activity.About(ids...)` (anchored to or related to any); `activity.Scope{}`
  never set, `About()` with no ids, or an empty id is an error, never everything.
  `.Kinds(kinds...)` narrows a scope to the app's kinds: a kind is a type or any part of one up to a
  dot (`"allowance"` is `allowance.*`, not `allowances.*`; `"allowance.recorded"` is that type).
  Without it the feed has every kind, roux's `user.*` too. The feed's query picks the scope by
  permission:

  ```json
  "allowanceActivity": { "permission": "allowances.read", "dependsOn": ["allowancesChanged"], "row": "activity.Entry" }
  ```

  ```go
  func (s Service) AllowanceActivity(ctx context.Context, db page.Querier, me *authn.Principal, req page.Request) (page.Page[activity.Entry], error) {
  	scope := activity.Everything().Kinds("allowance")
  	if !me.Has(AllowancesManage) {
  		scope = activity.About(me.IdentityID).Kinds("allowance") // a kid: only what concerns them
  	}
  	return activity.Feed(ctx, db, s.Names, req, scope)
  }
  ```
- `activity.Names` (`func(ctx, ids) (map[uuid.UUID]string, error)`): pass
  `users.Service{Pool: pool}.Names`. `activity.Unknown` ("Unknown"), `activity.System` ("System").
- Table `roux_activity`, from roux's migrations; each `rouxtest.New` starts empty.
- Browser, `@jwcarman/roux-web/activity`: `Activity`, `activityQuery(key, url, params?)` (a
  history's or a feed's query: `"queries/planHistory"`, `{ id }`), `ActivityList`
  (`ActivityListProps`: `aria-label`, `query`, `emptyText?`, `now?`). `formatRelativeTime(iso, now?)`
  is in `/dates`.

## Steps

1. The kind, beside the service:

   ```go
   // PlanRenamed is a plan given a new name.
   type PlanRenamed struct {
   	From string `json:"from"`
   	To   string `json:"to"`
   }

   func (PlanRenamed) Type() string       { return "plan.renamed" }
   func (a PlanRenamed) Describe() string { return "Renamed from " + a.From + " to " + a.To }
   ```
2. Append it in the command's transaction, the `tx` its handler is given:

   ```go
   func (s Service) rename(ctx context.Context, tx pgx.Tx, id uuid.UUID, name string) error {
   	var before string
   	if err := tx.QueryRow(ctx, `select name from plan where id = $1 for update`, id).Scan(&before); err != nil {
   		return err
   	}
   	if _, err := tx.Exec(ctx, `update plan set name = $2, version = version + 1 where id = $1`, id, name); err != nil {
   		return err
   	}
   	return activity.Append(ctx, tx, s.Clock(), id, PlanRenamed{From: before, To: name})
   }
   ```
3. The history, a query with the record's read permission, refreshed by what changes the record:

   ```json
   "planHistory": { "permission": "plans.read", "dependsOn": ["plansChanged"], "args": { "id": "id" }, "row": "activity.Entry" }
   ```

   ```go
   func (s Service) PlanHistory(ctx context.Context, db page.Querier, _ *authn.Principal, req page.Request, args PlanHistoryArgs) (page.Page[activity.Entry], error) {
   	return s.history(ctx, db, args.ID, req) // 404 for an unknown plan, then activity.History
   }
   ```

   with `s.history` calling `activity.History(ctx, db, s.Names, id, req)` after it checked the plan
   exists, and the module building the service with `Names: users.Service{Pool: k.Pool}.Names`.
4. Query key under the record: `activities: (id: string) => [...queryKeys.plans.detail(id), "activities"] as const`.
5. Module: `export const planHistory = (id: string) => activityQuery(queryKeys.plans.activities(id), "queries/planHistory", { id });`
   (a feed: `export const allowanceActivity = activityQuery(queryKeys.activity.all(), "queries/allowanceActivity");`)
6. Page: `<ActivityList aria-label="History" query={planHistory(plan.id)} />`.

## Check

Go test: after the change, `GET /api/queries/planHistory?id=...` has the entry's `type` and
`description`, and `actorName` is the person's name; an unknown id is 404. Vitest: answer with
`pageOf([...])`; pass `now` for stable "3 days ago" text.

## Pitfalls

- A history showing something only some may see (an amount) needs that permission on its query.
- `activity.Append` with the pool instead of the transaction: the activity stays if the change rolls
  back.
- Turning `details` back into the app's structs: old rows have old shapes.
- `Names` left nil: every actor reads "Unknown".

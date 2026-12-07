# A surface declares its route params

Status: draft for James's approval (2026-12-07). Asked for by Fabio's session
(`fabio/docs/superpowers/specs/2026-12-07-roux-route-param-request.md`). Ships in 0.22.0.

## Intent

A record page's surface can't say whose record it shows. On `/clients/$clientId`, the tie between
the page's lists and commands and the route's client lives only in the binding: `param("clientId")`
in a query's args, and `route.clientId` in a command's `build(context, route)`. `roux requires` reads
only the surface, so it never lists `clientId`. Fabio's designer draws surfaces before any contract
or binding exists, and the contract step works from `requires --json`. So a client's dogs come out as
a `dogs` query with no client arg, and every client's page lists every dog. The preview can't show
it; it surfaces late, in the binding or an acceptance test.

The surface becomes the whole page: it declares the route params it reads and passes them on to its
queries and commands like any other path. roux refuses a record page that ignores its record.

## Goals

- A surface declares each route param it reads, and passes it to queries and commands by path.
- `requires` lists a param-fed arg on its query and a param-fed field on its command.
- A record page whose surface ignores its route's param fails loudly, naming the fix.
- The binding for a record page is mechanical: `roux new surface` writes it from the surface.

## Non-goals

- A check that every query on a record page takes the param. A dropdown's choices or a global
  lookup on a record page are legitimate, and an opt-out would be a second way. `requires` makes
  the gap visible instead (below).
- Literal values in a query's declared args. Paths only; no one needs a literal yet.
- Params from anywhere but the route (search params are already `{"url"}`).

## Approaches

1. **A seventh data source, `{"param": name}`, and paths as query args (chosen).** The id is a
   declared key like any other, so the existing path checks, `requires` and the command context
   all handle it with no special case.
2. Keep the param in the binding and have `requires` read bindings. Rejected: in Fabio's flow the
   binding doesn't exist yet when `requires` runs, and the surface stops being the whole page.
3. A route-level declaration in app.json. Rejected: app.json describes navigation, not what a page
   reads; and a param-fed arg would still be invisible on the surface.

## The design

### The surface

```json
"data": {
  "clientId": { "param": "clientId" },
  "client":   { "query": "client", "args": { "id": "/clientId" } },
  "dogs":     { "query": "dogs",   "args": { "clientId": "/clientId" } },
  "dogsArgs": { "argsOf": "dogs" },
  "draft":    { "sends": "addDog" }
}
```

```json
"context": { "clientId": { "@path": "/clientId" }, "name": { "@path": "/draft/name" } }
```

- **`{"param": name}`** is the route's `$name`: text, read-only, filled from the route. No input
  may bind it two ways (the existing `readTwoWays` check covers it).
- **`args` on a `{"query"}` source** maps each of the query's own args to a path the surface
  declares. A paged query's page args stay under its `{"argsOf"}` key; `args` holds the rest.
  `args` names any declared path (a param, a local, a draft's field).
- A command sends a param like any declared path, in its context.

### The two errors (`check` and `requires`)

1. **`paramNotDeclared`: a route's `$param` the surface doesn't declare.** On
   `/clients/$clientId`, a surface without `{"param": "clientId"}` is refused: "the route
   /clients/$clientId has $clientId, which client.surface.json doesn't declare: add
   `"clientId": {"param": "clientId"}` to its data, and pass /clientId to the queries and commands
   that belong to the client". The route is the route file that renders the surface (the
   `*.surface.json` it imports, and its `createFileRoute` path). Before a route renders the
   surface (design first), there's nothing to check.
2. **`paramUnused`: a declared param nothing reads.** No query's `args`, no command's context and
   no component binds `/clientId`: "client.surface.json declares the param clientId, which nothing
   reads: pass /clientId in a query's args (`"args": {"clientId": "/clientId"}`) or a command's
   context". Its fix list names the surface's queries and commands.

A surface declaring a param its route lacks: `paramNotInRoute` from `check`, once a route renders
the surface. Before then, `requires` lists the param as one the route must have. At render, a route
without the param is still refused, naming the fix, as today.

The two errors together mean a record page can't ignore its record. What they don't catch: the
lookup takes `/clientId` but `dogs` doesn't. For that, `requires` shows each surface's params beside
its requirements:

```
customers/client.surface.json (params clientId)
query dogs (not declared): args clientId (text); data/*/breed (text), ...; sorts NAME
lookup client (not declared): args id (text); email (text), name (text), phone (text)
command addDog (not declared): clientId (text), breed (text), name (text), size (text)
```

A query with no args on a page with params reads `args (none)`, so the gap is in the exact list the
contract step works from. `--json` carries the same: `params` per surface, `args` per query.

### The binding

- A `{"param"}` key is bound with `param(name)`: `clientId: param("clientId")`.
- A query's args read paths: `query("dogs", { clientId: d.clientId, pageIndex: d.dogsArgs.pageIndex, ... })`.
  `param()` is no longer an arg value; it fills a data key, and the args read that key.
- A binding whose query args don't read the paths its surface declares is refused at render (the
  route test every route has runs it), naming the arg and the path.
- **`build(context, route)` becomes `build(context)`.** The route's params reach a command through
  its context, declared on the surface. One way.
- `roux new surface` writes the param key, the args and the commands' context from the surface.

### Migration

Nothing on roux is live. Roux The Day, Northside and the template move to declared params in the
same release; every `route.x` in a `build` becomes a context path. The upgrading section lists the
change for apps that exist.

## Left to the plan

- Where each check lives (roux-web's surface check or Go's `check`), following where the
  neighbouring checks live.
- The exact `--json` shape for `params` and `args`, matching `requires`' existing JSON.
- The guides (surfaces, a2ui-catalog, tables-and-paging) and the skill's cards change together.

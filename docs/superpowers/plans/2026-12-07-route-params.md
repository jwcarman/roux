# Route Params on the Surface Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A surface declares the route params it reads (`{"param": name}`) and passes them to queries (`args`) and commands (context) by path; roux checks, reports and binds them.

**Architecture:** roux-web's surface data block gains a seventh source and a query's `args`; the surface checks (roux-surface-types, which `roux check` and `roux requires` run) gain the param errors and find each surface's route from the route files; the runtime fills a param key from the route and `build` loses its `route` argument. Go's `requires` prints the new report parts; `roux new surface --lookup` writes the declared form. Examples, guides and the skill move over.

**Tech Stack:** TypeScript (roux-web, vitest, Stryker), Go (cmd/roux, internal/scaffold).

**Spec:** `docs/superpowers/specs/2026-12-07-route-params-design.md`

## Global Constraints

- Name: `param`, everywhere (data source `{"param": "clientId"}`, bind tool `param("clientId")`).
- Query `args` values are paths only (`"/clientId"`), no literals.
- `build(context, route)` becomes `build(context)`; nothing reads `route` in a command.
- Error codes: `paramNotDeclared`, `paramUnused`, `paramNotInRoute`; plus `argUnnamedPath` (an args path data does not name) and `unknownArg` (an arg the query's contract doesn't take; a contract code, `check` only).
- Every message names the cause and the fix. No `//nolint`, no `eslint-disable`, no star imports, no license headers.
- roux-web mutation stays at 100. Tests deterministic.

## Review Focus

- A surface rendered by two routes (only one has the param): `paramNotDeclared`/`paramNotInRoute` judge each route separately.
- A route file under a pathless layout (`/_signedIn/clients/$clientId`): params read from `$` segments; the shown route drops `_layout` segments.
- A param key also bound by an input's value: the runtime refills it from the route each render, so typing can't change it (test in Task 3).
- A paged query with both `args` and an `argsOf` key: page args stay unchecked; declared args must match; an undeclared non-page arg in the binding is refused.
- A surface with params but none of its queries takes one: no error, `requires` shows `takes nothing from the page's $clientId` on each.

---

### Task 1: The data block — `{"param"}`, query `args`, their checks and types

**Files:**
- Modify: `web/roux-web/src/a2ui/surfaceData.ts` (DataSource, KINDS, sourceOf, checkData, unnamedPaths)
- Modify: `web/roux-web/src/a2ui/surfaceContracts.ts` (checkContracts: `unknownArg`; sourcesType)
- Modify: `web/roux-web/src/a2ui/surfaceTypes.ts` (deriveOwn: every param key typed text in data)
- Modify: `web/roux-web/src/a2ui/surfaceRequires.ts` (CONTRACT_CODES gains `unknownArg`)
- Test: `surfaceData.test.ts`, `surfaceTypes.test.ts`

**Interfaces:**
- Produces: `DataSource` adds `{ param: string }` and `{ query: string; args?: Record<string, string> }`; `argsOfSource(source): Record<string,string>`; `paramsOf(sources): string[]` (param keys' names in data order); `readersOf(surface): Set<string>` (top-level keys read by components, contexts, or args).

- [ ] Tests (RED): `sourceOf({param:"clientId"})` is a source; `sourceOf({query:"dogs", args:{clientId:"/clientId"}})` is; `{query:"dogs", args:{clientId:"x"}}` (not a path) and `{query:"dogs", args:{}}`-plus-a-third-key are not (`dataKind`, whose message now lists `{"param": "<name>"}` and `"args"`). `checkData` gives `paramUnused` for a param nothing reads, message: `client's data "clientId" is the route's $clientId, which nothing reads: pass /clientId in a query's args ({"query": "dogs", "args": {"clientId": "/clientId"}}) or a command's context ({"@path": "/clientId"})`; none when an arg, a context or a component reads it. `argUnnamedPath` for `args: {clientId: "/nope"}`. `unknownArg` (via surfaceTypes with contracts) for an arg the query's contract args lack, listing the args it takes. Generated types: a param key is `string` in `data` and `{ param: "clientId" }` in `sources`, even when only an arg reads it.
- [ ] Implement; run `npx vitest run src/a2ui` → green.
- [ ] Commit "roux-web: a surface's data declares route params and a query's args".

### Task 2: Requires and the route checks

**Files:**
- Modify: `web/roux-web/src/a2ui/surfaceRequires.ts` (declared args → the query's `args` requirement; `untakenParams`)
- Modify: `web/roux-web/src/a2ui/surfaceTypesCli.ts` (route discovery; `paramNotDeclared`, `paramNotInRoute` in `--json` and `--requires`; `surfaces` in the requires report)
- Create: `web/roux-web/src/a2ui/surfaceRoutes.ts` (`routesOf(io): Map<surfaceFile, RouteOf[]>`)
- Test: `surfaceRequires.test.ts`, `surfaceTypesCli.test.ts`, `surfaceRoutes.test.ts`

**Interfaces:**
- Produces: `Requirement.untakenParams?: string[]` (query/lookup only); requires JSON `surfaces: {file: string; params: string[]; routes: string[]}[]` (routes as shown, e.g. `/clients/$clientId`); `RouteOf = { file: string; path: string; params: string[] }`.

- [ ] Tests (RED): a declared arg adds a field to `args <query>` with types `["text"]` for a param path, else the kinds the data reads at the path. On a surface with params, a query/lookup none of whose declared args reads a param gets `untakenParams: ["clientId"]` (merged across files as a sorted union). `routesOf` reads `src/routes/**/*.tsx` (not `.test.tsx`, not `-` prefixed), the `createFileRoute("…")` path and each `./…surface.json` import resolved against the route file; params are the `$x` segments; the shown path drops `_x` segments. `paramNotDeclared` (file = the surface): `the route /clients/$clientId (routes/_signedIn/clients/$clientId.tsx) has $clientId, which client.surface.json doesn't declare: add "clientId": {"param": "clientId"} to its data, and pass /clientId to the queries and commands that belong to it`. `paramNotInRoute`: `client.surface.json declares the param clientId, but the route /clients (routes/…) that renders it has no $clientId: render it on a route with $clientId, or drop the param`. A surface no route renders: neither.
- [ ] Implement; `npx vitest run src/a2ui` → green.
- [ ] Commit "roux-web: requires lists declared args and untaken params; route params checked against the routes".

### Task 3: The runtime — `param` fills a data key, args read paths, `build(context)`

**Files:**
- Modify: `web/roux-web/src/surface/bind.ts` (ParamSource; SourceFor; ArgValue drops RouteParam; Arg drops `{param}`; CommandBinding/CommandWiring/Tools.command build `(context)`)
- Modify: `web/roux-web/src/surface/Surface.tsx` (param keys from the route each render; missing param refused; binding args checked against declared args; routeOf removed)
- Modify: `web/roux-web/src/surface/forms.ts` (build signature)
- Test: `bind.test-d.ts`, `Surface.test.tsx` (and every test that passes `route`)

**Interfaces:**
- Produces: `Tools.param(name): ParamSource<string>` used as a data entry; `Wiring.params: {path: string; param: string}[]`; `command(name, build: (context) => Input, then?)`.

- [ ] Tests (RED): a `{param}` key reads the route's value and a query arg `d.clientId` sends it; a route lacking it throws `The surface reads the route's $clientId, but this page's route has none: render the surface on a route whose path has $clientId (as /things/$clientId), or drop the param from its data.`; an input bound to the key can't change it (refilled from the route); a binding whose `dogs` args don't read `/clientId` as declared throws naming the arg, the path and the fix; an undeclared non-page arg throws (`declare it in the surface's data: "args": {"x": "/path"}`); type tests: `param()` is refused as an arg value, a `{param}` key needs `param()`, `build` takes one argument.
- [ ] Implement; `npm run typecheck && npx vitest run` → green.
- [ ] Commit "roux-web: route params bound as data; a command's build takes only its context".

### Task 4: Go — requires output and `roux new surface`

**Files:**
- Modify: `cmd/roux/requires.go` (+ test): `requirement.UntakenParams`, `surfaceRequires.Surfaces`; text adds `; takes nothing from the page's $clientId` and, for a surface with params and no route, `<file>: its route must have $clientId (no route renders it yet)`.
- Modify: `internal/scaffold/record.go` (+ golden `record/*`): the surface declares `"<param>": {"param": "<param>"}`, the lookup `"args": {"<arg>": "/<param>"}`, the edit event context `"id": {"@path": "/<param>"}`; binding `<param>: param("<param>")`, `query("<lookup>", { <arg>: d.<param> })`, `command("<edit>", (<x>) => <x>, …)`.
- Modify: `internal/scaffold/read.go` (`dataKey`): a kept list surface with a `{param}` key is refused: `binds /%s, the route's $%s: a list page's route has no params; draw the record's page (roux new surface --lookup)`.
- [ ] Tests RED → implement → `go test ./... && go test ./internal/scaffold/ -update` then review goldens; `make check` green.
- [ ] Commit "roux requires and new surface speak declared route params".

### Task 5: Examples, template, recipe, docs, skill

**Files:** plumbing and Roux The Day bindings and surfaces with params (customer, customerEstimate, estimate, customerInvoice, invoice, job, myJob, item); `app/app.go` comment; guides (surfaces, a2ui-catalog, features, shell, tables-and-paging); skill references (surfaces, a2ui-catalog, email); CHANGELOG `[Unreleased]`; upgrading "0.21.1 to 0.22.0" in both.
- [ ] Each record surface declares its params and args; each `route.x` becomes a context path; bindings use `d.<param>`. Front-end gates per app and route tests green.
- [ ] `node plugins/roux/scripts/check-guides.mjs`, `check-structure.mjs`, `bash plugins/roux/scripts/check-recipe.sh`, `make docs` green.
- [ ] Commit "Examples, guides and the skill: route params on the surface".

### Task 6: Gates and push

- [ ] `make check`; web `format:check lint typecheck coverage build mutate`; template and Roux The Day front ends; plumbing. Push to main. Release 0.22.0 waits for James.

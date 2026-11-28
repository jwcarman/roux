# Telemetry

Usage telemetry is free: every `cqrs` query, lookup and command is counted and tagged. Never add
spans, attributes or counters per feature. The full text is `docs/guides/telemetry.md`.

## Rules

- The app exports OTLP to an OpenTelemetry Collector named by `OTEL_EXPORTER_OTLP_ENDPOINT`. Unset, it
  exports nothing. Never export from the app to a backend directly.
- A tag on everything the app sends (`solution.id`) is a resource attribute: set it at the collector
  (a `resource` processor, `action: upsert`) or with `OTEL_RESOURCE_ATTRIBUTES=solution.id=...`.
- Never put a value, an id, a search or a message in telemetry: names only. Pass SQL values as `$1`
  arguments (database spans carry the statement, never its arguments).

## What roux records

`app.Kit.HandleOperation` (which `cqrs` mounts every endpoint with) counts `roux.operations` (unit
`{operation}`) and tags the request's span. `app.Operation` is the `Kind` and `Name` it records.

| Attribute | Value |
| --- | --- |
| `roux.kind` | `query` (a lookup too), `command` |
| `roux.name` | the endpoint's `Name` |
| `roux.outcome` | `done`, `refused` (4xx), `denied` (401/403), `failed` (5xx) |
| `roux.role` | the caller's roles, sorted, comma-joined; `none`, `anonymous` |
| `roux.page` | the page's route pattern (`/customers/$customerId`), from roux-web; `unknown` |
| `roux.refusal.fields` | when refused: the fields named (span: a list; metric: `email,phone`) |
| `roux.page.index`, `roux.sort.by` | a paged query's span only |

`roux.page` comes with every request roux-web's API client sends (the `baggage` header, which
`AppShell` fills from the router): never send requests around the client, or they lose their page.

Duration is `http.server.request.duration` by `http.route` (one route per endpoint). The roles come
from `authn.Principal.Roles`.

## Setting it up

| Where | What |
| --- | --- |
| `compose.yaml` app service | passes `OTEL_EXPORTER_OTLP_ENDPOINT` and `OTEL_RESOURCE_ATTRIBUTES` through |
| `docker compose --profile otel up -d` | a local collector and Grafana (<http://localhost:3000>) |
| `make up` | `OTEL_EXPORTER_OTLP_ENDPOINT=http://otel-collector:4318 make up` |
| `go run ./cmd/server` | `OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318` |
| a test | `app.Kit.MeterProvider`: a provider with a manual reader (nil: the global one) |

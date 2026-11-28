# Telemetry

A roux app sends its traces, metrics and logs over OTLP to an OpenTelemetry Collector, and the
collector forwards them wherever you keep telemetry. The app never talks to a backend itself: what
gets sampled, redacted, tagged or dropped is the collector's job, and changing it touches no code.

Every query and command is counted, and tagged with what the person was doing, with nothing to write
per feature. You get it by building features with `cqrs`.

## Turning it on

`telemetry.Setup` (which `app.Run` calls) reads the standard `OTEL_*` variables:

| Variable | What it does |
| --- | --- |
| `OTEL_EXPORTER_OTLP_ENDPOINT` | The collector, such as `http://otel-collector:4318`. Unset, the app exports nothing. |
| `OTEL_RESOURCE_ATTRIBUTES` | Tags on everything the app sends: `solution.id=acme-crm,deployment.environment=prod`. |
| `OTEL_SERVICE_NAME` | The service's name, if not the app's own. |
| `OTEL_TRACES_SAMPLER`, `OTEL_TRACES_SAMPLER_ARG` | How many traces are kept. Metrics are never sampled. |
| `OTEL_LOGS_EXPORTER=none` | Logs to stdout only, when the platform already collects stdout. |

`compose.yaml` passes the endpoint and the resource attributes through to the app container that
`make up` runs. `docker compose --profile otel up -d` starts a local collector, with Grafana behind it
at <http://localhost:3000>. Point the app at it with
`OTEL_EXPORTER_OTLP_ENDPOINT=http://otel-collector:4318 make up`, or with
`OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318` for `go run ./cmd/server`.

## Tagging everything an app sends

A tag every span, metric point and log line should carry, such as the solution the app belongs to, is
a resource attribute. Set it in one of two places:

- **At the collector** (best when a collector serves one solution): a `resource` processor adds it to
  everything passing through, from every service, and the apps are told nothing.

  ```yaml
  processors:
    resource:
      attributes:
        - key: solution.id
          value: acme-crm
          action: upsert
  ```

  List `resource` in each pipeline's `processors`.
- **On the app**: `OTEL_RESOURCE_ATTRIBUTES=solution.id=acme-crm`.

## What every query and command records

`cqrs` mounts each query, lookup and command with `app.Kit.HandleOperation`, naming it with an
`app.Operation` (its `Kind` and `Name`). It counts the operation
in the `roux.operations` metric and tags the request's server span. Both get:

| Attribute | Value |
| --- | --- |
| `roux.kind` | `query` (a lookup too) or `command` |
| `roux.name` | The query's or command's name: `customers`, `addCustomer` |
| `roux.outcome` | `done`; `refused` (a 4xx the app chose, such as invalid input); `denied` (not signed in, or without the permission); `failed` (a 5xx) |
| `roux.role` | The caller's roles, sorted and joined with commas (`ADMIN,MEMBER`); `none` for no role, `anonymous` when not signed in |
| `roux.page` | The page the person was on, as its route pattern (`/customers/$customerId`), never its URL; `unknown` when none was named |
| `roux.refusal.fields` | When refused, the fields the refusal named. The span has a list; the metric has them sorted and joined (`email,phone`) |

A paged query's span also gets `roux.page.index` and `roux.sort.by` (one of the query's `Sort` names).
Together they show whether people page and sort at all.

### The page a request came from

roux-web's API client sends every request with the W3C `baggage` header's `roux.page` member: the
route pattern of the page on screen, which `AppShell` reads from the app's router. The pattern, not
the URL, because the URL carries ids and searches. It also means every customer's page counts as
one page, so the count stays small and the same page has the same name on every request. The server
reads only that member, records it only when it looks like a route pattern (a `/` path of at most 128
of `A-Z a-z 0-9 / $ _ . ~ { } -`), and records anything else as `unknown`. It ignores the rest of the
baggage and passes none of it on.

`roux.operations` (unit `{operation}`) is a plain count, one per call, so read usage from it, not from
spans: spans may be sampled. How long operations take is OpenTelemetry's
`http.server.request.duration`, by `http.route`. Each query and command is its own route
(`GET /api/queries/customers`), so it is already per operation.

### What never leaves the app

Only names: of operations, fields and roles. Never a value, a record's id, a search, or a refusal's
message, since a message may quote what was typed ("555-0100 is not a phone number"). A customer's
phone number never reaches the collector.

Database spans name the SQL statement, never its arguments: roux does not turn on the database
tracer's parameter recording. roux's list queries take literal SQL only (`page.Where`, `page.By`), so
a value is always an argument. For SQL you write yourself, pass values as `$1` arguments. A value
formatted into the statement would be in the span.

## Tests

`app.Kit.MeterProvider` takes the meter provider `roux.operations` is counted with. A test hands it
one with a manual reader and reads the counts. Left nil, it is OpenTelemetry's global provider, which
`telemetry.Setup` sets.

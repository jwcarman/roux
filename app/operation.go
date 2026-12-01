package app

import (
	"context"
	"errors"
	"net/http"
	"regexp"
	"slices"
	"strings"

	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/baggage"
	"go.opentelemetry.io/otel/metric"
	"go.opentelemetry.io/otel/trace"

	"github.com/jwcarman/roux/api"
	"github.com/jwcarman/roux/authn"
	"github.com/jwcarman/roux/problem"
)

// Operation is a query or command as telemetry names it: roux.kind and roux.name.
type Operation struct {
	// Kind is "query" (a lookup too) or "command".
	Kind string
	// Name is the query's or command's name: "customers", "addCustomer".
	Name string
}

// The outcomes an operation is counted under (roux.outcome).
const (
	// outcomeDone is an operation that answered.
	outcomeDone = "done"
	// outcomeRefused is one the app turned down with a 4xx: invalid input, a conflict.
	outcomeRefused = "refused"
	// outcomeDenied is one the caller may not run: not signed in, or without the permission.
	outcomeDenied = "denied"
	// outcomeFailed is one that broke: a 5xx.
	outcomeFailed = "failed"
)

// HandleOperation is Handle for a query or command: guarded the same way, and counted in
// roux.operations and tagged on the request's span with its kind, name, outcome, the caller's
// roles and, when refused, the fields the refusal named. cqrs mounts every query and command with
// it, so an app's features never call it.
//
// Only names leave the app this way: operation, field and role names, never a value, an id or a
// message (a message may quote what was typed).
func (k *Kit) HandleOperation(op Operation, pattern, permission string, fn api.HandlerFunc) {
	k.guard(pattern, permission)
	k.Mux.HandleGuarded(pattern, k.counter().around(op, k.Host, k.Host.Guard(permission, callerOf(fn))))
}

// HandlePublicOperation is HandleOperation for an operation anybody may call, signed in or not: an
// emailed link's (cqrs.LinkLookup, cqrs.LinkCommand), which opens its link itself. CSRF-checked and
// counted like every operation.
func (k *Kit) HandlePublicOperation(op Operation, pattern string, fn api.HandlerFunc) {
	k.Mux.HandleGuarded(pattern, k.counter().around(op, k.Host, k.Host.Open(callerOf(fn))))
}

// operations counts every operation; its attributes are names from a short fixed list, so the
// count stays cheap to keep and to read.
type operations struct{ count metric.Int64Counter }

// counter makes the roux.operations counter on first use, from MeterProvider or else
// OpenTelemetry's global provider (which telemetry.Setup sets, before or after).
func (k *Kit) counter() *operations {
	if k.operations == nil {
		mp := k.MeterProvider
		if mp == nil {
			mp = otel.GetMeterProvider()
		}
		count, err := mp.Meter("github.com/jwcarman/roux").Int64Counter("roux.operations",
			metric.WithUnit("{operation}"),
			metric.WithDescription("Queries and commands run, by kind, name, outcome, role and refused fields"))
		if err != nil {
			// The SDK refuses only an invalid name or unit, and these are constants.
			panic(err)
		}
		k.operations = &operations{count: count}
	}
	return k.operations
}

// caller is where the guarded handler leaves who called: the guard puts the principal on the
// request it passes in, which the code around the guard never sees.
type caller struct {
	signedIn bool
	roles    []string
}

type callerKey struct{}

// callerOf notes the principal's roles before running fn.
func callerOf(fn api.HandlerFunc) api.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) error {
		if c, ok := r.Context().Value(callerKey{}).(*caller); ok {
			if p := authn.PrincipalFrom(r.Context()); p != nil {
				c.signedIn, c.roles = true, p.Roles
			}
		}
		return fn(w, r)
	}
}

// around runs the guarded handler and records what came of it.
func (o *operations) around(op Operation, host *authn.Host, guarded api.HandlerFunc) api.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) error {
		c := &caller{}
		err := guarded(w, r.WithContext(context.WithValue(r.Context(), callerKey{}, c)))
		outcome, fields := outcomeOf(err)
		if outcome == outcomeDenied && !c.signedIn {
			// The guard refused before the handler ran: ask who it was. Only a denial pays for this.
			if p, perr := host.PrincipalOf(r); perr == nil && p != nil {
				c.signedIn, c.roles = true, p.Roles
			}
		}
		o.record(r.Context(), op, outcome, roleOf(c), pageOf(r), fields)
		return err
	}
}

// record tags the request's span and counts the operation.
func (o *operations) record(ctx context.Context, op Operation, outcome, role, page string, fields []string) {
	attrs := []attribute.KeyValue{
		attribute.String("roux.kind", op.Kind),
		attribute.String("roux.name", op.Name),
		attribute.String("roux.outcome", outcome),
		attribute.String("roux.role", role),
		attribute.String("roux.page", page),
	}
	span := trace.SpanFromContext(ctx)
	span.SetAttributes(attrs...)
	if len(fields) > 0 {
		span.SetAttributes(attribute.StringSlice("roux.refusal.fields", fields))
		attrs = append(attrs, attribute.String("roux.refusal.fields", strings.Join(fields, ",")))
	}
	o.count.Add(ctx, 1, metric.WithAttributes(attrs...))
}

// roleAnonymous is roux.role for a caller who is not signed in; roleNone, for one holding no role.
const (
	roleAnonymous = "anonymous"
	roleNone      = "none"
)

// roleOf is roux.role: the caller's roles' names, sorted, joined with commas.
func roleOf(c *caller) string {
	switch {
	case !c.signedIn:
		return roleAnonymous
	case len(c.roles) == 0:
		return roleNone
	}
	return strings.Join(c.roles, ",")
}

// pageUnknown is roux.page for a request that names no page, or names one in a shape no route has.
const pageUnknown = "unknown"

// routePattern is the shape of a route's pattern (/customers/$customerId, /files/$, /{-$lang}/about):
// what the browser sends in the baggage member roux.page. Anyone may send anything there, so only
// this shape is recorded: a URL with a query, a long value or anything else could carry data, and
// would add a new value to roux.operations with every request.
var routePattern = regexp.MustCompile(`^/[A-Za-z0-9/$_.~{}-]{0,127}$`)

// pageOf is the page the request came from, as roux-web names it: the W3C baggage member
// roux.page. Only that member is read; the rest of the baggage is ignored, and none is passed on.
func pageOf(r *http.Request) string {
	b, err := baggage.Parse(r.Header.Get("baggage"))
	if err != nil {
		return pageUnknown
	}
	if page := b.Member("roux.page").Value(); routePattern.MatchString(page) {
		return page
	}
	return pageUnknown
}

// outcomeOf sorts a handler's error into an outcome, with the fields a refusal named (sorted,
// each once).
func outcomeOf(err error) (string, []string) {
	if err == nil {
		return outcomeDone, nil
	}
	var p *problem.Problem
	if !errors.As(err, &p) || p.Status >= http.StatusInternalServerError {
		return outcomeFailed, nil
	}
	if p.Status == http.StatusUnauthorized || p.Status == http.StatusForbidden {
		return outcomeDenied, nil
	}
	var fields []string
	for _, v := range p.Errors {
		fields = append(fields, v.Field)
	}
	slices.Sort(fields)
	return outcomeRefused, slices.Compact(fields)
}

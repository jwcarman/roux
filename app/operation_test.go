package app_test

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	"github.com/google/uuid"
	"go.opentelemetry.io/otel/attribute"
	sdkmetric "go.opentelemetry.io/otel/sdk/metric"
	"go.opentelemetry.io/otel/sdk/metric/metricdata"
	sdktrace "go.opentelemetry.io/otel/sdk/trace"
	"go.opentelemetry.io/otel/sdk/trace/tracetest"

	"github.com/jwcarman/roux/api"
	"github.com/jwcarman/roux/app"
	"github.com/jwcarman/roux/authn/authntest"
	"github.com/jwcarman/roux/authz"
	"github.com/jwcarman/roux/problem"
)

// counted serves operations on a kit whose spans and roux.operations the test reads.
type counted struct {
	env     *authntest.Env
	metrics *sdkmetric.ManualReader
	spans   *tracetest.SpanRecorder
}

func operations(t *testing.T) *counted {
	env := authntest.New(t, "app_operations")
	c := &counted{env: env, metrics: sdkmetric.NewManualReader(), spans: tracetest.NewSpanRecorder()}
	k := &app.Kit{Mux: env.Mux, Host: env.Host, MeterProvider: sdkmetric.NewMeterProvider(sdkmetric.WithReader(c.metrics))}
	op := func(kind, name string) app.Operation { return app.Operation{Kind: kind, Name: name} }
	k.HandleOperation(op("query", "notes"), "GET /api/queries/notes", "notes.read",
		func(w http.ResponseWriter, _ *http.Request) error { return api.JSON(w, http.StatusOK, []string{}) })
	k.HandleOperation(op("command", "addNote"), "POST /api/commands/addNote", "notes.write",
		func(http.ResponseWriter, *http.Request) error {
			// The messages quote what was typed: none of it may reach telemetry.
			return problem.Validation(
				problem.Violation{Field: "title", Message: "555-0100 is not a title"},
				problem.Violation{Field: "day", Message: "is required"},
				problem.Violation{Field: "title", Message: "is too long"})
		})
	k.HandleOperation(op("command", "breakNote"), "POST /api/commands/breakNote", "notes.write",
		func(http.ResponseWriter, *http.Request) error { return errors.New("the database went away") })
	// Every request has a server span, as telemetry.HTTP gives it.
	tracer := sdktrace.NewTracerProvider(sdktrace.WithSpanProcessor(c.spans)).Tracer("test")
	env.Server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		ctx, span := tracer.Start(r.Context(), r.URL.Path)
		defer span.End()
		env.Mux.ServeHTTP(w, r.WithContext(ctx))
	}))
	t.Cleanup(env.Server.Close)
	return c
}

// role makes a role holding the permissions, and an identity holding it.
func (c *counted) role(t *testing.T, name string, permissions ...string) uuid.UUID {
	t.Helper()
	ctx := context.Background()
	id := c.env.Identity()
	roleID := uuid.New()
	if _, err := c.env.Pool.Exec(ctx, `insert into roux_role (id, name) values ($1, $2)`, roleID, name); err != nil {
		t.Fatal(err)
	}
	for _, p := range permissions {
		if _, err := c.env.Pool.Exec(ctx, `insert into roux_role_permission (role_id, permission) values ($1, $2)`, roleID, p); err != nil {
			t.Fatal(err)
		}
	}
	if err := authz.Assign(ctx, c.env.Pool, id, roleID); err != nil {
		t.Fatal(err)
	}
	return id
}

// counts is roux.operations' points, each as its attributes written out ("roux.kind=query ...").
func (c *counted) counts(t *testing.T) map[string]int64 {
	t.Helper()
	var rm metricdata.ResourceMetrics
	if err := c.metrics.Collect(context.Background(), &rm); err != nil {
		t.Fatal(err)
	}
	got := map[string]int64{}
	for _, sm := range rm.ScopeMetrics {
		for _, m := range sm.Metrics {
			if m.Name != "roux.operations" || m.Unit != "{operation}" {
				continue
			}
			for _, p := range m.Data.(metricdata.Sum[int64]).DataPoints {
				got[written(p.Attributes.ToSlice())] += p.Value
			}
		}
	}
	return got
}

// lastSpan is the last request's span attributes, written out.
func (c *counted) lastSpan(t *testing.T) string {
	t.Helper()
	ended := c.spans.Ended()
	if len(ended) == 0 {
		t.Fatal("no span ended")
	}
	return written(ended[len(ended)-1].Attributes())
}

func written(attrs []attribute.KeyValue) string {
	var out []string
	for _, a := range attrs {
		out = append(out, string(a.Key)+"="+a.Value.String())
	}
	slices.Sort(out)
	return strings.Join(out, " ")
}

func TestAnOperationThatAnswersIsCountedDoneWithTheCallersRoles(t *testing.T) {
	c := operations(t)
	reader := c.env.SignedIn(c.role(t, "READER", "notes.read"))
	reader.Get("/api/queries/notes").Want(t, http.StatusOK, "a reader")
	reader.Get("/api/queries/notes").Want(t, http.StatusOK, "a reader, again")
	want := "roux.kind=query roux.name=notes roux.outcome=done roux.role=READER"
	if got := c.counts(t); got[want] != 2 || len(got) != 1 {
		t.Errorf("roux.operations = %v, want 2 under %q", got, want)
	}
	if got := c.lastSpan(t); got != want {
		t.Errorf("span = %q, want %q", got, want)
	}
}

func TestARefusalIsCountedWithItsFieldsAndNeverItsMessages(t *testing.T) {
	c := operations(t)
	id := c.role(t, "CLERK", "notes.write")
	ctx := context.Background()
	other := uuid.New()
	if _, err := c.env.Pool.Exec(ctx, `insert into roux_role (id, name) values ($1, 'ADMIN')`, other); err != nil {
		t.Fatal(err)
	}
	if err := authz.Assign(ctx, c.env.Pool, id, other); err != nil {
		t.Fatal(err)
	}
	c.env.SignedIn(id).Post("/api/commands/addNote", nil).Want(t, http.StatusBadRequest, "a bad note")
	want := "roux.kind=command roux.name=addNote roux.outcome=refused roux.refusal.fields=day,title roux.role=ADMIN,CLERK"
	if got := c.counts(t); got[want] != 1 {
		t.Errorf("roux.operations = %v, want 1 under %q", got, want)
	}
	span := c.lastSpan(t)
	if want := `roux.refusal.fields=["day","title"]`; !strings.Contains(span, want) {
		t.Errorf("span = %q, want %q", span, want)
	}
	if strings.Contains(span, "555") || strings.Contains(span, "required") {
		t.Errorf("span = %q carries a refusal's message", span)
	}
}

func TestADenialIsCountedWithWhoWasDenied(t *testing.T) {
	c := operations(t)
	c.env.Browser().Get("/api/queries/notes").Want(t, http.StatusUnauthorized, "anonymous")
	c.env.SignedIn(c.role(t, "CLERK", "notes.write")).Get("/api/queries/notes").Want(t, http.StatusForbidden, "a clerk")
	c.env.SignedIn(c.env.Identity()).Get("/api/queries/notes").Want(t, http.StatusForbidden, "nobody in particular")
	got := c.counts(t)
	for _, role := range []string{"anonymous", "CLERK", "none"} {
		if want := "roux.kind=query roux.name=notes roux.outcome=denied roux.role=" + role; got[want] != 1 {
			t.Errorf("roux.operations = %v, want 1 under %q", got, want)
		}
	}
}

func TestAnOperationThatBreaksIsCountedFailed(t *testing.T) {
	c := operations(t)
	c.env.SignedIn(c.role(t, "CLERK", "notes.write")).Post("/api/commands/breakNote", nil).
		Want(t, http.StatusInternalServerError, "a broken command")
	want := "roux.kind=command roux.name=breakNote roux.outcome=failed roux.role=CLERK"
	if got := c.counts(t); got[want] != 1 {
		t.Errorf("roux.operations = %v, want 1 under %q", got, want)
	}
}

func TestAnOperationMustNameAPermission(t *testing.T) {
	defer func() {
		if recover() == nil {
			t.Error("HandleOperation with no permission did not panic")
		}
	}()
	k := &app.Kit{Mux: api.NewMux()}
	k.HandleOperation(app.Operation{Kind: "query", Name: "notes"}, "GET /api/queries/notes", "",
		func(http.ResponseWriter, *http.Request) error { return nil })
}

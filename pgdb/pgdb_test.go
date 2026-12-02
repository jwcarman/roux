package pgdb_test

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/jwcarman/roux/api"
	"github.com/jwcarman/roux/pgdb"
	"github.com/jwcarman/roux/pgtest"
)

func TestIsViolationLooksThroughWrapping(t *testing.T) {
	unique := fmt.Errorf("saving: %w", &pgconn.PgError{Code: pgdb.CodeUniqueViolation})
	if !pgdb.IsViolation(unique, pgdb.CodeUniqueViolation) {
		t.Error("a wrapped unique violation")
	}
	if pgdb.IsViolation(unique, pgdb.CodeForeignKeyViolation) {
		t.Error("another code")
	}
	if pgdb.IsViolation(errors.New("not postgres"), pgdb.CodeUniqueViolation) {
		t.Error("not a Postgres error")
	}
}

// A store that did not translate a database error still answers with the right status.
func TestRegisterErrorsMapsWhatAStoreLeftUntranslated(t *testing.T) {
	m := api.NewMux()
	pgdb.RegisterErrors(m)
	for i, c := range []struct {
		err    error
		status int
	}{
		{fmt.Errorf("finding: %w", pgx.ErrNoRows), http.StatusNotFound},
		{&pgconn.PgError{Code: pgdb.CodeUniqueViolation}, http.StatusConflict},
		{&pgconn.PgError{Code: pgdb.CodeForeignKeyViolation}, http.StatusConflict},
		{&pgconn.PgError{Code: "40001"}, http.StatusInternalServerError}, // anything else is a fault
	} {
		path := fmt.Sprintf("/api/fails/%d", i)
		m.Handle("GET "+path, func(http.ResponseWriter, *http.Request) error { return c.err })
		rec := httptest.NewRecorder()
		m.ServeHTTP(rec, httptest.NewRequest("GET", path, nil))
		if rec.Code != c.status {
			t.Errorf("%v: %d, want %d", c.err, rec.Code, c.status)
		}
	}
}

func TestConnectRefusesWhatItCannotReach(t *testing.T) {
	ctx := context.Background()
	if _, err := pgdb.Connect(ctx, "::not a url::"); err == nil || !strings.Contains(err.Error(), "parse url") {
		t.Errorf("a bad URL: %v", err)
	}
	if _, err := pgdb.Connect(ctx, "postgres://nobody:nothing@127.0.0.1:1/none?connect_timeout=1"); err == nil || !strings.Contains(err.Error(), "ping") {
		t.Errorf("nothing listening: %v", err)
	}
	pool, err := pgdb.Connect(ctx, pgtest.URL(t))
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	if err := pgdb.Check(pool)(ctx); err != nil {
		t.Fatal(err)
	}
}

func TestRollbackUndoesAnOpenTransactionAndLeavesACommittedOne(t *testing.T) {
	pool := pgtest.Pool(t, "pgdb_rollback")
	ctx := context.Background()
	if _, err := pool.Exec(ctx, `create table note (body text)`); err != nil {
		t.Fatal(err)
	}
	write := func(body string, commit bool) {
		tx, err := pool.Begin(ctx)
		if err != nil {
			t.Fatal(err)
		}
		defer pgdb.Rollback(ctx, tx)
		if _, err := tx.Exec(ctx, `insert into note values ($1)`, body); err != nil {
			t.Fatal(err)
		}
		if commit {
			if err := tx.Commit(ctx); err != nil {
				t.Fatal(err)
			}
		}
	}
	write("kept", true)
	write("undone", false)
	var bodies []string
	rows, err := pool.Query(ctx, `select body from note`)
	if err != nil {
		t.Fatal(err)
	}
	bodies, err = pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil || len(bodies) != 1 || bodies[0] != "kept" {
		t.Fatalf("notes %v %v", bodies, err)
	}
}

// A moment reads back in UTC whatever the machine's zone, so JSON and tests are the same everywhere.
func TestAMomentReadsBackInUTC(t *testing.T) {
	local := time.Local
	time.Local = time.FixedZone("Test", -5*60*60)
	t.Cleanup(func() { time.Local = local })
	pool := pgtest.Pool(t, "pgdb_utc")
	var at time.Time
	if err := pool.QueryRow(context.Background(), `select timestamptz '2026-11-24 15:30:00+00'`).Scan(&at); err != nil {
		t.Fatal(err)
	}
	if at.Location() != time.UTC || at.Format(time.RFC3339) != "2026-11-24T15:30:00Z" {
		t.Errorf("at = %v (%v)", at, at.Location())
	}
}

// A date reads into a string as the wire answers it ("2026-11-17"), so a lookup scans a date column
// straight into the contract's field; into a time.Time it is still midnight UTC.
func TestADateReadsIntoAStringAsTheWireAnswersIt(t *testing.T) {
	pool := pgtest.Pool(t, "pgdb_date")
	ctx := context.Background()
	var day string
	var missing *string
	var at time.Time
	err := pool.QueryRow(ctx, `select date '2026-11-17', null::date, date '2026-11-17'`).Scan(&day, &missing, &at)
	if err != nil {
		t.Fatal(err)
	}
	if day != "2026-11-17" || missing != nil || at.Format(time.RFC3339) != "2026-11-17T00:00:00Z" {
		t.Errorf("day = %q, missing = %v, at = %v", day, missing, at)
	}
	var later, earlier string
	if err := pool.QueryRow(ctx, `select 'infinity'::date, '-infinity'::date`).Scan(&later, &earlier); err != nil {
		t.Fatal(err)
	}
	if later != "infinity" || earlier != "-infinity" {
		t.Errorf("later = %q, earlier = %q", later, earlier)
	}
}

// Package pgtest gives each database test a database of its own, already migrated.
//
// The first test to ask for a set of migrations migrates a template database once; every test then
// gets a copy of it (CREATE DATABASE ... TEMPLATE), which takes milliseconds rather than a migration
// run. A test's database is dropped when the test passes and kept when it fails, its address in the
// test's log, to look at with psql. Tests never share a database, so they may run in parallel.
//
// The server is TEST_DATABASE_URL when it is set (CI's Postgres service, or one you run yourself), or
// a platform's postgresql service binding (package bindings) when it is not. Otherwise one Postgres
// container (testcontainers-go) serves every package of a `go test` run, started by the first package
// that needs it and removed when the run ends. Without Docker the test fails: a database test never
// silently skips.
package pgtest

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"fmt"
	"io/fs"
	"net/url"
	"os"
	"path"
	"strconv"
	"strings"
	"sync"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
	_ "github.com/jackc/pgx/v5/stdlib" // the "pgx" driver pgtestdb makes the databases with
	"github.com/peterldowns/pgtestdb"
	"github.com/testcontainers/testcontainers-go"
	"github.com/testcontainers/testcontainers-go/modules/postgres"

	"github.com/jwcarman/roux/bindings"
	"github.com/jwcarman/roux/pgdb"
)

// Image is the Postgres the container runs, matching what apps deploy against.
const Image = "postgres:17-alpine"

// templateVersion changes when what pgdb.Migrate writes changes without any migration changing (its
// history table), so a server kept between runs makes its templates again.
const templateVersion = "1"

// started runs the container every package of this `go test` run shares: the name carries the run's
// session, so packages running at once find one container, and a later run never picks up one the
// last run's reaper is about to remove. fsync is off: a test database need not survive a crash.
var started = sync.OnceValues(func() (string, error) {
	ctx := context.Background()
	c, err := postgres.Run(ctx, Image,
		postgres.WithDatabase("roux_test"),
		postgres.WithUsername("roux"),
		postgres.WithPassword("roux"),
		postgres.BasicWaitStrategies(),
		testcontainers.WithCmdArgs("-c", "fsync=off", "-c", "synchronous_commit=off", "-c", "full_page_writes=off"),
		testcontainers.WithReuseByName("roux-pgtest-"+testcontainers.SessionID()))
	if err != nil {
		return "", err
	}
	return c.ConnectionString(ctx, "sslmode=disable")
})

// applied reads the service bindings once, before the first test asks for its database.
var applied = sync.OnceValue(bindings.Apply)

// URL is the test server's connection string: TEST_DATABASE_URL (or a postgresql service binding), or
// the container this run's packages share, started on first use. A test that needs a database asks
// Pool for one; URL is for a test of code that makes databases of its own.
func URL(t *testing.T) string {
	t.Helper()
	if err := applied(); err != nil {
		t.Fatalf("pgtest: %v", err)
	}
	if raw := os.Getenv("TEST_DATABASE_URL"); raw != "" {
		return raw
	}
	raw, err := started()
	if err != nil {
		t.Fatalf("pgtest: no test database (start Docker, or set TEST_DATABASE_URL): %v", err)
	}
	return raw
}

// Pool is a database of the test's own with migrations applied (none: an empty one), and a pool on it,
// closed when the test ends. pool.Config().ConnString() is its address.
func Pool(t *testing.T, migrations ...pgdb.Migration) *pgxpool.Pool {
	t.Helper()
	server, err := url.Parse(URL(t))
	if err != nil {
		t.Fatalf("pgtest: the test server's URL: %v", err)
	}
	password, _ := server.User.Password()
	db := pgtestdb.Custom(t, pgtestdb.Config{
		DriverName: "pgx",
		Host:       server.Hostname(),
		Port:       server.Port(),
		User:       server.User.Username(),
		Password:   password,
		Database:   path.Base(server.Path),
		Options:    server.RawQuery,
		// A test that ends with a connection still open (a server it started, a listener) still has
		// its database dropped.
		ForceTerminateConnections: true,
	}, migrator(migrations))
	pool, err := pgdb.Connect(context.Background(), db.URL())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)
	return pool
}

// migrator migrates a template database with roux's migrations, named by what they hold.
type migrator []pgdb.Migration

// Hash is the migrations in the order they run, with every file each one holds: the same set gives
// the same template, and a changed file a new one.
func (m migrator) Hash() (string, error) {
	ordered, err := pgdb.Order(m)
	if err != nil {
		return "", err
	}
	h := sha256.New()
	h.Write([]byte("pgtest " + templateVersion + "\n"))
	for _, mig := range ordered {
		h.Write([]byte("migration " + mig.Name + " after " + strings.Join(mig.After, ",") + " before " + strings.Join(mig.Before, ",") + "\n"))
		err := fs.WalkDir(mig.FS, mig.Dir, func(name string, d fs.DirEntry, err error) error {
			if err != nil || d.IsDir() {
				return err
			}
			body, err := fs.ReadFile(mig.FS, name)
			if err != nil {
				return err
			}
			h.Write([]byte("file " + name + " " + strconv.Itoa(len(body)) + "\n"))
			h.Write(body)
			return nil
		})
		if err != nil {
			return "", fmt.Errorf("pgtest: migration %s: %w", mig.Name, err)
		}
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

// Migrate runs the migrations into the new template, through pgdb as the app runs them.
func (m migrator) Migrate(ctx context.Context, _ *sql.DB, db pgtestdb.Config) error {
	pool, err := pgdb.Connect(ctx, db.URL())
	if err != nil {
		return err
	}
	defer pool.Close()
	return pgdb.Migrate(ctx, pool, m...)
}

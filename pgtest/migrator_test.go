package pgtest

import (
	"testing"
	"testing/fstest"

	"github.com/jwcarman/roux/pgdb"
)

func files(body string) fstest.MapFS {
	return fstest.MapFS{"m/001_a.sql": {Data: []byte(body)}}
}

func hash(t *testing.T, m ...pgdb.Migration) string {
	t.Helper()
	h, err := migrator(m).Hash()
	if err != nil {
		t.Fatal(err)
	}
	return h
}

// The same migrations name the same template, however they are listed; a changed file names a new
// one, so a test never gets a template migrated from an older file.
func TestATemplateIsNamedByWhatItsMigrationsHold(t *testing.T) {
	a := pgdb.Migration{Name: "a", FS: files("create table a (id int);"), Dir: "m"}
	b := pgdb.Migration{Name: "b", FS: files("create table b (id int);"), Dir: "m", After: []string{"a"}}
	if hash(t, a, b) != hash(t, b, a) {
		t.Error("the order they are listed in changed the template")
	}
	changed := a
	changed.FS = files("create table a (id bigint);")
	if hash(t, a, b) == hash(t, changed, b) {
		t.Error("a changed file kept the template")
	}
	if hash(t, a) == hash(t, a, b) {
		t.Error("another migration kept the template")
	}
}

func TestATemplateOfMigrationsThatCannotBeOrderedIsRefused(t *testing.T) {
	a := pgdb.Migration{Name: "a", FS: files(""), Dir: "m"}
	if _, err := migrator([]pgdb.Migration{a, a}).Hash(); err == nil {
		t.Error("two migrations of one name were taken")
	}
	missing := pgdb.Migration{Name: "b", FS: fstest.MapFS{}, Dir: "nowhere"}
	if _, err := migrator([]pgdb.Migration{missing}).Hash(); err == nil {
		t.Error("a directory that isn't there was taken")
	}
}

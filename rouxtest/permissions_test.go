package rouxtest_test

import (
	"fmt"
	"runtime"
	"testing"

	"github.com/jwcarman/roux/rouxtest"
)

type recorder struct {
	failed bool
	msgs   []string
}

func (*recorder) Helper() {}
func (r *recorder) Errorf(format string, args ...any) {
	r.failed = true
	r.msgs = append(r.msgs, fmt.Sprintf(format, args...))
}
func (r *recorder) Fatalf(format string, args ...any) {
	r.Errorf(format, args...)
	runtime.Goexit()
}
func (r *recorder) Failed() bool { return r.failed }

// runIn runs fn with tt in a goroutine of its own, as a test does, so a Fatalf ends only it.
func runIn(tt rouxtest.T, fn func(rouxtest.T)) bool {
	done := make(chan bool)
	go func() {
		defer func() { done <- true }()
		fn(tt)
	}()
	return <-done
}

func TestTheGrantsMatchThePermissionsThereAre(t *testing.T) {
	a := rouxtest.New(t, "rouxtest_grants")
	var roux []string
	rows, err := a.Pool.Query(t.Context(), `select distinct permission from roux_role_permission order by 1`)
	if err != nil {
		t.Fatal(err)
	}
	for rows.Next() {
		var p string
		if err := rows.Scan(&p); err != nil {
			t.Fatal(err)
		}
		roux = append(roux, p)
	}
	a.Role("OWNER", "notes.read")
	a.Role("PLAYER", "notes.read")
	rouxtest.CheckGrants(t, a.Pool, append(roux, "notes.read")...)

	for name, declared := range map[string][]string{
		"a grant nobody declares": roux,
		"an owner without one":    append(roux, "notes.read", "notes.write"),
	} {
		r := &recorder{}
		runIn(r, func(tt rouxtest.T) { rouxtest.CheckGrants(tt, a.Pool, declared...) })
		if !r.Failed() {
			t.Errorf("%s passed", name)
		}
	}
}

package rouxtest_test

import (
	"fmt"
	"runtime"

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

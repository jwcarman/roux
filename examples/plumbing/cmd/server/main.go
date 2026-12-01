// Command server runs Northside Plumbing: roux's app.Main with this application's name, its front end and its
// modules (modules.go).
package main

import (
	"github.com/jwcarman/roux/app"
	web "plumbing/frontend"
)

func main() {
	app.Main(app.Config{Name: "plumbing", DisplayName: "Northside Plumbing", Frontend: web.Dist, Modules: modules})
}

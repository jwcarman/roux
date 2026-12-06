// Command server runs Northside Plumbing: roux's app.Main with this application's name, its app.json
// (roles and sidebar, app.gen.go), its front end and its modules (modules.go).
package main

import (
	"github.com/jwcarman/roux/app"
	appjson "plumbing"
	web "plumbing/frontend"
)

func main() {
	app.Main(app.Config{Name: "plumbing", AppJSON: appjson.AppJSON, Frontend: web.Dist, Modules: modules})
}

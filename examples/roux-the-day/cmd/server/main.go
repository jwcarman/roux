// Command server runs Roux The Day: roux's app.Main with this application's name, its app.json (roles
// and sidebar, app.gen.go), its look, its front end and its modules (modules.go).
package main

import (
	"github.com/jwcarman/roux/app"
	"github.com/jwcarman/roux/spa"
	appjson "roux-the-day"
	web "roux-the-day/frontend"
)

func main() {
	app.Main(app.Config{Name: "roux-the-day", AppJSON: appjson.AppJSON, Look: spa.Friendly, Frontend: web.Dist, Modules: modules})
}

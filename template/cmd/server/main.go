// Command server runs Roux App: roux's app.Main with this application's name, its app.json (roles and
// sidebar, app.gen.go), its front end and its modules (modules.go).
package main

import (
	"github.com/jwcarman/roux/app"
	appjson "roux-app"
	web "roux-app/frontend"
)

func main() {
	app.Main(app.Config{Name: "roux-app", AppJSON: appjson.AppJSON, Frontend: web.Dist, Modules: modules})
}

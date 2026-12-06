package rouxtest

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/jwcarman/roux/authz"
)

const appJSON = `{
  "name": "Test App",
  "roles": [
    { "id": "superadmin", "name": "Owner", "start": "/" },
    { "id": "user", "name": "Team member", "grants": ["users.read"], "start": "/" }
  ],
  "nav": [{ "label": "Home", "to": "/", "icon": "house", "description": "A welcome page." }]
}`

// module writes a module with the app.json (none when empty) and returns a directory inside it.
func module(t *testing.T, app string) string {
	t.Helper()
	root := t.TempDir()
	if err := os.WriteFile(filepath.Join(root, "go.mod"), []byte("module example.test/app\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if app != "" {
		if err := os.WriteFile(filepath.Join(root, "app.json"), []byte(app), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	dir := filepath.Join(root, "cmd", "server")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	return dir
}

func TestTheRolesAreTheAppsAppJSONs(t *testing.T) {
	roles, fromApp, err := appRoles(module(t, appJSON))
	if err != nil || !fromApp || len(roles) != 2 || roles[1].ID != "user" || !slices.Equal(roles[1].Permissions, []string{"users.read"}) {
		t.Fatalf("roles %+v %v %v", roles, fromApp, err)
	}
	if !slices.Contains(roles[0].Permissions, "theme.manage") {
		t.Fatalf("superadmin holds %v", roles[0].Permissions)
	}
	a := &App{roles: roles, appJSON: fromApp}
	if err := a.mayDeclare(); err == nil || !strings.Contains(err.Error(), "app.json: use one of superadmin, user") {
		t.Fatalf("Role in an app: %v", err)
	}
	if err := a.declared("USER"); err == nil || !strings.Contains(err.Error(), `no role "USER": use one of superadmin, user`) {
		t.Fatalf("an unknown role: %v", err)
	}
}

func TestWithoutAppJSONThereIsOnlySuperAdmin(t *testing.T) {
	roles, fromApp, err := appRoles(module(t, ""))
	if err != nil || fromApp || len(roles) != 1 || roles[0].ID != authz.SuperAdmin || roles[0].Name != "Owner" {
		t.Fatalf("roles %+v %v %v", roles, fromApp, err)
	}
}

func TestABadAppJSONFailsNamingTheFinding(t *testing.T) {
	_, _, err := appRoles(module(t, strings.Replace(appJSON, `"users.read"`, `"users.reed"`, 1)))
	if err == nil || !strings.Contains(err.Error(), "roles[1].grants[0]") {
		t.Fatalf("err %v", err)
	}
}

package app

import (
	"github.com/jwcarman/roux/theme"
	"github.com/jwcarman/roux/users"
)

// RouxPermissions is every permission roux's own modules check: an application's permissions are
// these followed by its contracts' (go tool roux generate lists them all in app.gen.go).
func RouxPermissions() []string {
	return []string{
		theme.ThemeManage,
		users.UsersRead, users.UsersInvite, users.UsersManage, users.UsersSuperAdmins,
	}
}
